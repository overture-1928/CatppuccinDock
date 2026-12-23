"""Personal workspaces, revisions, opt-in remote control and schedules."""

import json, re, time
from datetime import datetime
from typing import Literal
from urllib.parse import quote
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, HttpUrl, model_validator
from sqlalchemy import select
from app.api.dependencies import require_user, require_mutation_header
from app.db.models import (
    DockHub,
    DockRecord,
    DockEvent,
    User,
    ServiceIntegration,
    new_id,
)
from app.db.session import SessionLocal
from app.integrations.readings import Connection, slots
from app.integrations.transport import Client, ServiceError
from ..content import assistant
from ..automation.flows import locked, deliver
from ..schemas import Strict, Name, Key
from ..worker import event
from ..content.library import page_image

router = APIRouter(prefix="/api/hub/studio")
write = [Depends(require_mutation_header)]


def version(db, uid, kind, key, data, *, widget_id=None):
    r = locked(db, uid, "versions:" + kind + ":" + key)
    entry = dict(at=time.time(), data=data)
    if widget_id:
        entry["widget_id"] = widget_id
    versions = [entry, *r.data.get("items", [])[:7]]
    while len(versions) > 1 and len(json.dumps(versions, ensure_ascii=False)) > 1500000:
        versions.pop()
    r.data = {"items": versions}


@router.get("/versions/{kind}/{key}")
def versions(
    kind: Literal["app", "widget"], key: Key, user: User = Depends(require_user)
):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "versions:" + kind + ":" + key))
        return row.data if row else dict(items=[])


class Tab(Strict):
    title: str = Field("", max_length=180)
    url: HttpUrl

    @model_validator(mode="after")
    def safe(self):
        if self.url.username or self.url.password:
            raise ValueError("credentials")
        return self


class Group(Strict):
    name: Name
    tabs: list[Tab] = Field(max_length=100, min_length=1)


class Binding(Strict):
    server: Key
    field: str = Field("", max_length=60)
    query: str = Field("", max_length=1024)


class Journal(Strict):
    server: Key
    message: str = Field(min_length=1, max_length=2000)
    at: float = Field(ge=0, le=1e13)


class Schedule(Strict):
    id: Key
    time: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    zone: Name
    prompt: str = Field(min_length=1, max_length=1000)
    channel: Literal["dock", "discord", "telegram", "ntfy"]
    errorsOnly: bool = True
    server: Key
    model: str = Field(min_length=1, max_length=160)

    @model_validator(mode="after")
    def validate_zone(self):
        try:
            ZoneInfo(self.zone)
        except Exception:
            raise ValueError("timezone") from None
        return self


class Options(Strict):
    revision: str = Field("", max_length=48)
    bindings: dict[Key, Binding] = Field(default_factory=dict, max_length=500)
    groups: list[Group] = Field(default_factory=list, max_length=20)
    journal: list[Journal] = Field(default_factory=list, max_length=200)
    delay: int = Field(15, ge=1, le=1440)
    channel: Literal["", "discord", "telegram", "ntfy"] = ""
    rules: list[Schedule] = Field(default_factory=list, max_length=8)

    @model_validator(mode="after")
    def unique_rules(self):
        if len({r.id for r in self.rules}) != len(self.rules):
            raise ValueError("duplicate rules")
        return self


@router.get("")
def get(user: User = Depends(require_user)):
    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "studio"))
        return Options.model_validate(r.data if r else {})


@router.put("", dependencies=write)
def save(p: Options, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "studio")
        if p.revision != r.data.get("revision", ""):
            raise HTTPException(409, "다른 기기의 변경을 확인하고 다시 시도하세요.")
        stamps = locked(db, user.id, "studio-stamps")
        previous = stamps.data
        revisions = {}
        for rule in p.rules:
            if rule.model_dump() in r.data.get("rules", []):
                revisions[rule.id] = previous.get(rule.id)
                continue
            if "servers" not in assistant.prefs(db, user.id).scopes:
                raise HTTPException(403, "서버 자료 권한을 먼저 허용하세요.")
            assistant.connect(db, user.id, rule.server)
            revisions[rule.id] = db.get(ServiceIntegration, rule.server).revision
        stamps.data = revisions
        p.revision = new_id()
        r.at = time.time()
        r.data = p.model_dump(mode="json")
        return p


class Clipboard(Strict):
    text: str = Field("", max_length=16000)
    image: str = Field("", max_length=3600000)
    remove: str = Field("", max_length=48)


@router.post("/clipboard", dependencies=write)
def clipboard(body: Clipboard, user: User = Depends(require_user)):
    image = page_image(body.image) if body.image else ""
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "clipboard")
        now = time.time()
        items = [
            v
            for v in r.data.get("items", [])
            if v["at"] > now - 86400 and body.remove not in (v["id"], "all")
        ]
        if body.text or image:
            items.insert(0, dict(id=new_id(), at=now, text=body.text, image=image))
        r.data = {"items": items[:10]}
        return r.data


