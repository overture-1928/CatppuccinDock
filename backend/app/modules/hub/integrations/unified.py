"""User-owned reusable parts, versioned packages, reservations and historical analysis."""

from typing import Literal
import json, math, statistics, time
from fastapi import Depends, HTTPException
from pydantic import Field, model_validator
from app.api.dependencies import require_user
from app.db.session import SessionLocal
from app.db.models import DockRecord, ServiceIntegration, User, new_id
from app.modules.custom.free import Frame
from ..personal.atlas import Entry, Text, Ref, register_book, validate_ids
from ..workspace.wave import Revision, router, write
from ..schemas import Key, Name, Strict
from ..automation.flows import locked
from ..automation.automata import Graph, dry
from app.modules.base import Widget, Options


class PartGroup(Strict):
    id: Key
    name: Name
    design: Frame


class PartLibrary(Revision):
    groups: list[PartGroup] = Field(default_factory=list, max_length=80)

    @model_validator(mode="after")
    def unique(self):
        validate_ids(self)
        return self


class Capacity(Entry):
    cpu: float = Field(gt=0, le=1e7)
    ram: float = Field(gt=0, le=1e9)
    disk: float = Field(gt=0, le=1e12)
    host: Ref = ""


class Reservation(Entry):
    pool: Key
    start: str = Field(max_length=32)
    end: str = Field(max_length=32)
    cpu: float = Field(ge=0, le=1e7)
    ram: float = Field(ge=0, le=1e9)
    disk: float = Field(ge=0, le=1e12)


class Resources(Revision):
    pools: list[Capacity] = Field(default_factory=list, max_length=100)
    holds: list[Reservation] = Field(default_factory=list, max_length=600)

    @model_validator(mode="after")
    def capacity(self):
        from datetime import datetime

        validate_ids(self)
        pools = {r.id: r for r in self.pools}
        events = []
        for r in self.holds:
            start, end = datetime.fromisoformat(r.start), datetime.fromisoformat(r.end)
            if (
                start.tzinfo
                or end.tzinfo
                or end <= start
                or r.pool not in pools
                or not (r.cpu or r.ram or r.disk)
            ):
                raise ValueError("예약 기간과 대상을 확인하세요.")
            events.extend([(start, 1, r.id, r), (end, -1, r.id, r)])
        used = {}
        for _, sign, _, r in sorted(events):
            for key in ("cpu", "ram", "disk"):
                idx = (r.pool, key)
                used[idx] = used.get(idx, 0) + sign * getattr(r, key)
                if used[idx] > getattr(pools[r.pool], key) + 1e-6:
                    raise ValueError("예약 가능 용량을 초과합니다.")
        return self


register_book("parts", PartLibrary)
register_book("capacity", Resources)


class Package(Strict):
    name: Name
    note: Text = ""
    source: str = Field(min_length=1, max_length=128000)
    revision: str = Field("", max_length=48)


@router.get("/packages")
def packages(user: User = Depends(require_user)):
    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "wave:packages"))
        return r.data if r else dict(revision="", items=[])


@router.post("/packages", dependencies=write)
def publish(p: Package, user: User = Depends(require_user)):
    import re

    try:
        doc = json.loads(p.source)
        if (
            not isinstance(doc, dict)
            or doc.get("format") != "dock-widgets-1"
            or not isinstance(doc.get("slots"), list)
            or not isinstance(doc.get("widgets"), list)
            or not 1 <= len(doc["widgets"]) <= 48
        ):
            raise ValueError()
        if re.search(
            r'(?i)"(?:password|cookie|secret|token|authorization|api[_-]?key|private[_-]?key|credentials)"\s*:'
            r'|bearer\s+[\w.-]{8,}|https?://[^\s/"]*@|-----BEGIN [A-Z0-9 -]{0,64}PRIVATE KEY',
            json.dumps(doc),
        ):
            raise ValueError()
    except (ValueError, RecursionError):
        raise HTTPException(
            422, "패키지 형식과 비밀 정보 포함 여부를 확인하세요."
        ) from None
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "wave:packages")
        if r.data.get("revision", "") != p.revision:
            raise HTTPException(409, "저장소가 변경됐습니다.")
        items = r.data.get("items", [])
        prior = [v for v in items if v["name"] == p.name]
        if prior and prior[0]["source"] == p.source:
            raise HTTPException(409, "동일한 버전입니다.")
        next_version = 1 + (prior[0]["version"] if prior else 0)
        entry = dict(
            id=new_id(),
            name=p.name,
            note=p.note,
            source=p.source,
            at=int(time.time()),
            version=next_version,
        )
        next_items = [entry, *items]
        if (
            len(next_items) > 100
            or len(json.dumps(next_items, ensure_ascii=False).encode()) > 3000000
        ):
            raise HTTPException(413, "이전 버전을 정리하세요.")
        r.data = dict(revision=new_id(), items=next_items)
        r.at = time.time()
        return r.data


@router.delete("/packages/{key}", dependencies=write)
def prune(key: Key, revision: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "wave:packages")
        if r.data.get("revision") != revision:
            raise HTTPException(409)
        r.data = dict(
            revision=new_id(), items=[v for v in r.data["items"] if v["id"] != key]
        )
        r.at = time.time()
        return r.data


def deviation(values):
    valid = [float(x) for x in values if type(x) in (int, float) and math.isfinite(x)]
    if len(valid) < 9:
        return None
    base = valid[-169:-1]
    median = statistics.median(base)
    scale = max(
        statistics.median(abs(x - median) for x in base) * 1.4826,
        abs(median) * 0.02,
        1e-6,
    )
    return dict(
        center=median,
        current=valid[-1],
        score=round((valid[-1] - median) / scale, 2),
        count=len(base),
    )


