"""Effective access to explicit copies and editor-only ownership transfers."""

import json
import time
from typing import Literal
from fastapi import Request
from app.api.account_sessions import live_session
from app.db.models import LoginSession, Setting
from ..schemas import Plugin, Settings
from copy import deepcopy
from hashlib import sha256
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from pydantic import Field, ValidationError
from app.api.dependencies import require_admin, require_user
from app.db.models import User, DockRecord, DockHub, AppDocument, new_id
from app.db.session import SessionLocal
from ..workspace import desk
from ..content import forge
from ..workspace import workbench
from . import collaboration
from ..automation.flows import write, locked
from ..schemas import Strict, Key
from ..worker import event

router = APIRouter(prefix="/api/hub/steward")


def resources(db, uid):
    apps = {a["id"]: a for a in desk.data(db, uid, "forge").get("apps", [])}
    rows = {
        r.key: r
        for r in db.scalars(
            select(DockRecord).where(
                DockRecord.user_id == uid,
                (
                    DockRecord.key.startswith("grant:")
                    | DockRecord.key.startswith("room:")
                ),
            )
        )
    }
    for key, app in apps.items():
        acl = rows.get("grant:" + key)
        yield "app", key, app["name"], (acl.data if acl else {}), app
    for key, r in rows.items():
        if key.startswith("room:"):
            yield "room", key[5:], r.data["title"], r.data["grants"], r


def members(db, acl):
    result = []
    for uid, scope in acl.items():
        u = db.get(User, int(uid))
        if u and u.active:
            result.append(
                dict(
                    uid=u.id,
                    name=u.username,
                    mode="selected" if isinstance(scope, dict) else scope,
                )
            )
    return result


@router.get("/visibility")
def visibility(user: User = Depends(require_user)):
    with SessionLocal() as db:
        data = []
        for kind, key, title, acl, res in resources(db, user.id):
            viewers = members(db, acl)
            data.append(
                dict(
                    kind=kind,
                    id=key,
                    name=title,
                    viewers=viewers,
                    entries=[v["title"] for v in res.data["entries"]]
                    if kind == "room"
                    else [],
                )
            )
        pages = db.get(AppDocument, (user.id, "wiki"))
        data.extend(
            dict(kind="private", id=p["id"], name=p["title"], viewers=[], entries=[])
            for p in (pages.records if pages else [])
        )
        return data


@router.get("/visibility/{kind}/{key}/{who}")
def audience(kind: Key, key: Key, who: int, user: User = Depends(require_user)):
    with SessionLocal() as db:
        for k, i, title, acl, res in resources(db, user.id):
            if k != kind or i != key:
                continue
            entry = next((v for v in members(db, acl) if v["uid"] == who), None)
            if not entry:
                break
            if k == "room":
                return dict(
                    entries=collaboration.space_view(res, who)["entries"], viewer=entry
                )
            return dict(app=workbench.projection(res, acl[str(who)]), viewer=entry)
        raise HTTPException(404, "더 이상 접근할 수 없습니다.")


def signature(acl, body):
    return sha256(json.dumps([acl, body], sort_keys=True).encode()).hexdigest()


def report(db, uid):
    shared = []
    for kind, key, name, acl, resource in resources(db, uid):
        if not acl:
            continue
        shared.append(
            dict(
                kind=kind,
                id=key,
                name=name,
                editors=[v for v in members(db, acl) if v["mode"] == "edit"],
                rev=signature(
                    acl, resource.data["revision"] if kind == "room" else resource
                ),
            )
        )
    hub = db.get(DockHub, uid)
    graphs = desk.data(db, uid, "graphs")
    public = []
    for r in db.scalars(
        select(DockRecord).where(
            DockRecord.user_id == uid, DockRecord.token_hash.isnot(None)
        )
    ):
        if r.key.startswith("request:"):
            name = "외부 제출 링크"
            until = r.data["expires"]
        elif r.key in ("share", "status-public"):
            name = "대시보드" if r.key == "share" else "상태 페이지"
            until = r.at + r.data["days"] * 86400
        else:
            name = "수신 훅"
            until = None
        if until is None or until > time.time():
            public.append(dict(kind=name, until=until))
    return dict(
        shared=shared,
        public=public,
        flows=len(graphs.get("graphs", []))
        + len((hub.settings if hub else {}).get("extra", {}).get("flows", [])),
        pending=sum(not v.get("done") for v in graphs.get("runs", [])),
    )


