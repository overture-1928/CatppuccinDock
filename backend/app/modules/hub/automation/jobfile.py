"""Approved, durable container work. A claimed step is never automatically retried."""

import time
from copy import deepcopy
from typing import Literal
from fastapi import HTTPException, Depends
from sqlalchemy import select
from pydantic import Field
from app.api.dependencies import require_user
from app.db.session import SessionLocal
from app.db.models import DockRecord, DockProbe, User, new_id
from ..workspace.wave import router, write
from ..schemas import Strict, Key, Name
from .flows import locked
from ..infrastructure.remote import execute_request, Action
from ..worker import event

QUEUE = "unified-work"
OPEN = ("pending", "armed", "ready", "running", "stopping", "verifying")


class Plan(Strict):
    server: Key
    revision: Key
    action: Literal["start", "restart", "stop"]
    items: list[str] = Field(min_length=1, max_length=20)
    name: Name
    probe: Key | None = None
    cooldown: int = Field(1800, ge=300, le=86400)
    verify: bool = False
    reason: str = Field("", max_length=500)


class Decision(Strict):
    action: Literal["approve", "cancel"]
    confirm: str = Field("", max_length=80)


def admin(user):
    if not user or not user.active or user.role != "admin":
        raise HTTPException(403, "관리자 권한이 필요합니다.")


def store(record, items):
    pending = [v for v in items if v["state"] in OPEN]
    if len(pending) > 40:
        raise HTTPException(409, "기존 계획을 정리하세요.")
    record.data = {"items": pending + [v for v in items if v["state"] not in OPEN][:60]}
    record.at = time.time()


@router.get("/jobs")
def list_work(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, QUEUE))
        return row.data if row else {"items": []}


def sensor(db, uid, key):
    row = db.get(DockProbe, key)
    if not row or row.user_id != uid:
        raise HTTPException(404, "경보를 찾을 수 없습니다.")
    return row


@router.post("/jobs", dependencies=write)
def submit(p: Plan, user: User = Depends(require_user)):
    admin(user)
    result = execute_request(p.server, Action(action="containers"), user)
    if not result.get("controls") or result.get("revision") != p.revision:
        raise HTTPException(409, "제어 설정을 확인하고 목록을 새로고침하세요.")
    targets = {r["id"]: r for r in result["rows"]}
    if len(set(p.items)) != len(p.items) or any(i not in targets for i in p.items):
        raise HTTPException(422, "대상을 확인하세요.")
    if p.probe and p.action == "stop":
        raise HTTPException(422, "자동 복구에서는 중지할 수 없습니다.")
    steps = [
        {
            k: targets[i][k]
            for k in ("id", "name", "service", "project", "state", "image")
        }
        for i in p.items
    ]
    job = dict(
        **p.model_dump(exclude={"items"}),
        id=new_id(),
        at=time.time(),
        steps=steps,
        done=0,
        state="pending",
        history=[],
    )
    with SessionLocal.begin() as db:
        row = locked(db, user.id, QUEUE)
        if p.probe:
            job["condition"] = sensor(db, user.id, p.probe).config
        store(row, [job, *row.data.get("items", [])])
        event(db, user.id, "activity", p.name + " · 변경 계획 등록")
        return job


def log(j, state, text):
    j.update(
        state=state, history=[{"at": time.time(), "text": text}, *j["history"]][:40]
    )


@router.post("/jobs/{key}", dependencies=write)
def decide(key: Key, p: Decision, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, QUEUE)
        items = deepcopy(row.data.get("items", []))
        j = next((v for v in items if v["id"] == key), None)
        if not j or j["state"] not in OPEN:
            raise HTTPException(409, "진행 중인 계획을 확인하세요.")
        if p.action == "approve":
            admin(user)
            if j["state"] != "pending" or p.confirm != j["name"]:
                raise HTTPException(409, "변경 계획 이름을 입력하세요.")
            if j["probe"]:
                probe = sensor(db, user.id, j["probe"])
                if j["condition"] != probe.config:
                    raise HTTPException(409, "경보 조건이 변경됐습니다.")
                j["seen"] = bool(probe.state.get("active"))
            log(j, "armed" if j["probe"] else "ready", "관리자 승인")
        else:
            log(
                j,
                "stopping" if j["state"] in ("running", "stopping") else "cancelled",
                "취소 요청",
            )
        store(row, items)
        event(db, user.id, "activity", j["name"] + " · " + j["history"][0]["text"])
        return j