class Broadcast(Strict):
    device: Key
    targets: list[Key] = Field(min_length=1, max_length=16)
    transfer: str = Field("",max_length=48,pattern=r"^[a-zA-Z0-9_-]*$")
    action: Literal["cue", "play", "pause", "volume", "next", "previous"]
    track: dict | None = None
    offset: int = Field(0, ge=0, le=864000)
    volume: int = Field(80, ge=0, le=100)


@router.post("/rooms", dependencies=write)
def broadcast(body: Broadcast, user: User = Depends(require_user)):
    from .desk import PlaylistItem
    from pydantic import ValidationError

    track = None
    if body.action == "cue":
        try:
            track = PlaylistItem.model_validate(body.track).model_dump()
        except ValidationError as e:
            raise HTTPException(422, "이 곡은 전송할 수 없습니다.") from e
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "remotes")
        now = time.time()
        data = dict(r.data)
        targets = set(body.targets) - {body.device}
        if not targets or any(
            k not in data or data[k]["at"] < now - 25 for k in targets
        ):
            raise HTTPException(409, "재생 기기 목록을 새로고침하세요.")
        if body.transfer and (body.action!="cue" or len(targets)!=1):
            raise HTTPException(422,"인계할 방을 하나 선택하세요.")
        for k in targets:
            data[k] = {
                **data[k],
                "command": dict(
                    action=body.action,
                    track=track,
                    offset=body.offset,
                    volume=body.volume,
                    at=now,
                    room=True,
                    **({"transfer":body.transfer} if body.transfer else {}),
                ),
            }
        r.data = data
        return {"count": len(targets)}


class Device(Strict):
    device: Key
    name: str = Field("", max_length=50)
    target: str = Field("", max_length=48)
    command: Literal[
        "", "toggle", "next", "previous", "bookmarks", "widgets", "calendar", "app", "outline", "metric"
    ] = ""
    ref: str = Field("", max_length=64, pattern=r"^[A-Za-z0-9_-]*$")
    app: str = Field("", max_length=40, pattern="^[a-z0-9-]*$")
    leave: bool = False
    playing: bool = False
    song: str = Field("", max_length=240)
    playing_id: str=Field("",max_length=120,pattern=r"^[a-zA-Z0-9_:-]*$")
    transfer: str=Field("",max_length=48,pattern=r"^[a-zA-Z0-9_-]*$")
    output: str=Field("",max_length=100)


@router.post("/devices", dependencies=write)
def devices(body: Device, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "remotes")
        now = time.time()
        online = {k: v for k, v in r.data.items() if v["at"] > now - 25}
        command = None
        if body.command:
            dest = online.get(body.target)
            if not dest:
                raise HTTPException(409, "수신 기기가 오프라인입니다.")
            if body.command in ("outline", "metric"):
                if not body.ref or body.target == body.device:
                    raise HTTPException(422, "보조 기기와 표시할 자료를 지정하세요.")
                dest["command"] = dict(action=body.command, ref=body.ref, at=now)
            else:
                dest["command"] = dict(action=body.command, app=body.app, at=now)
        elif body.leave:
            online.pop(body.device, None)
        elif body.name:
            command = online.get(body.device, {}).get("command")
            online[body.device] = dict(
                at=now, name=body.name, playing=body.playing, song=body.song,
                playing_id=body.playing_id,transfer=body.transfer if body.playing else "",output=body.output
            )
        if len(online) > 16:
            raise HTTPException(409, "수신 기기가 너무 많습니다.")
        r.data = dict(online)
        from sqlalchemy.orm.attributes import flag_modified

        flag_modified(r, "data")
        return dict(
            devices=[
                dict(
                    id=k,
                    name=v["name"],
                    **({key:v[key] for key in ("playing_id","transfer","output") if v.get(key)}),
                    **(
                        {"song": v.get("song"), "playing": v.get("playing")}
                        if v.get("song")
                        else {}
                    ),
                )
                for k, v in online.items()
                if k != body.device
            ],
            command=command if command and command["at"] > now - 12 else None,
        )


def field_paths(obj, path=""):
    if len(path) > 240 or path.count(".") >= 16:
        return
    if isinstance(obj, (list, dict)):
        for key, value in enumerate(obj) if isinstance(obj, list) else obj.items():
            if not re.fullmatch(r"[\w-]+", str(key)) or re.search(
                "pass|secret|token|auth|cookie|api.?key", str(key), re.I
            ):
                continue
            yield from field_paths(value, (path + "." if path else "") + str(key))
    elif path and obj is not None:
        yield dict(name=path, state=type(obj).__name__)