@router.get("/departure/{uid}")
def plan(uid: int, admin: User = Depends(require_admin)):
    with SessionLocal() as db:
        if not db.get(User, uid):
            raise HTTPException(404, "계정을 확인하세요.")
        return report(db, uid)


class Assign(Strict):
    id: Key
    kind: Key
    rev: str = Field(min_length=64, max_length=64)
    target: int = Field(gt=0)


def relocate_room(db, uid, target, key):
    room = collaboration.existing(db, uid, key)
    if room.data["grants"].get(str(target.id)) != "edit":
        raise HTTPException(409, "편집 권한이 바뀌었습니다.")
    if db.get(DockRecord, (target.id, "room:" + key)):
        raise HTTPException(409, "대상에 같은 공간이 있습니다.")
    data = deepcopy(room.data)
    data["grants"].pop(str(target.id))
    data["members"].pop(target.username, None)
    data["revision"] = new_id()
    data.pop("point", None)
    room.user_id = target.id
    room.data = data
    playlist = db.get(DockRecord, (uid, "jam:" + key))
    if playlist:
        playlist.user_id = target.id


def relocate_app(db, uid, target, key):
    a = locked(db, uid, "forge")
    b = locked(db, target.id, "forge")
    acl = db.get(DockRecord, (uid, "grant:" + key), with_for_update=True)
    if not acl or acl.data.get(str(target.id)) != "edit":
        raise HTTPException(409, "편집 권한이 바뀌었습니다.")
    if any(
        db.get(DockRecord, (uid, prefix + key)) for prefix in ("request:", "stages:")
    ):
        form = db.get(DockRecord, (uid, "request:" + key))
        stages = db.get(DockRecord, (uid, "stages:" + key))
        if (
            form
            and (form.token_hash or form.data.get("queue"))
            or stages
            and stages.data.get("items")
        ):
            raise HTTPException(409, "열린 제출과 처리 요청을 먼저 정리하세요.")
    item = next(v for v in a.data["apps"] if v["id"] == key)
    if any(v["id"] == key for v in b.data.get("apps", [])) or any(
        f["type"] in ("link", "rollup") for f in item["fields"]
    ):
        raise HTTPException(409, "앱 키 충돌이나 다른 앱과의 연결을 먼저 정리하세요.")
    try:
        for r, apps in [
            (a, [v for v in a.data["apps"] if v["id"] != key]),
            (b, [*b.data.get("apps", []), item]),
        ]:
            r.data = forge.Desk.model_validate(
                dict(r.data, apps=apps, revision=new_id())
            ).model_dump(mode="json")
            r.at = time.time()
    except ValidationError as exc:
        raise HTTPException(409, "받는 계정의 앱 한도를 확인하세요.") from exc
    acl.user_id = target.id
    acl.data = {k: v for k, v in acl.data.items() if k != str(target.id)}


@router.post("/departure/{uid}", dependencies=write)
def assign(uid: int, p: Assign, admin: User = Depends(require_admin)):
    with SessionLocal.begin() as db:
        accounts = {
            v.id: v
            for v in db.scalars(
                select(User)
                .where(User.id.in_([uid, p.target]))
                .order_by(User.id)
                .with_for_update()
            )
        }
        if len(accounts) != 2 or not accounts[p.target].active:
            raise HTTPException(422, "활성 계정인 기존 편집자를 선택하세요.")
        item = next(
            (
                v
                for v in report(db, uid)["shared"]
                if v["kind"] == p.kind and v["id"] == p.id and v["rev"] == p.rev
            ),
            None,
        )
        if not item or p.target not in {v["uid"] for v in item["editors"]}:
            raise HTTPException(
                409, "공유 내용과 후임자의 편집 권한을 다시 확인하세요."
            )
        if p.kind == "room":
            relocate_room(db, uid, accounts[p.target], p.id)
        else:
            relocate_app(db, uid, accounts[p.target], p.id)
        for owner in accounts:
            event(
                db,
                owner,
                "activity",
                f"{admin.username} · {item['name']} 인계 · {accounts[uid].username} → {accounts[p.target].username}",
            )
        db.flush()
        return report(db, uid)


