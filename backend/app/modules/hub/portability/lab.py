"""Account-owned backups, diagnostics, service replacement and draft history."""

import hashlib
import json
import time
from collections import OrderedDict
from threading import Lock
from copy import deepcopy
from datetime import date
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from pydantic import Field
from app.api.dependencies import require_user, require_mutation_header
from app.core.security import cipher
from app.db.models import (
    AppDocument,
    Bookmark,
    DockEvent,
    DockHub,
    DockProbe,
    DockRecord,
    ServiceIntegration,
    SharedPlacement,
    TodayTask,
    User,
    WidgetInstance,
    new_id,
)
from app.db.session import SessionLocal
from ..automation.flows import locked
from ..schemas import Strict, Key
from ..worker import event

router = APIRouter(prefix="/api/hub/lab")
write = [Depends(require_mutation_header)]
SCHEDULE = "backup-schedule"
DRAFT = "hand-off"
MIB = 1024**2


def owned(db, cls, uid):
    return db.scalars(select(cls).where(cls.user_id == uid))


def record(db, uid, key):
    row = db.get(DockRecord, (uid, key))
    return row.data if row else {}


class Schedule(Strict):
    days: Literal[0, 1, 7, 30] = 0
    keep: int = Field(3, ge=1, le=10)
    password: str = Field("", max_length=128)
    run: bool = False


def backup(db, user, row):
    from app.services import backups

    info = dict(row.data)
    now = time.time()
    doc = backups.export_document(db, user, False, False, True, True, False)
    if len(backups.serialized(doc)) > 12 * MIB:
        raise HTTPException(413, "예약 백업의 12 MiB 한도를 초과합니다.")
    data = backups.serialized(
        backups.encrypt_document(doc, cipher().decrypt(row.secret.encode()).decode())
    )
    key = new_id()
    db.add(
        DockRecord(user_id=user.id, key="backup:" + key, secret=data.decode(), data={})
    )
    entries = [dict(id=key, at=now, size=len(data)), *info.get("entries", [])]
    for item in entries[info["keep"] :]:
        old = db.get(DockRecord, (user.id, "backup:" + item["id"]))
        if old:
            db.delete(old)
    row.data = {
        **info,
        "entries": entries[: info["keep"]],
        "error": "",
        "next": now + 86400 * info["days"] if info["days"] else 0,
    }
    event(db, user.id, "activity", "자동 백업 완료")


@router.get("/backups")
def backups(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, SCHEDULE))
        return {**(row.data if row else {}), "configured": bool(row and row.secret)}


@router.put("/backups", dependencies=write)
def schedule(p: Schedule, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, SCHEDULE)
        if p.password:
            if len(p.password) < 12:
                raise HTTPException(422, "백업 암호는 12자 이상 입력하세요.")
            r.secret = cipher().encrypt(p.password.encode()).decode()
        if (p.days or p.run) and not r.secret:
            raise HTTPException(422, "백업 암호를 지정하세요.")
        if not p.days and not p.run:
            r.secret = ""
        r.data = {
            **r.data,
            "days": p.days,
            "keep": p.keep,
            "next": time.time() + 86400 * p.days if p.days else 0,
            "error": "",
        }
        if p.run:
            backup(db, user, r)
    return backups(user)


@router.get("/backups/{key}")
def download(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "backup:" + key))
        if not row:
            raise HTTPException(404, "보관 기한을 확인하세요.")
        return Response(
            content=row.secret,
            media_type="application/json",
            headers={"Content-Disposition": "attachment; filename=dock-encrypted.json"},
        )


def tick():
    periodic_reports()
    now = time.time()
    with SessionLocal() as db:
        ids = [
            uid
            for uid, config in db.execute(
                select(DockRecord.user_id, DockRecord.data).where(
                    DockRecord.key == SCHEDULE
                )
            )
            if 0 < config.get("next", 0) <= now
        ]
    for uid in ids[:4]:
        with SessionLocal.begin() as db:
            u = db.get(User, uid, with_for_update=True)
            r = db.get(DockRecord, (uid, SCHEDULE))
            if u and u.active and r and 0 < r.data.get("next", 0) <= now:
                try:
                    with db.begin_nested():
                        backup(db, u, r)
                except Exception:
                    r.data = {
                        **r.data,
                        "next": now + 3600,
                        "error": "백업 생성 실패 · 용량과 설정을 확인하세요.",
                    }
                    event(
                        db,
                        uid,
                        "warning",
                        "자동 백업 실패 · 한 시간 뒤 다시 시도합니다.",
                    )