@router.post("/fields", dependencies=write)
def preview_fields(data: Connection, user: User = Depends(require_user)):
    from app.modules.registry import registry
    from itertools import islice

    if "jsonapi" in registry.disabled:
        raise HTTPException(404)
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "다른 조회가 끝나면 다시 시도하세요.")
    try:
        c = Client(data.model_dump(mode="json", exclude={"token"}), data.token or "")
        raw = c.get("", auth="Bearer " + c.secret if c.secret else None)
        return {"rows": list(islice(field_paths(raw), 300))}
    except (ServiceError, ValueError, OSError, TypeError, RecursionError):
        raise HTTPException(502, "API 응답과 접근 설정을 확인하세요.") from None
    finally:
        slots.release()


def inventory(c, k, conf, p):
    from itertools import islice

    scope = conf.get("scope", "")

    def fetch(path, **params):
        return c.get(
            path,
            query=params,
            auth="Bearer " + c.secret if c.secret else None,
            headers={"User-Agent": "CatppuccinDock"},
        )

    rows = []
    if k == "jsonapi" and p.action == "fields":
        rows = list(islice(field_paths(fetch("")), 300))
    elif k == "github":
        runs = (
            {"workflow_runs": []}
            if p.item == "repos"
            else fetch("/repos/" + scope + "/actions/runs", per_page=30)
        )
        rows = [
            dict(
                name=r["name"],
                state=r.get("conclusion") or r["status"],
                group=r["head_branch"],
                revision=r["head_sha"],
                url=r["html_url"],
            )
            for r in runs["workflow_runs"]
        ]
        if p.item == "repos":
            rows = [
                dict(
                    name=r["full_name"],
                    group=r["language"],
                    state=r["default_branch"],
                    url=r["html_url"],
                )
                for r in fetch("/users/" + scope.split("/")[0] + "/repos", per_page=100)
            ]
    elif k == "gitlab":
        rows = [
            dict(
                name="#" + str(r["id"]),
                group=r["ref"],
                revision=r["sha"],
                state=r["status"],
                url=r["web_url"],
            )
            for r in fetch(
                "/api/v4/projects/" + quote(scope, safe="") + "/pipelines", per_page=30
            )
        ]
    elif k == "argocd":
        for r in fetch("/api/v1/applications").get("items") or []:
            s = r.get("status", {})
            sync = s.get("sync", {})
            desired = sync.get("revision", "")
            applied = (
                s.get("operationState", {}).get("syncResult", {}).get("revision", "")
            )
            name = r["metadata"]["name"]
            rows.append(
                dict(
                    name=name,
                    state=sync.get("status"),
                    group=s.get("health", {}).get("status"),
                    revision=desired,
                    applied=applied,
                    images=[v[:180] for v in (s.get("summary",{}).get("images") or []) if isinstance(v,str)][:30],
                    changes=[
                        v.get("kind", "") + "/" + v.get("name", "")
                        for v in s.get("resources", [])
                        if v.get("status") == "OutOfSync"
                    ][:80],
                )
            )
    elif k == "flux":
        for r in fetch(
            "/apis/kustomize.toolkit.fluxcd.io/v1/namespaces/"
            + scope
            + "/kustomizations"
        )["items"]:
            s = r.get("status", {})
            rows.append(
                dict(
                    name=r["metadata"]["name"],
                    group="Kustomization",
                    revision=s.get("lastAttemptedRevision"),
                    applied=s.get("lastAppliedRevision"),
                    state=next(
                        (
                            x.get("reason")
                            for x in s.get("conditions", [])
                            if x["type"] == "Ready"
                        ),
                        "대기",
                    ),
                )
            )
    elif k == "kubernetes":
        for resource in ["pods", "services", "persistentvolumeclaims"]:
            for r in fetch(
                "/api/v1/" + ("namespaces/" + scope + "/" if scope else "") + resource
            ).get("items", []):
                rows.append(
                    dict(
                        name=r["metadata"]["name"],
                        group=r["metadata"]["namespace"]
                        + " / "
                        + r["spec"].get("nodeName", "")
                        + " "
                        + resource,
                        state=r.get("status", {}).get("phase")
                        or r["spec"].get("clusterIP"),
                    )
                )
    else:
        raise HTTPException(422, "지원하지 않는 조회입니다.")
    return dict(rows=rows[:500])


def dispatch(uid, channel, text):
    if channel == "dock":
        return
    with SessionLocal() as db:
        row = db.get(DockRecord, (uid, "channel-" + channel))
        hub = db.get(DockHub, uid)
        address = (
            (hub.webhook if hub else "")
            if channel == "discord"
            else (row.secret if row else "")
        )
    if address:
        from ..automation.digest import defer
        with SessionLocal.begin() as db:
            if defer(db,uid,"report",text,channel,address):
                return
    try:
        if not address:
            raise ValueError()
        deliver(channel, address, text[:1450])
    except Exception:
        with SessionLocal.begin() as db:
            event(db, uid, "warning", channel + " 전송 실패")


