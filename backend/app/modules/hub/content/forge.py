"""Schema-backed private apps, reusable queries and account-scoped workbench settings."""

import json
import os
import subprocess
import sys
import threading
import time
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field, HttpUrl, model_validator
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import require_mutation_header, require_user
from app.db.models import AppDocument, DockRecord, ServiceIntegration, User, new_id
from app.db.session import SessionLocal
from app.modules.base import Options, Widget
from app.modules.custom.formula import calculate

from ..automation.flows import locked
from ..workspace.lenses import Lens
from ..schemas import Key, Name, Strict
from ..worker import event

router = APIRouter(prefix="/api/hub/forge")
write = [Depends(require_mutation_header)]


class View(Options):
    lens: Lens | None = Field(None,exclude_if=lambda x:x is None)
    source: str = Field(
        "all", pattern=r"^[a-zA-Z0-9_-]{1,48}$", title="앱 또는 검색 범위"
    )
    term: str = Field("", max_length=100, title="검색어")
    send: str = Field("", pattern=r"^[a-zA-Z0-9_-]{0,36}$", title="보낼 채널")
    receive: str = Field("", pattern=r"^[a-zA-Z0-9_-]{0,36}$", title="받을 채널")


widget = Widget("hub.view", "내 앱과 검색 결과", View, size=(6, 4))


class FieldSpec(Strict):
    id: Key
    name: Name
    type: Literal[
        "text",
        "number",
        "date",
        "image",
        "check",
        "formula",
        "link",
        "select",
        "rollup",
    ]
    option: str = Field("", max_length=200)
    required: bool = False
    hidden: bool = False
    hint: str = Field("", max_length=100)
    wide: bool = False
    when: Key | None = None
    equals: str = Field("", max_length=200)


def visible(fields, values):
    shown = set()
    for f in fields:
        if not f.hidden and (not f.when or f.when in shown and values.get(f.when,"") == f.equals):
            shown.add(f.id)
    return shown


class Item(Strict):
    id: Key
    values: dict[Key, str] = Field(max_length=16)


class App(Strict):
    id: Key
    name: Name
    view: Literal["table", "cards", "kanban", "calendar"]
    chart: list[Key] = Field(default_factory=list, max_length=3)
    fields: list[FieldSpec] = Field(min_length=1, max_length=16)
    rows: list[Item] = Field(default_factory=list, max_length=1000)

    @model_validator(mode="after")
    def valid(self):
        names = {f.id: f for f in self.fields}
        if len(names) != len(self.fields) or len({r.id for r in self.rows}) != len(
            self.rows
        ):
            raise ValueError("duplicate key")
        for idx, f in enumerate(self.fields):
            if f.when and not any(p.id == f.when and p.type in ("check","text","number","date","select") for p in self.fields[:idx]):
                raise ValueError("condition must reference an earlier question")
            if f.type == "formula":
                calculate(f.option, [1.0] * idx, validate=True)
            if f.type == "select" and not f.option:
                raise ValueError("missing choices")
        for r in self.rows:
            shown=visible(self.fields,r.values)
            if any(
                f.required
                and f.id in shown
                and f.type not in ("rollup", "formula")
                and not r.values.get(f.id, "").strip()
                for f in names.values()
            ):
                raise ValueError("required")
            for k, v in r.values.items():
                f = names.get(k)
                if not f or len(v) > (180000 if f.type == "image" else 4000):
                    raise ValueError("unknown field or too long")
                if not v:
                    continue
                if f.type == "date":
                    date.fromisoformat(v)
                if f.type == "number" and not abs(float(v)) <= 1e18:
                    raise ValueError("number")
                if f.type == "image" and not v.startswith(
                    (
                        "data:image/jpeg;base64,",
                        "data:image/png;base64,",
                        "data:image/webp;base64,",
                    )
                ):
                    raise ValueError("image")
                if f.type == "check" and v not in ("1", "0"):
                    raise ValueError("check")
                if f.type == "select" and v not in f.option.split(","):
                    raise ValueError("choice")
        return self


