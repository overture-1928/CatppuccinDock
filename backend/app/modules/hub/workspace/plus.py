"""Personal dock preferences, review gates and opt-in publication."""

import base64
import hashlib
import io
import time
from copy import deepcopy
from datetime import date, datetime, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import qrcode
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, HttpUrl, model_validator
from sqlalchemy import delete, select

from app.api.dependencies import require_admin, require_mutation_header, require_user
from app.db.models import (
    User,
    DockEvent,
    DockProbe,
    DockRecord,
    WidgetInstance,
    TodayTask,
    new_id,
)
from app.db.session import SessionLocal
from app.modules.custom.module import Canvas, INTEGRATIONS
from ..automation import automata
from ..content import media_history
from ..automation.flows import locked
from ..portability.lab import record
from ..schemas import Key, Strict, Name
from ..worker import event

router = APIRouter(prefix="/api/hub/plus")
write = [Depends(require_mutation_header)]
DAY = 86400


class Equipment(Strict):
    label: Name
    asset: str = Field("", max_length=48)
    bought: date | None = None
    warranty: date | None = None
    replacement: date | None = None
    repairs: str = Field("", max_length=2400)
    kind: Literal["장비", "인증정보"] = "장비"


class Point(Strict):
    label: Name
    x: float = Field(ge=0, le=100)
    y: float = Field(ge=0, le=100)
    parent: str = Field("", max_length=48)
    asset: str = Field("", max_length=48)


class Rule(Strict):
    priority: int = Field(0, ge=0, le=30)
    source: Literal["메일", "RSS", "웹훅"]
    contains: Name
    action: Literal["할 일", "알림", "보관"]
    folder: Name


class Theme(Strict):
    color: str = Field(pattern="^#[0-9a-fA-F]{6}$")
    radius: int = Field(12, ge=0, le=32)
    size: int = Field(13, ge=10, le=24)


class Transform(Strict):
    field: str = Field(max_length=60)
    group: str = Field("", max_length=60)
    order: Literal["asc", "desc"] = "desc"
    where: str = Field("", max_length=120)
    factor: float = Field(1, ge=-1e15, le=1e15)
    unit: str = Field("", max_length=12)


class Tile(Strict):
    chart: Literal["기본", "선", "막대", "영역", "게이지", "원형", "히트맵"] = "기본"
    field: str = Field("", max_length=64)
    unit: str = Field("", max_length=14)
    maximum: float = Field(100, gt=0, le=1e18)
    condition: Literal["항상", "장애", "재생 중", "기준 이상", "기준 이하"] = "항상"
    threshold: float = Field(80, ge=-1e18, le=1e18)
    group: str = Field("", max_length=24)
    follow: Literal[
        "기본", "CPU", "메모리", "가동 상태", "네트워크 수신", "네트워크 송신", "기록"
    ] = "기본"
    click: Literal["기본", "확대", "설정", "새로고침", "추이", "진단"] = "기본"
    double: Literal["기본", "확대", "설정", "새로고침", "추이", "진단"] = "기본"
    menu: Literal["기본", "확대", "설정", "새로고침", "추이", "진단"] = "기본"
    hover: bool = False
    tabs: list[Literal["추이", "진단", "변환", "컨테이너", "분석"]] = Field(
        default_factory=lambda: ["추이", "분석", "진단", "변환", "컨테이너"],
        max_length=5,
    )
    captions: dict[Key, Name] = Field(default_factory=dict, max_length=5)


class Host(Strict):
    name: Name
    services: list[Key] = Field(min_length=1, max_length=24)


class Relation(Strict):
    title: Name
    references: list[Name] = Field(min_length=2, max_length=16)


class Recipe(Strict):
    name: Name
    widget: Key
    params: dict[Key, Name] = Field(default_factory=dict, max_length=10)


class BookmarkFilter(Strict):
    name: Name
    tab: Key | Literal[""] = ""
    category: Key | Literal[""] = ""
    tag: str = Field("", max_length=80)
    domain: str = Field("", max_length=255)
    scope: Literal[
        "all",
        "starred",
        "recent",
        "later",
        "unsaved",
        "down",
        "up",
        "unknown",
        "linked",
        "notes",
        "untagged",
    ] = "all"
    order: Literal["rank", "name", "recent"] = "rank"