def process(uid, now):
    out = []
    with SessionLocal.begin() as db:
        state = locked(db, uid, "studio-run")
        user = db.get(User, uid)
        r = db.get(DockRecord, (uid, "studio"))
        if not r or not user.active:
            return
        cfg = Options.model_validate(r.data)
        current = state.data
        if cfg.channel:
            alerts = db.scalars(
                select(DockEvent)
                .where(
                    DockEvent.user_id == uid,
                    DockEvent.kind == "alarm",
                    DockEvent.recipient == "",
                    DockEvent.seen.is_(False),
                    DockEvent.at > now - 86400,
                    DockEvent.at <= now - cfg.delay * 60,
                )
                .order_by(DockEvent.at.desc())
                .limit(100)
            ).all()
            previous = set(current.get("forwarded", []))
            unseen = [a for a in alerts if a.id not in previous]
            if unseen:
                out.append(
                    (
                        cfg.channel,
                        "미확인 경보 "
                        + str(len(unseen))
                        + "건\n"
                        + "\n".join(x.message for x in unseen),
                    )
                )
            current = {**current, "forwarded": [a.id for a in alerts]}
        due = []
        dates = {}
        stamps = db.get(DockRecord, (uid, "studio-stamps"))
        for rule in cfg.rules:
            local = datetime.fromtimestamp(now, ZoneInfo(rule.zone))
            date = local.date().isoformat()
            dates[rule.id] = current.get("days", {}).get(rule.id)
            hour, minute = map(int, rule.time.split(":"))
            planned = local.replace(
                hour=hour, minute=minute, second=0, microsecond=0
            ).timestamp()
            if (
                dates[rule.id] == date
                or not (0 <= now - planned < 300)
                or planned < r.at - 60
            ):
                continue
            dates[rule.id] = date
            srv = db.get(ServiceIntegration, rule.server)
            if (
                not stamps
                or not srv
                or srv.revision != stamps.data.get(rule.id)
                or "servers" not in assistant.prefs(db, uid).scopes
            ):
                event(
                    db, uid, "warning", "AI 예약 중지 · 서버 권한과 연결을 확인하세요."
                )
                continue
            ctx = "\n".join(
                name + " " + body
                for _, _, name, body in assistant.candidates(
                    db, user, assistant.Search(question=rule.prompt, scopes=["servers"])
                )
            )[:14000]
            if not ctx:
                event(db, uid, "warning", "예약 요약에 사용할 서버 자료가 없습니다.")
                continue
            issue = bool(
                db.scalar(
                    select(ServiceIntegration.id).where(
                        ServiceIntegration.user_id == uid,
                        ServiceIntegration.error != "",
                    )
                )
            ) or bool(
                db.scalar(
                    select(DockEvent.id).where(
                        DockEvent.user_id == uid,
                        DockEvent.recipient == "",
                        DockEvent.kind == "alarm",
                        DockEvent.seen.is_(False),
                        DockEvent.at >= now - 86400,
                    )
                )
            )
            due.append((rule, ctx, issue, srv.revision))
        state.data = {**current, "days": dates}
        db.expunge(user)
    for channel, text in out:
        dispatch(uid, channel, text)
    for rule, ctx, issue, revision in due:
        try:
            text = assistant.answer(
                assistant.Chat(
                    server=rule.server,
                    model=rule.model,
                    thread=rule.id,
                    question=rule.prompt,
                    context=ctx,
                ),
                user,
                expected_revision=revision,
            )["text"]
            with SessionLocal.begin() as db:
                event(db, uid, "briefing", "AI · " + text)
            if issue or not rule.errorsOnly:
                dispatch(uid, rule.channel, text)
        except Exception:
            with SessionLocal.begin() as db:
                event(
                    db, uid, "warning", "AI 예약 요약 실패 · 모델과 연결을 확인하세요."
                )


def tick():
    now = time.time()
    with SessionLocal.begin() as db:
        for r in db.scalars(
            select(DockRecord).where(DockRecord.key == "clipboard").with_for_update()
        ):
            expired = [v for v in r.data.get("items", []) if v["at"] <= now - 86400]
            if expired:
                r.data = dict(items=[v for v in r.data["items"] if v not in expired])
        users = [
            uid
            for uid, data in db.execute(
                select(DockRecord.user_id, DockRecord.data).where(
                    DockRecord.key == "studio"
                )
            )
            if data.get("channel") or data.get("rules")
        ]
    for uid in users:
        process(uid, now)