class Shortcut(Strict):
    title: Name
    action: Literal["app", "page", "tool", "flow", "mask", "link", "macro"]
    target: str = Field("", max_length=100)


class Clip(Strict):
    title: Name
    detail: str = Field("", max_length=3000)
    source: str = Field("", max_length=80)


class Release(Strict):
    repo: str = Field(pattern=r"^[\w-]{1,60}/[\w.-]{1,80}$")
    current: Name


class Checklist(Strict):
    id: Key
    name: Name
    steps: list[Name] = Field(min_length=1, max_length=40)
    done: list[int] = Field(default_factory=list, max_length=40)


class Station(Strict):
    title: Name
    url: str = Field(max_length=1500, pattern=r"^https://[^\s]+$")
    podcast: bool = False


class Signal(Strict):
    server: str = Field("", max_length=48)
    field: str = Field("", max_length=100)
    sample: float = Field(25, ge=-1e15, le=1e15)


class Face(Strict):
    id: Key
    x: int = Field(0, ge=0, le=11)
    y: int = Field(0, ge=0, le=23)
    w: int = Field(4, ge=1, le=12)
    h: int = Field(2, ge=1, le=24)
    kind: Literal["text", "value", "graph", "icon", "action", "bar"]
    label: str = Field("", max_length=250)
    tone: Literal["mauve", "green", "red", "peach", "blue", "text"] = "mauve"
    panel: str = Field("", max_length=80)
    when: Literal["always", "gt", "lt", "missing"] = "always"
    threshold: float = Field(0, ge=-1e15, le=1e15)


class Design(Strict):
    inputs: list[Signal] = Field(default_factory=list, max_length=6)
    formula: str = Field("A", max_length=128)
    faces: list[Face] = Field(default_factory=list, max_length=40)

    @model_validator(mode="after")
    def check(self):
        if any(x.x + x.w > 12 or x.y + x.h > 24 for x in self.faces) or len(
            {x.id for x in self.faces}
        ) != len(self.faces):
            raise ValueError("invalid grid")
        return self


class Block(Strict):
    id: Key
    kind: Literal[
        "widget",
        "app",
        "status",
        "alarms",
        "maintenance",
        "memo",
        "history",
        "designer",
        "repeat",
        "form",
        "checklist",
        "links",
        "events",
    ]
    ref: str = Field("", max_length=48)
    name: Name
    text: str = Field("", max_length=1000)
    design: Design | None = None
    span: Literal[1, 2, 3, 4, 6, 12] = 6
    height: int = Field(200, ge=96, le=760)


class Board(Strict):
    id: Key
    name: Name
    blocks: list[Block] = Field(default_factory=list, max_length=32)

    @model_validator(mode="after")
    def unique(self):
        if len({b.id for b in self.blocks}) != len(self.blocks):
            raise ValueError("duplicate block")
        return self


class ServiceDate(Strict):
    id: Key
    server: Key
    name: Name
    date: date
    note: str = Field("", max_length=400)
    done: bool = False
    kind: Literal["maintenance", "disk"] = "maintenance"
    hours: int = Field(0, ge=0, le=999999)
    wear: int = Field(0, ge=0, le=255)


class Routine(Strict):
    id: Key
    name: Name
    items: list[Name] = Field(min_length=1, max_length=40)
    checks: list[int] = Field(default_factory=list, max_length=40)
    period: Literal[1, 7, 14, 30] = 7
    since: float = Field(0, ge=0, le=1e12)
    history: list[float] = Field(default_factory=list, max_length=64)


class Project(Strict):
    id: Key
    name: Name
    links: list[Key] = Field(default_factory=list, max_length=80)
    services: list[Key] = Field(default_factory=list, max_length=60)
    apps: list[Key] = Field(default_factory=list, max_length=24)
    boards: list[Key] = Field(default_factory=list, max_length=16)
    notes: str = Field("", max_length=4000)