def claim(uid):
    with SessionLocal.begin() as db:
        row = locked(db, uid, QUEUE)
        user = db.get(User, uid)
        now = time.time()
        items = deepcopy(row.data.get("items", []))
        if not user or not user.active:
            return
        for j in items:
            if j["state"] in ("running", "stopping"):
                if now - j["claimed"] < 180:
                    return
                log(j, "failed", "실행 결과 미확인 · 서버 확인 필요")
            if j["state"] == "verifying":
                if now - j["verified_start"] < 5:
                    continue
                j.update(claimed=now, state="running")
                store(row, items)
                db.expunge(user)
                return j, user
            if j["state"] not in ("armed", "ready"):
                continue
            if user.role != "admin":
                log(j, "failed", "권한 변경")
                continue
            if j["probe"]:
                probe = db.get(DockProbe, j["probe"])
                if not probe or probe.user_id != uid or probe.config != j["condition"]:
                    log(j, "failed", "경보 변경")
                    continue
                s = probe.state
                if s.get("invalid") or s.get("muted") or now - s.get("at", 0) > 600:
                    continue
                if not s.get("active"):
                    j.update(seen=False, done=0, state="armed")
                    continue
                if j["state"] == "armed":
                    if j.get("seen"):
                        continue
                    j["seen"] = True
                    if now - j.get("last", 0) < j["cooldown"]:
                        log(j, "armed", "재실행 제한 시간 내 경보 건너뜀")
                        continue
                    j.update(done=0, last=now)
            j.update(claimed=now, state="running")
            store(row, items)
            db.expunge(user)
            return j, user
        if any(v["state"] in OPEN for v in items) or items:
            store(row, items)


def sample(j, step, user):
    row = execute_request(
        j["server"],
        Action(action="check_step", item=step["id"], revision=j["revision"]),
        user,
    )
    return {k: row.get(k) for k in ("state", "status", "memory", "cpu")}


def recovered(j, after, db, uid):
    if j["action"] == "stop":
        return after.get("state") in ("dead", "exited")
    if after.get("state") != "running" or any(
        x in (after.get("status") or "").lower() for x in ("unhealthy", "starting")
    ):
        return False
    if j["probe"] and j["done"] == len(j["steps"]) - 1:
        probe = db.get(DockProbe, j["probe"])
        return bool(
            probe
            and probe.user_id == uid
            and probe.config == j["condition"]
            and probe.state.get("at", 0) > j["verified_start"]
            and not any(probe.state.get(k) for k in ("active", "invalid", "muted"))
        )
    return True


def process(uid):
    pair = claim(uid)
    if not pair:
        return
    j, user = pair
    step = j["steps"][j["done"]]
    measure = {}
    checking = bool(j.get("verified_start"))
    try:
        if checking:
            measure = sample(j, step, user)
        else:
            if j.get("verify"):
                measure = sample(j, step, user)
            execute_request(
                j["server"],
                Action(
                    action=j["action"],
                    item=step["id"],
                    confirm=step["name"],
                    revision=j["revision"],
                ),
                user,
            )
        success = True
    except Exception:
        success = False
    with SessionLocal.begin() as db:
        row = locked(db, uid, QUEUE)
        items = deepcopy(row.data.get("items", []))
        job = next((v for v in items if v["id"] == j["id"]), None)
        if not job or job["state"] not in ("running", "stopping"):
            return
        if job["state"] != "stopping" and job.get("verify"):
            target = job["steps"][job["done"]]
            if checking:
                target["after"] = measure
                success = success and recovered(j, measure, db, uid)
                if not success and time.time() - j["verified_start"] < 180:
                    job["state"] = "verifying"
                    store(row, items)
                    return
                job.pop("verified_start", None)
                if not success:
                    event(
                        db,
                        uid,
                        "warning",
                        job["name"] + " · 복구 검증 실패, 후속 단계 중단",
                    )
            elif success:
                target["before"] = measure
                target.pop("after", None)
                job["verified_start"] = time.time()
                log(job, "verifying", step["name"] + " · 실행 후 상태 확인 중")
                store(row, items)
                return
        job["done"] += int(success)
        state = (
            "failed"
            if not success
            else "cancelled"
            if job["state"] == "stopping"
            else "ready"
            if job["done"] < len(job["steps"])
            else "armed"
            if job["probe"]
            else "complete"
        )
        log(
            job,
            state,
            step["name"] + (" · 완료" if success else " · 실행 실패 또는 결과 미확인"),
        )
        store(row, items)
        event(db, uid, "activity", j["name"] + " · " + job["history"][0]["text"])


def tick():
    with SessionLocal() as db:
        ids = [
            uid
            for uid, d in db.execute(
                select(DockRecord.user_id, DockRecord.data).where(
                    DockRecord.key == QUEUE
                )
            )
            if any(
                j["state"] in ("armed", "running", "stopping", "ready", "verifying")
                for j in d.get("items", [])
            )
        ]
    for uid in ids:
        process(uid)
