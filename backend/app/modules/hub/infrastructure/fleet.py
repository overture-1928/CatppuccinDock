"""Owner-only, non-controlling operations. Capacity history contains no credentials."""

import time
import hashlib
from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from app.api.dependencies import require_user
from app.db.models import DockRecord, ServiceIntegration, User, new_id
from app.db.session import SessionLocal
from ..automation.flows import locked, write
from ..schemas import Strict, Key, Name
from .public_status import eligible

router = APIRouter(prefix="/api/hub/fleet")
DAY = 86400
LIMIT = 1000


def differences(old, current, at):
    fields = (
        "node",
        "maxcpu",
        "maxmem",
        "maxdisk",
        "name",
        "kind",
        "parent",
        "system",
        "address",
        "specs",
        "version",
        "inventory",
    )
    for key in sorted(old.keys() | current.keys()):
        a, b = old.get(key, {}), current.get(key, {})
        changes = {k: [a.get(k), b.get(k)] for k in fields if a.get(k) != b.get(k)}
        if changes:
            yield dict(
                at=at,
                key=key,
                name=(b or a)["name"],
                action="등록" if not a else "제거" if not b else "변경",
                changes=changes,
            )


def asset_log(db, uid, previous, current):
    if previous == current:
        return
    r = locked(db, uid, "asset-events")
    r.data = dict(
        entries=[
            *differences(previous, current, time.time()),
            *r.data.get("entries", []),
        ][:800]
    )


def identity(row):
    scope = [
        row.config.get("base_url"),
        row.config.get("token_id"),
        sorted(row.config.get("nodes", [])),
    ]
    return hashlib.sha256(str(scope).encode()).hexdigest()


def observe(db, row, result, at):
    resources = (*result["nodes"], *result["guests"])
    r = db.get(DockRecord, (row.user_id, "fleet:" + row.id), with_for_update=True)
    if not r:
        r = DockRecord(user_id=row.user_id, key="fleet:" + row.id, data={})
        db.add(r)
    scope = identity(row)
    old = r.data if r.data.get("scope") == scope else {}
    items = {
        v["id"]: {k: v.get(k) for k in ("name", "node", "maxcpu", "maxmem", "maxdisk")}
        for v in resources[:LIMIT]
    }
    events = [*differences(old.get("items", {}), items, at), *old.get("entries", [])][
        :800
    ]
    bucket = str(int(at // DAY))
    stats = {}
    for guest in result["guests"][:LIMIT]:
        id = guest["id"]
        prev = old.get("stats", {}).get(id, {})
        days = {k: v for k, v in prev.items() if int(k) > int(bucket) - 7}
        if guest["status"] == "running" and not guest.get("template"):
            cpu = guest["cpu"] * guest["maxcpu"]
            mem = guest["mem"]
            n, x, y, mx, my = days.get(bucket, [0, 0, 0, 0, 0])
            days[bucket] = [n + 1, x + cpu, y + mem, max(mx, cpu), max(my, mem)]
        stats[id] = days
    r.data = dict(
        at=at,
        scope=scope,
        items=items,
        entries=events,
        stats=stats,
        truncated=len(resources) > LIMIT,
    )


@router.get("/history")
def history(server: str = "", user: User = Depends(require_user)):
    with SessionLocal() as db:
        if server:
            from app.modules.registry import registry

            row = db.get(ServiceIntegration, server)
            if (
                not row
                or row.user_id != user.id
                or row.provider != "proxmox"
                or not row.config.get("enabled")
                or "proxmox" in registry.disabled
            ):
                raise HTTPException(404, "연결을 확인하세요.")
            r = db.get(DockRecord, (user.id, "fleet:" + server))
            if not r or r.data.get("scope") != identity(row):
                return {}
            return {k: v for k, v in r.data.items() if k not in ("scope", "items")}
        r = db.get(DockRecord, (user.id, "asset-events"))
        return r.data if r else {}


class Path(Strict):
    name: Name
    steps: list[Key] = Field(min_length=1, max_length=8)


class Copy(Strict):
    name: Name
    parent: str = Field("", pattern="^[a-zA-Z0-9_-]{0,48}$")
    disk: Name
    at: int = Field(ge=0, le=253402300799)
    hours: int = Field(ge=1, le=8760)


class Route(Strict):
    name: Name
    type: Literal["전원", "호스트", "네트워크", "볼륨"]
    services: list[Key] = Field(min_length=1, max_length=150)
    evidence: str = Field("", max_length=180)


class Load(Strict):
    title: Name
    watts: float = Field(gt=0, le=10000000, allow_inf_nan=False)
    minutes: float = Field(gt=0, le=100000, allow_inf_nan=False)
    remaining: float = Field(gt=0, le=10000000, allow_inf_nan=False)
    keep: list[Key] = Field(max_length=150)
    devices: list[Key] = Field(default_factory=list,max_length=150)
    at: int = Field(ge=0, le=253402300799)


NodeKey = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]


class Replacement(Strict):
    node: NodeKey
    name: Name
    ports: int = Field(ge=0, le=65535)
    spare: int = Field(ge=0, le=65535)
    capacity: int = Field(ge=0, le=1000000000)
    demand: int = Field(ge=0, le=1000000000)
    price: int = Field(ge=0, le=10**12)
    extras: int = Field(ge=0, le=10**12)
    bypass: list[NodeKey] = Field(default_factory=list, max_length=1000)


class Plans(Strict):
    swaps: dict[Key, Replacement] = Field(default_factory=dict, max_length=50)
    revision: str = Field("", max_length=48)
    copies: dict[Key, Copy] = Field(default_factory=dict, max_length=150)
    routes: dict[Key, Route] = Field(default_factory=dict, max_length=150)
    paths: dict[Key, Path] = Field(default_factory=dict, max_length=40)
    loads: dict[Key, Load] = Field(default_factory=dict, max_length=30)
    usage: dict[Key, list[Key]] = Field(default_factory=dict, max_length=300)

    @model_validator(mode="after")
    def verify(self):
        for key in self.copies:
            visited = set()
            while key:
                if key in visited or key not in self.copies:
                    raise ValueError("cycle")
                visited.add(key)
                key = self.copies[key].parent
        if sum(map(len, self.usage.values())) > 2000:
            raise ValueError("usage")
        return self


@router.get("")
def get(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "fleet"))
        return row.data if row else dict(plans=Plans(), runs=[])