class Tools(Strict):
    variables: dict[Key, str] = Field(default_factory=dict, max_length=40)
    hidden: list[Name] = Field(default_factory=list, max_length=60)
    relations: dict[Key, list[Key]] = Field(default_factory=dict, max_length=400)
    projects: list[Project] = Field(default_factory=list, max_length=50)
    routines: list[Routine] = Field(default_factory=list, max_length=40)
    plans: dict[Key, str] = Field(default_factory=dict, max_length=120)
    rate: float = Field(150, ge=0, le=1e7)

    @model_validator(mode="after")
    def limit(self):
        if (
            any(len(v) > 300 for v in self.variables.values())
            or any(len(v) > 2400 for v in self.plans.values())
            or any(len(v) > 64 for v in self.relations.values())
        ):
            raise ValueError("value limit")
        return self


class Desk(Strict):
    tools: Tools = Field(default_factory=Tools)
    boards: list[Board] = Field(default_factory=list, max_length=16)
    service_dates: list[ServiceDate] = Field(default_factory=list, max_length=160)
    revision: str = Field("", max_length=48)
    apps: list[App] = Field(default_factory=list, max_length=24)
    buttons: list[Shortcut] = Field(default_factory=list, max_length=8)
    hidden: list[Name] = Field(default_factory=list, max_length=30)
    favorites: list[Name] = Field(default_factory=list, max_length=30)
    mask: list[Name] = Field(
        default_factory=lambda: ["links", "cards", "notes"], max_length=8
    )
    basket: list[Clip] = Field(default_factory=list, max_length=150)
    releases: list[Release] = Field(default_factory=list, max_length=60)
    guides: list[Checklist] = Field(default_factory=list, max_length=40)
    stations: list[Station] = Field(default_factory=list, max_length=80)
    targets: dict[Key, float] = Field(default_factory=dict, max_length=80)

    @model_validator(mode="after")
    def check(self):
        if len({v.id for v in self.boards}) != len(self.boards):
            raise ValueError("duplicate board")
        if len({v.id for v in self.apps}) != len(self.apps):
            raise ValueError("duplicate app")
        if not all(0 <= t <= 100 for t in self.targets.values()):
            raise ValueError("objective")
        if len(self.model_dump_json().encode()) > 4000000:
            raise ValueError("4 MB maximum")
        return self


@router.get("")
def get(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "forge"))
        return Desk.model_validate(row.data if row else {})


@router.put("", dependencies=write)
def save(d: Desk, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "forge")
        if row.data.get("revision", "") != d.revision:
            raise HTTPException(
                409, "다른 창에서 변경했습니다. 최신 상태를 불러와 다시 시도하세요."
            )
        from ..workspace.workbench import changing

        changing(db, user.id, row.data, d)
        d.revision = new_id()
        row.data = d.model_dump(mode="json")
        row.at = time.time()
        return d


@router.get("/index")
def index(user: User = Depends(require_user)):
    from app.modules.registry import registry

    if "personal" in registry.disabled:
        return []
    with SessionLocal() as db:
        items = []
        for key, rows in db.execute(
            select(AppDocument.app, AppDocument.records).where(
                AppDocument.user_id == user.id
            )
        ):
            for r in rows[:500]:
                title = (
                    r.get("title") or r.get("name") or r.get("label") or r.get("text")
                )
                parts = [
                    str(v)[:250]
                    for k, v in r.items()
                    if k != "id"
                    and isinstance(v, (str, int, float))
                    and not str(v).startswith("data:")
                ]
                if not parts:
                    continue
                items.append(
                    dict(
                        app=key,
                        id=r.get("id", ""),
                        title=str(title or parts[0])[:80],
                        detail=" · ".join(parts)[:320],
                    )
                )
                if len(items) >= 3000:
                    return items
        return items