class Window(Strict):
    start: float = Field(ge=0, lt=253402300800)
    end: float = Field(ge=0, lt=253402300800)


@router.post("/diagnostic", dependencies=write)
def diagnostic(p: Window, user: User = Depends(require_user)):
    from collections import Counter
    import platform
    from importlib.metadata import version
    from app.db.models import DockEvent, ServiceIntegration
    from app.modules.registry import registry
    from app.services import background_jobs

    if not 0 < p.end - p.start <= 86400 * 92:
        raise HTTPException(422, "92일 이내의 기간을 선택하세요.")
    with SessionLocal() as db:
        alerts = Counter(
            kind if kind in {"alarm", "warning", "recovery", "activity"} else "other"
            for kind in db.scalars(
                select(DockEvent.kind).where(
                    DockEvent.user_id == user.id,
                    DockEvent.at.between(p.start, p.end),
                    DockEvent.recipient == "",
                )
            )
        )
        errors = Counter()
        results = []
        for s in db.scalars(
            select(ServiceIntegration).where(ServiceIntegration.user_id == user.id)
        ):
            checks = desk.data(db, user.id, "timing:" + s.id)
            samples = [v for v in checks.get("list", []) if p.start <= v[0] <= p.end]
            if samples:
                results.append(
                    dict(
                        tests=len(samples),
                        failed=sum(v[2] for v in samples),
                        averageMs=round(sum(v[1] for v in samples) / len(samples)),
                    )
                )
            if s.error and s.checked_at and p.start <= s.checked_at <= p.end:
                error = s.error.lower()
                kind = next(
                    (
                        category
                        for category, terms in [
                            ("인증", ["401", "403", "인증", "권한"]),
                            ("시간 초과", ["timeout", "시간"]),
                            ("한도", ["429", "한도"]),
                            ("형식", ["형식", "json"]),
                            ("연결", ["연결", "connection"]),
                        ]
                        if any(v in error for v in terms)
                    ),
                    "기타",
                )
                errors[kind] += 1
        jobs = []
        if user.role == "admin":
            for worker in background_jobs.status():
                for r in worker["samples"]:
                    if p.start <= r["start"] <= p.end:
                        jobs.append(r)
        return dict(
            window=p.model_dump(),
            versions=dict(
                python=platform.python_version(),
                fastapi=version("fastapi"),
                sqlalchemy=version("SQLAlchemy"),
                modules=Counter(m.version for m in registry.active()),
            ),
            checks=results,
            events=alerts,
            failures=errors,
            workers=dict(samples=len(jobs), failed=sum(r["error"] for r in jobs)),
        )


def measure(db, uid):
    from app.db.models import DockEvent, ServiceIntegration
    from sqlalchemy import or_

    now = time.time()

    def size(v):
        return len(json.dumps(v, ensure_ascii=False, separators=(",", ":")).encode())

    start = time.perf_counter()
    rows = list(
        db.execute(
            select(DockEvent.at, DockEvent.message, DockEvent.url).where(
                DockEvent.user_id == uid
            )
        )
    )
    events = [(t, len(msg.encode()) + len(url.encode()) + 48) for t, msg, url in rows]

    def tally(items, start):
        days = max(1, min(7, (now - min((t for t, n in items), default=now)) / 86400))
        daily = sum(n for t, n in items if t >= now - 604800) / days
        return dict(
            bytes=sum(n for _, n in items),
            count=len(items),
            daily=round(daily),
            readMs=round(1000 * (time.perf_counter() - start), 3),
        )

    data = {"알림": tally(events, start)}
    start = time.perf_counter()
    samples = []
    latency = []
    for key, content in db.execute(
        select(DockRecord.key, DockRecord.data).where(
            DockRecord.user_id == uid,
            or_(
                DockRecord.key.startswith("trend:"),
                DockRecord.key.startswith("timing:"),
            ),
        )
    ):
        if key.startswith("trend:"):
            samples.extend(
                (float(t), size(v) + 12) for t, v in content.get("series", {}).items()
            )
        else:
            latency.extend((v[0], size(v)) for v in content.get("list", []))
    data["지표와 응답 시간"] = tally([*samples, *latency], start)
    start = time.perf_counter()
    cache = [
        (r.checked_at or 0, size(r.result))
        for r in db.scalars(
            select(ServiceIntegration).where(ServiceIntegration.user_id == uid)
        )
    ]
    data["서비스 응답"] = dict(tally(cache, start), daily=sum(n for _, n in cache) * 24)
    return data