class Preferences(Strict):
    searches: dict[Key, BookmarkFilter] = Field(default_factory=dict, max_length=24)
    tiles: dict[Key, Tile] = Field(default_factory=dict, max_length=120)
    hosts: dict[Key, Host] = Field(default_factory=dict, max_length=60)
    relations: dict[Key, Relation] = Field(default_factory=dict, max_length=100)
    recipes: dict[Key, Recipe] = Field(default_factory=dict, max_length=50)
    horizon: Literal["1h", "6h", "24h", "7d"] = "24h"
    show_time: bool = False
    transforms: dict[Key, Transform] = Field(default_factory=dict, max_length=64)
    revision: str = Field("", max_length=48)
    theme: Literal["기본", "시간", "날씨", "앨범"] = "기본"
    skins: dict[Name, Theme] = Field(default_factory=dict, max_length=12)
    links: dict[Key, Name] = Field(default_factory=dict, max_length=300)
    backups: dict[Key, HttpUrl] = Field(default_factory=dict, max_length=200)
    devices: dict[Key, Equipment] = Field(default_factory=dict, max_length=150)
    diagram: dict[Key, Point] = Field(default_factory=dict, max_length=80)
    rules: dict[Key, Rule] = Field(default_factory=dict, max_length=30)
    paused_media: list[media_history.MediaKind] = Field(
        default_factory=list, max_length=5
    )
    retention: dict[Literal["activity", "alarm", "transfer", "inbox", "media"], int] = (
        Field(default_factory=dict)
    )

    @model_validator(mode="after")
    def check(self):
        # PostgreSQL JSONB objects do not retain insertion order.
        self.rules = dict(
            sorted(self.rules.items(), key=lambda item: (item[1].priority, item[0]))
        )
        if any(u.username or u.password for u in self.backups.values()) or any(
            v not in (-1, 0, 1, 7, 30, 90, 365) for v in self.retention.values()
        ):
            raise ValueError("invalid URL or period")
        return self