def learn(db, row, series, hour, previous):
    from ..worker import event

    settings = db.get(DockRecord, (row.user_id, "wave:linkup"))
    state = {}
    for rule in settings.data.get("signals", []) if settings else []:
        if rule["server"] != row.id:
            continue
        key = rule["field"]
        if key not in series[hour] or previous.get(key) == hour:
            if key in previous:
                state[key] = previous[key]
            continue
        data = [values[key] for _, values in sorted(series.items()) if key in values]
        level = deviation([total / count for total, count in data if count])
        if level and abs(level["score"]) >= rule["threshold"]:
            state[key] = hour
            event(
                db,
                row.user_id,
                "warning",
                f"{row.config['name']} · {key} 이상 징후 · 중앙값 {level['center']:.3g} → {level['current']:.3g}",
            )
    return state


class Replay(Strict):
    graph: Graph
    server: Key
    field: str = Field(min_length=1, max_length=80)
    hours: int = Field(168, ge=1, le=744)
    cooldown: int = Field(0, ge=0, le=604800)


@router.post("/replay", dependencies=write)
def replay(p: Replay, user: User = Depends(require_user)):
    with SessionLocal() as db:
        s = db.get(ServiceIntegration, p.server)
        row = db.get(DockRecord, (user.id, "trend:" + p.server))
        from app.modules.registry import registry

        if (
            not s
            or s.user_id != user.id
            or s.provider in registry.disabled
            or not s.config.get("enabled")
            or not row
            or row.data.get("revision") != s.revision
        ):
            raise HTTPException(404, "수집 이력이 없습니다.")
        values = []
        for key, data in sorted(row.data.get("series", {}).items()):
            if p.field in data and int(key) >= time.time() - p.hours * 3600:
                total, count = data[p.field]
                if count:
                    values.append((int(key), total / count))
    return simulate(p, values)


def simulate(p, values):
    last = None
    results = []
    for at, n in values:
        outcome = dry(p.graph, n, at, {}, details=False)
        actions = outcome["actions"]
        skip = bool(
            actions
            and last is not None
            and at - last < max(p.cooldown, p.graph.cooldown)
        )
        if actions and not skip:
            last = at
        results.append(
            dict(
                at=at,
                value=n,
                skip=skip,
                error=outcome["error"],
                actions=[a["kind"] for a in actions],
            )
        )
    return dict(items=results, anomaly=deviation([n for _, n in values]))


class FieldRef(Strict):
    path: str = Field(pattern=r"^[\w.-]{1,150}$")
    name: Name


class Pipeline(Strict):
    match: Text = ""
    minimum: float|None = Field(None,allow_inf_nan=False)
    order: Literal["원본","오름차순","내림차순"] = "원본"
    group: Literal["전체","첫 경로","상위 경로"] = "전체"
    operation: Literal["그대로","합계","평균","최대","최소","개수"] = "그대로"
    scale: float = Field(1, ge=-1e12,le=1e12,allow_inf_nan=False)
    unit: Text = ""

class FieldWidget(Options):
    pipeline: Pipeline = Field(default_factory=Pipeline)
    server: Key
    fields: list[FieldRef] = Field(min_length=1, max_length=12)


def bind_fields(db, user, config, choices, restoring):
    r = db.get(ServiceIntegration, config["server"])
    if not r or r.user_id != user.id or r.provider != "jsonapi":
        if not restoring:
            raise HTTPException(422, "JSON API 연결을 선택하세요.")
        config["server"] = "missing"


widget = Widget(
    "hub.fields", "API 필드 연결", FieldWidget, bind=bind_fields, size=(5, 4)
)


class Spec(Strict):
    source: str = Field(min_length=1, max_length=64000)
    kind: Literal["compose", "kubernetes"]


@router.post("/spec", dependencies=write)
def spec(p: Spec, user: User = Depends(require_user)):
    from ..infrastructure.gitplan import load_safe
    import re

    doc = load_safe(p.source)
    try:
        if p.kind == "compose":
            values = doc["services"].items()
        else:
            if doc.get("kind") not in (
                "Deployment",
                "Pod",
                "StatefulSet",
                "DaemonSet",
                "Job",
            ):
                raise ValueError()
            base = doc["spec"]
            values = [
                (v["name"], v) for v in base.get("template", doc)["spec"]["containers"]
            ]
        items = []
        for name, row in values:
            if not re.fullmatch("[a-zA-Z0-9_.-]{1,100}", name):
                raise ValueError()
            env = row.get("environment") or {}
            keys = (
                [v.split("=")[0] for v in env]
                if p.kind == "compose"
                else [v["name"] for v in row.get("env", [])]
            )
            refs = row.get("depends_on") or []
            image = row.get("image", "")
            if (
                not isinstance(refs, (list, dict))
                or not all(
                    isinstance(k, str) and re.fullmatch("[a-zA-Z0-9_.-]{1,100}", k)
                    for k in [*refs, *keys]
                )
                or not isinstance(image, str)
                or len(image) > 300
            ):
                raise ValueError()
            items.append(dict(name=name, image=image, keys=keys, depends=list(refs)))
        if not 0 < len(items) <= 200:
            raise ValueError()
        return dict(items=items)
    except (ValueError, AttributeError, TypeError, KeyError):
        raise HTTPException(422, "서비스 또는 워크로드 정의를 확인하세요.") from None