@router.get("/capacity")
def capacity(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return dict(
            current=measure(db, user.id),
            history=desk.data(db, user.id, "capacity").get("items", []),
        )


class Estimate(Strict):
    days: int = Field(ge=1, le=365)
    raw: bool


@router.post("/capacity", dependencies=write)
def remember(p: Estimate, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "capacity")
        items = r.data.get("items", [])
        r.data = dict(
            items=[
                dict(at=time.time(), current=measure(db, user.id), **p.model_dump()),
                *items[:29],
            ]
        )
        return dict(ok=True)


class Metric(Strict):
    count: int = Field(ge=1, le=200)
    median: float = Field(ge=0, le=86400000)
    p95: float = Field(ge=0, le=86400000)


class Bench(Strict):
    device: Key
    name: str = Field(min_length=1, max_length=48)
    build: Key
    home: Metric | None = None
    search: Metric | None = None
    tab: Metric | None = None
    widget: Metric | None = None


@router.get("/bench")
def comparisons(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return desk.data(db, user.id, "bench").get("items", [])


@router.post("/bench", dependencies=write)
def log_bench(body: Bench, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "bench")
        r.data = dict(
            items=[
                dict(at=time.time(), id=new_id(), **body.model_dump()),
                *r.data.get("items", [])[:39],
            ]
        )
        return dict(ok=True)


@router.delete("/bench", dependencies=write)
def clear_bench(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "bench")
        r.data = dict(items=[])
        return dict(ok=True)


class PluginTrial(Strict):
    candidate: Plugin
    rename: dict[Key, Key] = Field(default_factory=dict, max_length=32)


@router.post("/plugin-trial", dependencies=write)
def plugin_trial(body: PluginTrial, user: User = Depends(require_user)):
    # Transient account in memory, no shared settings or credentials, no outbound requests.
    candidate = body.candidate
    with SessionLocal() as db:
        u = db.get(DockHub, user.id)
        existing = (u.settings if u else {}).get("plugins", [])
    before = next(
        (Plugin.model_validate(v) for v in existing if v["name"] == candidate.name),
        None,
    )
    if not before and len(existing) >= 30:
        raise HTTPException(409, "플러그인 설치 한도입니다.")
    demo = Settings(plugins=[before] if before else [])
    samples = {"number": 42, "text": "예제", "flag": True}
    old = before.shape if before else {}
    old_values = {k: samples[v] for k, v in old.items()}
    if any(k not in old or v not in candidate.shape for k, v in body.rename.items()):
        raise HTTPException(422, "원래 열과 이관할 열을 확인하세요.")
    migrated = {}
    issues = []
    for k, value in old_values.items():
        dest = body.rename.get(k, k)
        if dest in migrated or candidate.shape.get(dest) != old[k]:
            issues.append(k + " → " + dest + " · 중복, 삭제 또는 형식 변경")
        else:
            migrated[dest] = value
    for k, v in candidate.shape.items():
        migrated.setdefault(k, samples[v])

    def install(rows):
        return Settings.model_validate(
            {**demo.model_dump(mode="json"), "plugins": rows}
        )

    installed = install([candidate])
    restored = install([])

    def summary(p):
        return (
            dict(
                version=p.version,
                source=str(p.url),
                path=p.path,
                shape=p.shape,
                permission="open-link" if p.type == "app" else "read-json",
            )
            if p
            else None
        )

    return dict(
        before=summary(before),
        after=summary(candidate),
        registered=installed.plugins == [candidate],
        removed=not restored.plugins,
        migrated=migrated,
        issues=issues,
        upgrade=bool(before),
    )


TRIAL_KEY = "dock-experiments"
Flag = Literal["rediscover", "check"]


def audience_keys(db):
    people = {u.id: u.username for u in db.scalars(select(User).where(User.active))}
    items = [dict(id=f"user-{i}", name=n + " · 모든 기기") for i, n in people.items()]
    for s in db.scalars(
        select(LoginSession).where(LoginSession.expires_at > time.time())
    ):
        if s.user_id in people:
            items.append(
                dict(id=s.public_id, name=people[s.user_id] + " · " + s.public_id[:8])
            )
    return items


def enabled(policy, uid, sid):
    return policy.get("all", False) or any(
        k in policy.get("targets", []) for k in [f"user-{uid}", sid]
    )


def allowed_trials(db, user, sid):
    config = db.get(Setting, TRIAL_KEY)
    return dict(
        admin=user.role == "admin",
        device=sid[:8],
        features=[
            k
            for k, p in (config.value if config else {}).items()
            if enabled(p, user.id, sid)
        ],
    )


class Rollout(Strict):
    key: Flag
    revision: str = Field("", max_length=36)
    targets: list[Key] = Field(default_factory=list, max_length=128)
    all: bool = False
    undo: bool = False


class Signal(Strict):
    key: Flag
    result: Literal["success", "error", "feedback"]
    message: str = Field("", max_length=300)


@router.get("/trials")
def trials(user: User = Depends(require_admin)):
    with SessionLocal() as db:
        cfg = db.get(Setting, TRIAL_KEY)
        return dict(options=audience_keys(db), policies=cfg.value if cfg else {})


@router.post("/trials", dependencies=write)
def rollout(body: Rollout, user: User = Depends(require_admin)):
    with SessionLocal.begin() as db:
        db.scalar(select(Setting).where(Setting.key == "portal").with_for_update())
        cfg = db.get(Setting, TRIAL_KEY, with_for_update=True)
        if not cfg:
            cfg = Setting(key=TRIAL_KEY, value={})
            db.add(cfg)
        current = cfg.value.get(body.key, {})
        if body.revision != current.get("revision", ""):
            raise HTTPException(409, "공개 범위가 변경됐습니다. 다시 확인하세요.")
        previous = {
            k: current.get(k, v) for k, v in dict(targets=[], all=False).items()
        }
        policy = (
            current.get("previous", {})
            if body.undo
            else body.model_dump(include={"targets", "all"})
        )
        valid = {r["id"] for r in audience_keys(db)}
        if not body.undo and set(policy["targets"]) - valid:
            raise HTTPException(409, "활성 계정과 현재 로그인한 기기만 선택하세요.")
        policy = {
            **policy,
            "targets": [k for k in policy.get("targets", []) if k in valid],
        }
        cfg.value = {
            **cfg.value,
            body.key: {**current, **policy, "revision": new_id(), "previous": previous},
        }
        return dict(ok=True)


@router.post("/signal", dependencies=write)
def signal(body: Signal, request: Request, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        sid = live_session(db, request, user).public_id
        cfg = db.get(Setting, TRIAL_KEY, with_for_update=True)
        policy = (cfg.value if cfg else {}).get(body.key, {})
        if not enabled(policy, user.id, sid):
            raise HTTPException(403, "시험 공개 대상이 아닙니다.")
        if body.result == "feedback":
            if not body.message:
                raise HTTPException(422, "의견을 입력하세요.")
            data = {
                "feedback": [
                    dict(message=body.message, at=time.time()),
                    *policy.get("feedback", [])[:39],
                ]
            }
        else:
            data = {body.result: policy.get(body.result, 0) + 1}
        cfg.value = {**cfg.value, body.key: {**policy, **data}}
        return dict(ok=True)