@router.post("/release", dependencies=write)
def release(p: Release, user: User = Depends(require_user)):
    from app.integrations.readings import slots
    from app.integrations.transport import Client

    if p.repo.split("/")[1] in (".", ".."):
        raise HTTPException(422, "저장소 이름을 확인하세요.")
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "잠시 후 다시 시도하세요.")
    try:
        c = Client(dict(base_url="https://api.github.com", allow_private=False), "")
        r = c.get(
            "/repos/" + p.repo + "/releases/latest",
            headers={"User-Agent": "CatppuccinDock"},
        )
        return dict(tag=r["tag_name"], published=r.get("published_at"))
    except Exception:
        raise HTTPException(502, "공개 릴리스 또는 요청 한도를 확인하세요.") from None
    finally:
        slots.release()


slot = threading.BoundedSemaphore(1)


def read_file(mode, page, raw, starts=""):
    from ..portability.rehearse import isolated
    if not slot.acquire(False):
        raise HTTPException(429, "다른 파일을 처리하고 있습니다.")
    try:
        def run(extra):
            return subprocess.run(
            [sys.executable, "-m", "app.modules.hub.content.reader", "restore" if mode=="rehearse" else mode, str(page), starts],
            input=raw,
            env={
                "PATH": "/usr/local/bin:/usr/bin:/bin",
                "HOME": "/tmp",
                **extra,
                **({"TESSDATA_PREFIX": os.environ["TESSDATA_PREFIX"]}
                   if mode == "ocr" and "TESSDATA_PREFIX" in os.environ else {}),
                "OMP_THREAD_LIMIT": "1",
                "PYTHONDONTWRITEBYTECODE": "1",
            },
            capture_output=True,
            timeout=40,
            check=True,
        )
        if mode=="rehearse":
            with isolated() as (env,report):
                report.update(json.loads(run(env).stdout))
            return report
        return json.loads(run({}).stdout)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            422, "파일, 페이지 번호, 비밀번호 또는 크기 제한을 확인하세요."
        ) from None
    finally:
        slot.release()


@router.post("/read/{mode}", dependencies=write)
async def read(
    request: Request,
    mode: Literal["restore", "rehearse", "epub", "ocr", "pages", "split"],
    starts: str = Query("", max_length=160, pattern=r"^(?:[0-9]{1,4}(?:,[0-9]{1,4}){0,29})?$"),
    page: int = Query(1, ge=1, le=2000),
    user: User = Depends(require_user),
):
    raw = bytearray()
    async for buf in request.stream():
        if len(raw) + len(buf) > 24 * 1024**2:
            raise HTTPException(413, "파일은 24 MiB까지 처리할 수 있습니다.")
        raw.extend(buf)
    return await run_in_threadpool(read_file, mode, page, bytes(raw), starts)


class Podcast(Strict):
    url: HttpUrl


@router.post("/podcast", dependencies=write)
def podcast(p: Podcast, user: User = Depends(require_user)):
    from app.integrations.readings import slots
    from app.integrations.transport import Client

    if p.url.scheme != "https" or p.url.username or p.url.password or p.url.fragment:
        raise HTTPException(422, "공개 HTTPS 피드 주소를 확인하세요.")
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "잠시 후 다시 시도하세요.")
    try:
        c = Client(dict(base_url=str(p.url).split("?")[0], allow_private=False), "")
        root = c.exchange(
            "",
            query=dict(p.url.query_params()),
            mode="xml",
            accept="application/rss+xml,application/xml",
            headers={"User-Agent": "CatppuccinDock"},
        )
        results = []
        for i in root.findall(".//item"):
            audio = i.find("enclosure")
            if audio is not None and audio.get("url", "").startswith("https://"):
                results.append(
                    dict(
                        name=i.findtext("title", "에피소드")[:160],
                        url=audio.get("url")[:2048],
                    )
                )
        return results[:60]
    except Exception:
        raise HTTPException(422, "RSS 피드를 읽을 수 없습니다.") from None
    finally:
        slots.release()


class Edit(Strict):
    base: str = Field(max_length=2000)
    text: str = Field(max_length=2000)
    title: Name
    index: int = Field(ge=0, lt=80)


def delta(before, after):
    a = 0
    while a < min(len(before), len(after)) and before[a] == after[a]:
        a += 1
    z = 0
    while z < min(len(before), len(after)) - a and before[-1 - z] == after[-1 - z]:
        z += 1
    return a, len(before) - z, after[a : len(after) - z]