@router.get("")
def options(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return dict(
            admin=user.role == "admin",
            prefs=Preferences.model_validate(record(db, user.id, "plus")),
        )


@router.put("", dependencies=write)
def save(p: Preferences, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "plus")
        if r.data.get("revision", "") != p.revision:
            raise HTTPException(
                409, "다른 기기에서 변경했습니다. 새로 고친 뒤 다시 저장하세요."
            )
        p.revision = new_id()
        new = p.model_dump(mode="json")
        if new["retention"].get("media") != r.data.get("retention", {}).get("media"):
            media_history.prune(db, user.id, new, time.time())
        r.data = new
        r.at = 0
        return r.data


class Decision(Strict):
    owner: int
    run: Key
    approve: bool
    reviewed: list[Key] = Field(default_factory=list, max_length=32)


def review_steps(graph):
    """List possible effects of every branch without exposing messages or channel credentials."""
    return [
        dict(id=node["id"], kind=node["kind"], retries=node.get("retries", 0),
             target=graph.get("server", "") if node["kind"] == "ai" else "")
        for node in graph["nodes"] if node["kind"] not in ("if", "repeat", "wait", "set")
    ]


@router.get("/reviews")
def queue(admin: User = Depends(require_admin)):
    with SessionLocal() as db:
        result = []
        for u, r in db.execute(
            select(User, DockRecord)
            .join(DockRecord)
            .where(User.active.is_(True), DockRecord.key == "graphs")
        ):
            for run in r.data.get("runs", []):
                if run.get("awaiting") and not run["done"]:
                    graph = next(g for g in r.data["graphs"] if g["id"] == run["id"])
                    result.append(
                        dict(
                            owner=u.id,
                            name=u.username,
                            run=run["uid"],
                            at=run["at"],
                            title=graph["name"],
                            steps=[n["kind"] for n in graph["nodes"]],
                            effects=review_steps(graph),
                        )
                    )
        return result


@router.post("/reviews", dependencies=write)
def review(p: Decision, admin: User = Depends(require_admin)):
    with SessionLocal.begin() as db:
        r = db.get(DockRecord, (p.owner, "graphs"), with_for_update=True)
        data = deepcopy(r.data) if r else {}
        run = next(
            (
                v
                for v in data.get("runs", [])
                if v["uid"] == p.run and v.get("awaiting") and not v["done"]
            ),
            None,
        )
        if not run:
            raise HTTPException(409, "이미 검토했거나 중지된 요청입니다.")
        if p.approve:
            graph = next((g for g in data["graphs"] if g["id"] == run["id"]), None)
            if not graph or sorted(x["id"] for x in review_steps(graph)) != sorted(p.reviewed):
                raise HTTPException(409, "요청을 새로고침하고 서비스별 실행 내용을 확인하세요.")
            run["reviewed"] = p.reviewed
        run.update(awaiting=False, reviewer=admin.username)
        if not p.approve:
            run.update(done=True, error="관리자 반려")
        r.data = data
        event(
            db,
            p.owner,
            "activity",
            f"{run['name']} · {admin.username} · " + ("승인" if p.approve else "반려"),
        )
    if p.approve:
        automata.process(p.owner, time.time())
    return {"ok": True}


class Publication(Strict):
    widget: Key
    release: str = Field("",max_length=48)


@router.post("/market", dependencies=write)
def publish(p: Publication, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "market")
        item = db.get(WidgetInstance, p.widget)
        if not item or item.user_id != user.id or item.widget_type != "custom.canvas":
            raise HTTPException(404, "직접 만든 종합 위젯을 선택하세요.")
        canvas = Canvas.model_validate(item.config)
        blocks = []
        for b in canvas.blocks:
            if b.kind not in INTEGRATIONS or b.action or b.format or b.target:
                raise HTTPException(422, "서비스 지표만 포함된 위젯을 선택하세요.")
            blocks.append(
                b.model_dump(
                    include={
                        "kind",
                        "field",
                        "label",
                        "display",
                        "wide",
                        "color",
                        "decimals",
                        "maximum",
                        "unit",
                        "page",
                        "conditional",
                        "comparison",
                        "threshold",
                        "warning",
                        "icon",
                    }
                )
            )
        if len(row.data) >= 20 and item.id not in row.data:
            raise HTTPException(409, "계정당 최대 20개입니다.")
        previous = row.data.get(item.id)
        versions = []
        if previous:
            versions = [*previous.get("versions", []), {k:v for k,v in previous.items() if k!="versions"}][-11:]
        version = new_id()
        row.data = {
            **row.data,
            item.id: dict(
                title=item.title or "종합 위젯", blocks=blocks, columns=canvas.columns,
                release=p.release.strip() or "판 " + str(int(previous.get("number",1) if previous else 0)+1),
                number=int(previous.get("number",1) if previous else 0)+1,
                version=version,versions=versions,
            ),
        }
        return {"ok": True,"version":version}


@router.delete("/market/{key}", dependencies=write)
def withdraw(key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "market")
        row.data = {k: v for k, v in row.data.items() if k != key}
    return {"ok": True}


@router.get("/market")
def market(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return [
            dict(key=k, author=u.username, mine=u.id == user.id, **{name:value for name,value in v.items() if name!="versions"})
            for u, r in db.execute(
                select(User, DockRecord)
                .join(DockRecord)
                .where(User.active.is_(True), DockRecord.key == "market")
                .order_by((User.id == user.id).desc(), User.id)
                .limit(100)
            )
            for k, v in r.data.items()
        ]


@router.get("/market/{key}")
def releases(key:Key,user: User = Depends(require_user)):
    with SessionLocal() as db:
        for u,r in db.execute(select(User,DockRecord).join(DockRecord).where(User.active.is_(True),DockRecord.key=="market")):
            current=r.data.get(key)
            if not current:continue
            return [dict(key=key,author=u.username,version=v.get("version","legacy"),release=v.get("release","초판"),
                         title=v["title"],blocks=v["blocks"],columns=v["columns"])
                    for v in [current,*reversed(current.get("versions",[]))]]
        raise HTTPException(404,"공유가 종료된 위젯입니다.")


class Code(Strict):
    url: HttpUrl = Field(max_length=650)


@router.post("/qr", dependencies=write)
def qr(p: Code, user: User = Depends(require_user)):
    if p.url.username or p.url.password:
        raise HTTPException(422, "인증정보를 제외하세요.")
    buf = io.BytesIO()
    qrcode.make(str(p.url), box_size=5, border=4).save(buf, format="PNG")
    return {
        "image": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    }


def ingest(db, uid, source, titles):
    """Classify only newly received subjects, never fetch messages in the scheduler."""
    rules = record(db, uid, "plus").get("rules", {})
    if not rules:
        return
    ordered = [
        rules[k] for k in sorted(rules, key=lambda k: (rules[k].get("priority", 0), k))
    ]
    matches = []
    for title in titles[:60]:
        title = str(title)[:160].strip()
        rule = next(
            (
                r
                for r in ordered
                if r["source"] == source
                and r["contains"].casefold() in title.casefold()
            ),
            None,
        )
        if rule:
            matches.append((title, rule))
    if not matches:
        return
    inbox = locked(db, uid, "sorted-inbox")
    data = dict(inbox.data)
    for title, rule in matches:
        key = hashlib.sha256((source + ":" + title).encode()).hexdigest()
        if key in data:
            continue
        data[key] = dict(
            title=title,
            source=source,
            folder=rule["folder"],
            action=rule["action"],
            at=time.time(),
        )
        if rule["action"] == "할 일":
            from app.modules.registry import registry

            if "personal" not in registry.disabled:
                db.add(TodayTask(user_id=uid, name=title))
        elif rule["action"] == "알림":
            event(db, uid, "alarm", rule["folder"] + " · " + title)
    inbox.data = dict(sorted(data.items(), key=lambda i: -i[1]["at"])[:500])


@router.get("/inbox")
def inbox(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return sorted(
            record(db, user.id, "sorted-inbox").values(), key=lambda r: -r["at"]
        )


@router.get("/analysis")
def analysis(zone: str = "Asia/Seoul", user: User = Depends(require_user)):
    try:
        tz = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "시간대를 확인하세요.") from None
    now = time.time()
    result = []
    with SessionLocal() as db:
        for probe in db.scalars(select(DockProbe).where(DockProbe.user_id == user.id)):
            result.append(deviation(probe, tz, now))
        return result


def deviation(probe, tz, now):
    def slot(t):
        d = datetime.fromtimestamp(t, tz)
        return (d.weekday(), d.hour // 6)

    bucket = slot(now)
    series = [
        s / n
        for t, s, n, _ in probe.history.get("month", [])
        if n and now - 31 * DAY < t < now - DAY and slot(t) == bucket
    ]
    current = probe.state.get("value")
    mean = sum(series) / len(series) if series else None
    delta = (
        (current - mean) / max(abs(mean), 0.001) * 100
        if mean is not None and current is not None
        else None
    )
    return dict(
        name=probe.config["name"],
        value=current,
        count=len(series),
        average=mean,
        delta=delta,
        weekday=bucket[0],
        hour=6 * bucket[1],
    )


def maintain(db, r, now):
    uid = r.user_id
    kinds_by_group = {
        "activity": ["activity"],
        "alarm": ["alarm", "recovery"],
        "transfer": ["transfer", "link", "note"],
    }
    known = [kind for group in kinds_by_group.values() for kind in group]
    db.execute(
        delete(DockEvent).where(
            DockEvent.user_id == uid,
            DockEvent.kind.not_in(known),
            DockEvent.at < now - 30 * DAY,
        )
    )
    media_history.prune(db, uid, r.data, now)
    policy = r.data.get("retention", {})
    for key in [*kinds_by_group, "inbox"]:
        days = policy.get(key) or (0 if key == "inbox" else 30)
        if days <= 0:
            continue
        cutoff = now - days * DAY
        if key == "inbox":
            inbox = db.get(DockRecord, (uid, "sorted-inbox"), with_for_update=True)
            if inbox:
                inbox.data = {k: v for k, v in inbox.data.items() if v["at"] >= cutoff}
        else:
            kinds = kinds_by_group[key]
            db.execute(
                delete(DockEvent).where(
                    DockEvent.user_id == uid,
                    DockEvent.kind.in_(kinds),
                    DockEvent.at < cutoff,
                )
            )
    day = datetime.fromtimestamp(now, timezone.utc).date()
    for item in r.data.get("devices", {}).values():
        for k, title in (("warranty", "만료"), ("replacement", "교체")):
            if item.get(k) and (date.fromisoformat(item[k]) - day).days in (
                30,
                7,
                1,
                0,
            ):
                text = f"{item['label']} · {title} {item[k]}"
                if not db.scalar(
                    select(DockEvent.id).where(
                        DockEvent.user_id == uid,
                        DockEvent.message == text,
                        DockEvent.at > now - DAY,
                    )
                ):
                    event(db, uid, "alarm", text)
    r.at = now


def tick():
    now = time.time()
    with SessionLocal.begin() as db:
        rows = db.scalars(
            select(DockRecord)
            .where(DockRecord.key == "plus", DockRecord.at < now - 3600 * 6)
            .order_by(DockRecord.at)
            .limit(10)
            .with_for_update(skip_locked=True)
        )
        for row in rows:
            maintain(db, row, now)