@router.put("", dependencies=write)
def put(body: Plans, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "fleet")
        old = row.data.get("plans", {})
        if body.revision != old.get("revision", ""):
            raise HTTPException(409, "다른 기기에서 계획을 수정했습니다.")
        if body.paths:
            monitors = eligible(db, user)
            for key, p in body.paths.items():
                if (
                    set(p.steps) - monitors.keys()
                    and old.get("paths", {}).get(key) != p.model_dump()
                ):
                    raise HTTPException(422, "승인된 상태 확인 대상만 선택하세요.")
        row.data = dict(
            plans=dict(body.model_dump(), revision=new_id()),
            runs=row.data.get("runs", []),
        )
        return row.data


@router.post("/run/{key}", dependencies=write)
def check(key: Key, user: User = Depends(require_user)):
    from app.services.monitoring import check_url

    with SessionLocal.begin() as db:
        r = locked(db, user.id, "fleet")
        path = r.data.get("plans", {}).get("paths", {}).get(key)
        if not path:
            raise HTTPException(404, "동선을 찾을 수 없습니다.")
        probes = eligible(db, user)
        if set(path["steps"]) - probes.keys():
            raise HTTPException(409, "점검 대상이 변경되었습니다.")
        lease = locked(db, user.id, "journey-lease")
        at = time.time()
        if lease.data.get("until", 0) > at:
            raise HTTPException(429, "점검이 진행 중이거나 최근 실행했습니다.")
        lease.data = dict(until=at + 120)
        targets = [
            (id, probes[id].check_url, probes[id].allow_private, probes[id].revision)
            for id in path["steps"]
        ]
    samples = []
    for id, url, private, revision in targets:
        with SessionLocal() as db:
            current = eligible(db, user).get(id)
            if not current or current.revision != revision:
                raise HTTPException(409, "점검 대상이 변경되었습니다.")
        start = time.monotonic()
        result = check_url(url, private)
        samples.append(
            dict(
                id=id,
                status=result["http_status"],
                ms=round((time.monotonic() - start) * 1000),
                ok=result["state"] == "up",
            )
        )
        if not samples[-1]["ok"]:
            break
    run = dict(key=key, name=path["name"], at=at, steps=samples, total=len(targets))
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "fleet")
        r.data = {**r.data, "runs": [run, *r.data.get("runs", [])][:100]}
        locked(db, user.id, "journey-lease").data = dict(
            until=max(at + 30, time.time())
        )
        return run