def merge(base, left, right):
    if left == right or left == base:
        return right
    if right == base:
        return left
    (a, b, t), (x, y, v) = sorted((delta(base, left), delta(base, right)))
    if b > x or a == x:
        raise HTTPException(409, "같은 구간을 수정했습니다. 두 내용을 비교하세요.")
    return base[:a] + t + base[b:x] + v + base[y:]


@router.put("/live/{owner}/{key}", dependencies=write)
def live(owner: int, key: Key, p: Edit, user: User = Depends(require_user)):
    from ..teams.collaboration import existing, space_view

    with SessionLocal.begin() as db:
        row = existing(db, owner, key)
        s = space_view(row, user.id)
        if s["role"] == "view":
            raise HTTPException(403, "편집 권한이 필요합니다.")
        entries = list(s["entries"])
        if (
            p.index >= len(entries)
            or entries[p.index]["title"] != p.title
            or entries[p.index]["kind"] not in ("메모", "보드")
        ):
            raise HTTPException(409, "공유 항목이 바뀌었습니다.")
        v = entries[p.index]
        text = merge(p.base, v["detail"], p.text)
        if len(text) > 2000:
            raise HTTPException(422, "2,000자 이내로 입력하세요.")
        entries[p.index] = {**v, "detail": text}
        row.data = {**row.data, "entries": entries, "revision": new_id()}
        row.at = time.time()
        return space_view(row, user.id)


class Watch(Strict):
    enabled: bool
    capture: bool = False


def sample(user, key, auto=False):
    from ..infrastructure.remote import Action, remote

    data = remote(key, Action(action="configuration"), user)
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "watch:" + key)
        if auto and not row.data.get("enabled"):
            return
        now = time.time()
        records = row.data.get("records", [])
        data["rows"].sort(key=lambda r: r["name"])
        if len(json.dumps(data)) > 120000:
            raise HTTPException(422, "구성 목록 크기가 한도를 초과했습니다.")
        if not records or records[0]["data"] != data:
            if records:
                event(
                    db,
                    user.id,
                    "warning",
                    "컨테이너 구성이 변경되었습니다 · "
                    + row.data.get("name", "Docker"),
                )
            records = [dict(at=now, data=data)] + records[:19]
        row.data = {**row.data, "records": records, "at": now, "error": ""}


class Review(Strict):
    at: float
    approve: bool
    comment: str = Field("", max_length=250)


@router.post("/watch/{key}/review", dependencies=write)
def review(key: Key, p: Review, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "watch:" + key)
        records = r.data.get("records", [])
        if not records or records[0]["at"] != p.at:
            raise HTTPException(409, "최신 구성을 다시 확인하세요.")
        decision = dict(
            at=time.time(), by=user.username, approve=p.approve, comment=p.comment
        )
        r.data = {
            **r.data,
            "records": [{**records[0], "review": decision}, *records[1:]],
        }
        event(
            db,
            user.id,
            "activity",
            r.data.get("name", "Docker")
            + " · 구성 변경 "
            + ("승인" if p.approve else "반려"),
        )
        return decision


@router.get("/watch")
def watchlist(user: User = Depends(require_user)):
    from app.modules.registry import registry

    with SessionLocal() as db:
        return {
            r.key[6:]: r.data
            for r, s in db.execute(
                select(DockRecord, ServiceIntegration)
                .join(
                    ServiceIntegration,
                    (ServiceIntegration.user_id == DockRecord.user_id)
                    & (DockRecord.key == "watch:" + ServiceIntegration.id),
                )
                .where(DockRecord.user_id == user.id)
            )
            if s.config.get("enabled") and s.provider not in registry.disabled
        }