class Draft(Strict):
    revision: str = Field("", max_length=48)
    body: str = Field("", max_length=12000)


@router.get("/draft")
def draft(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return record(db, user.id, DRAFT)


@router.put("/draft", dependencies=write)
def store_draft(p: Draft, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, DRAFT)
        if r.data.get("revision", "") != p.revision:
            raise HTTPException(409, "다른 기기의 초안과 합쳐 주세요.")
        r.data = dict(revision=new_id(), body=p.body, at=time.time())
        return r.data


class Capture(Strict):
    kind: Literal["task", "calendar"]
    name: str = Field(min_length=1, max_length=160)
    day: date
    hour: str = Field("09:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")


@router.post("/capture", dependencies=write)
def capture(p: Capture, user: User = Depends(require_user)):
    from app.modules.registry import registry
    from app.modules.personal import workspace

    if "personal" in registry.disabled:
        raise HTTPException(409, "개인 도구가 꺼져 있습니다.")
    if p.kind == "calendar":
        doc = workspace.read("calendar", user)
        entry = dict(
            id=new_id(),
            title=p.name,
            day=p.day.isoformat(),
            time=p.hour,
            minutes=60,
            repeat="한 번",
        )
        workspace.save(
            user,
            "calendar",
            dict(revision=doc["revision"], records=[*doc["records"], entry]),
        )
    else:
        with SessionLocal.begin() as db:
            db.add(TodayTask(user_id=user.id, name=p.name, due=p.day.isoformat()))
    return {"ok": True}


def usage(db, user):
    uid = user.id
    types = {}

    def add(name, size):
        types[name] = types.get(name, 0) + size

    def size(d):
        return len(json.dumps(d, ensure_ascii=False).encode())

    for k, d, secret in db.execute(
        select(DockRecord.key, DockRecord.data, DockRecord.secret).where(
            DockRecord.user_id == uid
        )
    ):
        section = k.partition(":")[0]
        add(
            {
                "file": "계정 파일",
                "backup": "예약 백업",
                "forge": "내 앱과 대시보드",
                "versions": "변경 이력",
                "trend": "지표 이력",
            }.get(section, "기타 계정 문서"),
            size(d) + len(secret or ""),
        )
    for cls, attr, title in [
        (AppDocument, "records", "기본 앱"),
        (WidgetInstance, "config", "위젯"),
        (ServiceIntegration, "result", "서비스 캐시"),
        (Bookmark, "url", "북마크 주소"),
    ]:
        for d in db.scalars(select(getattr(cls, attr)).where(cls.user_id == uid)):
            add(title, size(d))
    return types


def sample(db, row, widget, duration, error):
    key = "timing:" + row.id
    data = record(db, row.user_id, key)
    item = db.get(DockRecord, (row.user_id, key))
    if not item:
        item = DockRecord(user_id=row.user_id, key=key)
        db.add(item)
    recent = data.get("list", []) if data.get("rev") == row.revision else []
    item.data = {
        "rev": row.revision,
        "list": [
            [time.time(), int(duration * 1000), int(bool(error)), widget or ""],
            *recent[:199],
        ],
    }


@router.get("/health")
def health(user: User = Depends(require_user)):
    with SessionLocal() as db:
        widgets = list(owned(db, WidgetInstance, user.id))
        scope = json.dumps(
            [w.config for w in widgets]
            + [w.integration_id for w in widgets]
            + [record(db, user.id, k) for k in ("forge", "graphs")]
            + [p.config for p in owned(db, DockProbe, user.id)]
            + [v.settings for v in owned(db, DockHub, user.id)],
            ensure_ascii=False,
        )
        checks = []
        for r in owned(db, ServiceIntegration, user.id):
            timings = record(db, user.id, "timing:" + r.id)
            recent = timings.get("list", []) if timings.get("rev") == r.revision else []

            def stats(ls):
                return dict(
                    count=len(ls),
                    average=round(sum(i[1] for i in ls) / max(1, len(ls))),
                    errors=sum(i[2] for i in ls),
                )

            checks.append(
                dict(
                    id=r.id,
                    name=r.config["name"],
                    provider=r.provider,
                    enabled=r.config["enabled"],
                    used=r.id in scope,
                    at=r.checked_at,
                    **stats(recent),
                    widgets=[
                        dict(
                            id=w.id,
                            name=w.title or w.widget_type,
                            **stats([v for v in recent if v[3] == w.id]),
                        )
                        for w in widgets
                        if w.integration_id == r.id
                    ],
                )
            )
        return dict(storage=usage(db, user), checks=checks)


# Do not keep images or account files in the short-lived text index.
_search_lock = Lock()
_search_docs = OrderedDict()


def index_rows(uid, app, rev, rows):
    from ..content.library import strings

    key = (uid, app, rev)
    with _search_lock:
        old = _search_docs.get(key)
        if old and old[0] > time.monotonic():
            _search_docs.move_to_end(key)
            return old[2]
    entries = []
    for r in rows:
        text = " ".join(x for x in strings(r) if not x.startswith("data:"))
        entries.append(
            (
                r.get("id", ""),
                r.get("title") or r.get("name") or app,
                text,
                text.casefold(),
            )
        )
    size = sum(len(v[2]) + len(v[3]) for v in entries)
    if size <= 2_000_000 and rev:
        with _search_lock:
            for k in list(_search_docs):
                if k[:2] == key[:2] or _search_docs[k][0] < time.monotonic():
                    del _search_docs[k]
            _search_docs[key] = (time.monotonic() + 90, size, entries)
            while (
                len(_search_docs) > 80
                or sum(v[1] for v in _search_docs.values()) > 8_000_000
            ):
                _search_docs.popitem(last=False)
    return entries


@router.get("/search")
def search(
    q: str = Query(min_length=1, max_length=120), user: User = Depends(require_user)
):
    return matches(q,user)

def matches(q,user,references=None):
    from app.modules.registry import registry

    uid = user.id
    with SessionLocal() as db:
        hits = []

        def add(kind, name, parts, ref=""):
            if references is not None and kind+"|"+str(ref) not in references:return
            if len(hits) >= 150:
                return
            text = " ".join(
                str(x)
                for x in parts
                if isinstance(x, (int, float, str)) and not str(x).startswith("data:")
            )
            pos = text.casefold().find(q.casefold())
            if pos >= 0:
                hits.append(
                    dict(
                        kind=kind,
                        title=name[:100],
                        snippet=text[max(pos - 45, 0) : pos + (400 if references else 85)],
                        ref=ref,
                    )
                )

        if "personal" not in registry.disabled:
            for a in owned(db, AppDocument, uid):
                for ref, title, text, lower in index_rows(
                    uid, a.app, a.revision, a.records
                ):
                    if q.casefold() in lower:
                        add(a.app, title, [text], ref)
            for v in owned(db, TodayTask, uid):
                add("할 일", v.name, [v.name, v.due], v.id)
        for a in record(db, uid, "forge").get("apps", []):
            for r in a["rows"]:
                add("내 앱", a["name"], [a["name"], *r["values"].values()], a["id"])
        for b in owned(db, Bookmark, uid):
            add("북마크", b.name, [b.name, b.url], b.id)
        for w in owned(db, WidgetInstance, uid):
            add(
                "위젯",
                w.title or w.widget_type,
                [w.title, w.config.get("text", "")],
                w.id,
            )
        desk = record(db, uid, "forge")
        for b in desk.get("boards", []):
            add(
                "대시보드",
                b["name"],
                [
                    b["name"],
                    *(c["name"] + " " + c.get("text", "") for c in b["blocks"]),
                ],
                b["id"],
            )
        for t in desk.get("tools", {}).get("routines", []):
            add("체크리스트", t["name"], [t["name"], *t["items"]], t["id"])
        for r in desk.get("service_dates", []):
            add("점검 일정", r["name"], [r["name"], r["date"], r.get("note", "")])
        for t in record(db, uid, "graphs").get("graphs", []):
            add(
                "자동화",
                t["name"],
                [t["name"], *(v.get("text", "") for v in t["nodes"])],
                t["id"],
            )
        for key, title, text in db.execute(
            select(
                DockRecord.key,
                DockRecord.data["title"].as_string(),
                DockRecord.data["text"].as_string(),
            ).where(DockRecord.user_id == uid, DockRecord.key.like("page:%"))
        ):
            add("보관 페이지", title or "보관 페이지", [title, text], key[5:])
        for item in desk.get("tools", {}).get("projects", []):
            add("프로젝트", item["name"], [item["name"], item["notes"]], item["id"])
        for data in db.scalars(
            select(DockRecord.data).where(
                DockRecord.user_id == uid, DockRecord.key.like("file:%")
            )
        ):
            add("계정 파일", data["name"], [data["name"], data["album"]])
        return hits


class Rebind(Strict):
    source: Key
    target: Key
    links: bool = False
    widget: str = Field("", max_length=48)
    revision: str = Field("", max_length=64)


@router.post("/rebind", dependencies=write)
def rebind(p: Rebind, user: User = Depends(require_user)):
    from app.dashboard.schemas import SavedWidget
    from app.dashboard.service import validate
    from app.modules.registry import registry
    from ..workspace.studio import version
    from ..content.forge import Desk
    from ..workspace.workbench import changing

    uid = user.id
    with SessionLocal.begin() as db:
        db.get(User, uid, with_for_update=True)
        pair = {
            x.id: x
            for x in db.scalars(
                select(ServiceIntegration)
                .where(
                    ServiceIntegration.user_id == uid,
                    ServiceIntegration.id.in_([p.source, p.target]),
                )
                .order_by(ServiceIntegration.id)
                .with_for_update()
            )
        }
        if len(pair) != 2:
            raise HTTPException(404, "두 연결을 선택하세요.")
        src, dst = pair[p.source], pair[p.target]
        if (
            src.provider != dst.provider
            or not dst.config["enabled"]
            or src.provider in registry.disabled
        ):
            raise HTTPException(422, "같은 종류의 활성 연결이 필요합니다.")
        changes = []
        digest = hashlib.sha256()
        digest.update(
            json.dumps(
                [p.source, p.target, p.links, p.widget, src.revision, dst.revision]
            ).encode()
        )

        def note(label, old, new):
            changes.append(label)
            digest.update(json.dumps([label, old, new], sort_keys=True).encode())

        def swap(x, key=""):
            if isinstance(x, dict):
                return {k: swap(v, k) for k, v in x.items()}
            if isinstance(x, list):
                return [swap(v, key) for v in x]
            return (
                p.target
                if x == p.source
                and key
                in {
                    "server",
                    "service",
                    "servers",
                    "services",
                    "ref",
                    "integration_id",
                    "connection",
                    "source",
                    "binding",
                    "source_id",
                }
                else x
            )

        for w in db.scalars(
            select(WidgetInstance)
            .where(WidgetInstance.user_id == uid)
            .order_by(WidgetInstance.id)
            .with_for_update()
        ):
            if p.widget and p.widget != w.id:
                continue
            data = {k: getattr(w, k) for k in SavedWidget.model_fields}
            updated = swap(data)
            if data != updated:
                checked = validate(db, user, SavedWidget.model_validate(updated))
                note("위젯 · " + (w.title or w.widget_type), data, updated)
                if p.revision:
                    version(db, uid, "widget", w.id, data)
                    w.config = checked["config"]
                    w.integration_id = checked["integration_id"]
        if not p.widget:
            hub = db.get(DockHub, uid, with_for_update=True)
            if hub:
                nxt = swap(hub.settings)
                extra = nxt.get("extra", {})
                for ids in extra.get("bindings", {}).values():
                    if p.source in ids:
                        ids[:] = list(
                            dict.fromkeys(p.target if v == p.source else v for v in ids)
                        )
                if nxt != hub.settings:
                    from ..schemas import Settings

                    Settings.model_validate(nxt)
                    note("독 설정과 자동화 조건", hub.settings, nxt)
                    if p.revision:
                        hub.settings = nxt
                        hub.revision = new_id()
            r = db.get(DockRecord, (uid, "forge"))
            if r:
                d = deepcopy(r.data)
                for k in ("boards", "service_dates", "tools"):
                    if k in d:
                        d[k] = swap(d[k])
                if r.data != d:
                    note("대시보드와 프로젝트 · 점검 일정", r.data, d)
                    if p.revision:
                        d["revision"] = new_id()
                        changing(db, uid, r.data, Desk.model_validate(d), False)
                        r.data = d
            if p.links:
                old = src.config["base_url"].rstrip("/")
                new = dst.config["base_url"].rstrip("/")
                for b in db.scalars(
                    select(Bookmark)
                    .where(
                        Bookmark.user_id == uid,
                        ~Bookmark.id.in_(select(SharedPlacement.bookmark_id)),
                    )
                    .order_by(Bookmark.id)
                    .with_for_update()
                ):
                    if b.url == old or b.url.startswith(
                        (old + "/", old + "?", old + "#")
                    ):
                        target = new + b.url[len(old) :]
                        if len(target) > 2048:
                            raise HTTPException(422, "주소가 너무 깁니다.")
                        note(
                            "북마크 · " + b.name + " → " + urlsplit(target).netloc,
                            b.url,
                            target,
                        )
                        if p.revision:
                            b.url = target
        if p.revision:
            if p.revision != digest.hexdigest():
                raise HTTPException(409, "변경 대상이 달라졌습니다. 다시 확인하세요.")
            event(
                db,
                uid,
                "activity",
                f"연결 교체 · {src.config['name']} → {dst.config['name']} · {len(changes)}건",
            )
        return dict(changes=changes, revision=digest.hexdigest())


@router.get("/timeline/{key}")
def timeline(key: Key, at: float = Query(ge=0), user: User = Depends(require_user)):
    with SessionLocal() as db:
        s = db.get(ServiceIntegration, key)
        if not s or s.user_id != user.id:
            raise HTTPException(404, "연결을 확인하세요.")
        items = [
            dict(
                at=e.at,
                kind=e.kind,
                message=e.message,
                related=s.config["name"].casefold() in e.message.casefold(),
            )
            for e in db.scalars(
                select(DockEvent)
                .where(
                    DockEvent.user_id == user.id,
                    DockEvent.recipient == "",
                    DockEvent.at.between(at - 3600, at + 3600),
                )
                .order_by(DockEvent.at)
                .limit(120)
            )
        ]
        series = record(db, user.id, "trend:" + key).get("series", {})
        for t, values in series.items():
            if abs(float(t) - at) <= 7200:
                items.append(
                    dict(
                        at=float(t),
                        kind="metrics",
                        related=True,
                        message=" · ".join(
                            k + " " + str(round(v[0] / v[1], 2))
                            for k, v in values.items()
                            if v[1]
                        ),
                    )
                )
        return sorted(items, key=lambda x: x["at"])


class Period(Strict):
    days: Literal[0, 7, 30]


@router.get("/reports")
def reports(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return record(db, user.id, "report-plan")


def collect_report(user, days):
    from ..workspace.operations import report

    data = report("week" if days == 7 else "month", user)
    return dict(
        at=time.time(), days=days, monitors=data["monitors"], alarms=data["alarms"][:50]
    )


@router.put("/reports", dependencies=write)
def report_plan(p: Period, user: User = Depends(require_user)):
    item = collect_report(user, p.days) if p.days else None
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "report-plan")
        row.data = dict(
            days=p.days,
            next=time.time() + p.days * 86400 if p.days else 0,
            items=([item] if item else []) + row.data.get("items", [])[:11],
        )
        return row.data


def periodic_reports():
    now = time.time()
    with SessionLocal() as db:
        plans = [
            (uid, plan)
            for uid, plan in db.execute(
                select(DockRecord.user_id, DockRecord.data).where(
                    DockRecord.key == "report-plan"
                )
            )
            if 0 < plan.get("next", 0) <= now
        ]
        for uid, plan in plans[:10]:
            u = db.get(User, uid)
            if not u or not u.active:
                continue
            item = collect_report(u, plan["days"])
            with SessionLocal.begin() as tx:
                r = locked(tx, uid, "report-plan")
                if r.data == plan:
                    r.data = {
                        **plan,
                        "next": now + plan["days"] * 86400,
                        "items": [item, *plan.get("items", [])[:11]],
                    }
                    event(
                        tx,
                        uid,
                        "briefing",
                        f"{plan['days']}일 운영 보고서 · 경보 {len(item['alarms'])}건",
                    )


@router.get("/templates")
def template(user: User = Depends(require_user)):
    from app.dashboard.service import rows_for, snapshot
    from ..content.forge import Desk

    with SessionLocal() as db:
        d = Desk.model_validate(record(db, user.id, "forge")).model_dump(mode="json")
        for a in d["apps"]:
            a["rows"] = []
        widgets = snapshot(rows_for(db, user.id))["widgets"]
        for w in widgets:
            w.update(integration_id=None, source_id=None, enabled=False)
            if w["widget_type"] == "personal.note":
                w["config"]["text"] = "새 메모"
        return dict(
            format="dock-kit-1",
            apps=d["apps"],
            boards=d["boards"],
            widgets=widgets,
            graphs=record(db, user.id, "graphs").get("graphs", []),
        )


@router.post("/templates", dependencies=write)
def apply_template(p: dict, user: User = Depends(require_user)):
    from ..workspace.workbench import unpack
    from ..content.forge import Desk
    from ..automation.automata import Graph
    from app.dashboard.service import rows_for, validate
    from app.dashboard.schemas import MAX_NEW_WIDGETS, SavedWidget
    from pydantic import ValidationError

    if p.get("format") != "dock-kit-1" or len(json.dumps(p).encode()) > 4 * MIB:
        raise HTTPException(422, "템플릿 파일 형식을 확인하세요.")
    try:
        with SessionLocal.begin() as db:
            db.get(User, user.id, with_for_update=True)
            desk = Desk(apps=p["apps"], boards=p["boards"])
            graphs = [Graph.model_validate(g) for g in p["graphs"]]
            for app in desk.apps:
                app.rows = []
            widgets = p["widgets"]
            if (
                not isinstance(widgets, list)
                or len(widgets) + len(rows_for(db, user.id)) > MAX_NEW_WIDGETS
            ):
                raise ValueError()
            mapping = {}
            for item in widgets:
                uid = item["id"]
                if not isinstance(uid, str) or uid in mapping or not uid:
                    raise ValueError()
                data = SavedWidget.model_validate(
                    {
                        **{k: item[k] for k in SavedWidget.model_fields},
                        "enabled": False,
                        "integration_id": None,
                        "source_id": None,
                    }
                )
                v = validate(db, user, data, restoring=True)
                mapping[uid] = new_id()
                db.add(WidgetInstance(id=mapping[uid], user_id=user.id, **v))
            for b in desk.boards:
                for cell in b.blocks:
                    if cell.kind == "widget" and cell.ref not in mapping:
                        cell.ref = ""
            bundle = dict(
                desk=desk.model_dump(mode="json"),
                graphs=[g.model_dump() for g in graphs],
                files=[],
            )
            unpack(db, user, {"bundle": bundle}, {"apps", "flows"}, "merge", mapping)
            return {"ok": True}
    except (KeyError, ValueError, TypeError, ValidationError) as exc:
        raise HTTPException(422, "앱과 위젯 수, 파일 내용을 확인하세요.") from exc


@router.get("/settings")
def revisions(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return record(db, user.id, "versions:settings:all").get("items", [])