@router.post("/watch/{key}", dependencies=write)
def watch(key: Key, p: Watch, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        s = db.get(ServiceIntegration, key)
        if (
            not s
            or s.user_id != user.id
            or s.provider not in ("docker", "portainer")
            or not s.config.get("enabled")
        ):
            raise HTTPException(404, "연결을 확인하세요.")
        row = locked(db, user.id, "watch:" + key)
        row.data = {
            **row.data,
            "enabled": p.enabled,
            "name": s.config["name"],
            "revision": s.revision,
        }
    if p.capture:
        sample(user, key)
    return watchlist(user)


def tick():
    now = time.time()
    with SessionLocal.begin() as db:
        todo = []
        for row in db.scalars(
            select(DockRecord)
            .where(DockRecord.key.like("watch:%"), DockRecord.at < now - 3600)
            .limit(50)
            .with_for_update(skip_locked=True)
        ):
            key = row.key[6:]
            srv = db.get(ServiceIntegration, key)
            u = db.get(User, row.user_id)
            row.at = now
            if (
                u
                and u.active
                and row.data.get("enabled")
                and srv
                and srv.user_id == u.id
                and srv.config.get("enabled")
                and srv.revision == row.data.get("revision")
            ):
                todo.append((u, key))
    for u, key in todo:
        try:
            sample(u, key, True)
        except Exception:
            with SessionLocal.begin() as db:
                row = db.get(DockRecord, (u.id, "watch:" + key))
                if row:
                    row.data = {**row.data, "error": "구성을 조회하지 못했습니다."}


def file_meta(db, uid):
    return list(
        db.scalars(
            select(DockRecord.data)
            .where(DockRecord.user_id == uid, DockRecord.key.like("file:%"))
            .order_by(DockRecord.at.desc())
        )
    )


@router.get("/files")
def account_files(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return [f for f in file_meta(db, user.id) if not f.get('isolated')]


@router.post("/files", dependencies=write)
async def transfer(
    request: Request, name: Name, album: Name, user: User = Depends(require_user), project: Name | None = None
):
    from app.core.security import cipher

    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > 8 * 1024**2:
            raise HTTPException(413, "계정에 보관하는 파일은 8 MiB까지 지원합니다.")
        payload.extend(chunk)

    def put():
        key = new_id()
        with SessionLocal.begin() as db:
            db.scalar(select(User.id).where(User.id==user.id).with_for_update())
            row = locked(db, user.id, "file:" + key)
            current = file_meta(db, user.id)
            if (
                len(current) >= 120
                or sum(x["size"] for x in current) + len(payload) > 64 * 1024**2
            ):
                raise HTTPException(
                    409, "계정 보관 한도 120개 또는 64 MiB를 초과합니다."
                )
            row.secret = cipher().encrypt(bytes(payload)).decode()
            row.data = dict(
                id=key, name=name, album=album, at=time.time(), size=len(payload)
            )
            if project:
                from ..infrastructure.assets import Family
                store = locked(db,user.id,"attachments")
                groups=store.data.get("groups",{})
                if len(groups)>=120:
                    raise HTTPException(409,"첨부 그룹 한도에 도달했습니다.")
                group=Family(name=name, versions=[key], places={"project:"+project:key})
                store.data=dict(groups={**groups,new_id():group.model_dump()},revision=new_id())
            return row.data

    return await run_in_threadpool(put)


@router.get("/files/{key}")
def download(key: Key, user: User = Depends(require_user)):
    from fastapi import Response

    from app.core.security import cipher

    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "file:" + key))
        if not r or r.data.get("isolated"):
            raise HTTPException(404, "파일을 찾지 못했습니다.")
        return Response(
            cipher().decrypt(r.secret.encode()),
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": 'attachment; filename="download"',
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )


@router.delete("/files/{key}", dependencies=write)
def discard(key: Key, user: User = Depends(require_user)):
    from ..infrastructure.assets import guard_delete
    from ..portability.transfers import lock
    with SessionLocal.begin() as db:
        lock(db,user.id)
        guard_delete(db,user.id,key)
        r = db.get(DockRecord, (user.id, "file:" + key), with_for_update=True)
        if not r:
            raise HTTPException(404, "파일을 찾지 못했습니다.")
        db.delete(r)
        return {"deleted": True}
