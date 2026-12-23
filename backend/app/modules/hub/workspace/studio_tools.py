"""User-scoped player queue, change checks and one-shot container jobs."""

from typing import Literal
import time
import hmac
import hashlib
import secrets
import json
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select
from app.api.dependencies import require_mutation_header, require_user, require_admin
from app.db.models import ServiceIntegration, User, DockRecord, new_id
from app.db.session import SessionLocal
from ..schemas import Strict, Key
from ..worker import event
from ..automation.flows import locked
from ..portability.lab import record
from ..infrastructure import remote

router = APIRouter(prefix="/api/hub/studio-tools")
write = [Depends(require_mutation_header)]


class Track(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{11}$")
    title: str = Field(min_length=1, max_length=240)
    artist: str = Field("", max_length=160)


class Queue(Strict):
    revision: str = Field("", max_length=48)
    tracks: list[Track] = Field(max_length=200)
    current: str = Field("", max_length=11)
    seconds: int = Field(0, ge=0, le=604800)
    append: bool = False


@router.get("/queue")
def player(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return record(db, user.id, "music-queue")


@router.put("/queue", dependencies=write)
def update(p: Queue, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "music-queue")
        d = row.data
        if not p.append and d.get("revision", "") != p.revision:
            raise HTTPException(
                409, "다른 기기에서 변경했습니다. 목록을 다시 확인하세요."
            )
        tracks = {t["id"]: t for t in d.get("tracks", []) if p.append}
        for t in p.tracks:
            tracks[t.id] = t.model_dump()
        if len(tracks) > 200:
            raise HTTPException(422, "재생목록은 최대 200곡입니다.")
        active = d.get("current", "") if p.append else p.current
        row.data = dict(
            tracks=list(tracks.values()),
            current=active if active in tracks else next(iter(tracks), ""),
            seconds=d.get("seconds", 0) if p.append else p.seconds,
            revision=new_id(),
            at=time.time(),
        )
        return row.data


class Job(Strict):
    server: Key
    revision: str = Field(min_length=1, max_length=64)
    item: str = Field(pattern=r"^[a-f0-9]{64}$")
    confirm: str = Field(min_length=1, max_length=250)
    action: Literal["start", "stop", "restart"]
    due: float = Field(gt=0, lt=253402300799)


def public(rows):
    return [{k: v for k, v in x.items() if k not in ("revision", "item")} for x in rows]


@router.get("/jobs")
def jobs(user: User = Depends(require_admin)):
    with SessionLocal() as db:
        return public(record(db, user.id, "container-jobs").get("rows", []))


@router.post("/jobs", dependencies=write)
def plan(p: Job, user: User = Depends(require_admin)):
    now = time.time()
    if not now + 5 < p.due <= now + 86400 * 366:
        raise HTTPException(422, "1년 안의 미래 시간을 선택하세요.")
    current = remote.remote(p.server, remote.Action(action="containers"), user)
    if (
        not current.get("controls")
        or current["revision"] != p.revision
        or not any(
            i["name"] == p.confirm and i["id"] == p.item for i in current["rows"]
        )
    ):
        raise HTTPException(409, "연결, 제어 권한과 컨테이너 이름을 확인하세요.")
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "container-jobs")
        rows = row.data.get("rows", [])
        active = [r for r in rows if r["status"] in ("예약", "실행 중")]
        if len(active) >= 30 or any(
            r["server"] == p.server and abs(p.due - r["due"]) < 20 for r in active
        ):
            raise HTTPException(409, "최대 30개까지 서버별 20초 간격으로 예약하세요.")
        rows = [
            dict(**p.model_dump(), id=new_id(), status="예약"),
            *active,
            *[r for r in rows if r not in active][:70],
        ]
        row.data = {"rows": rows}
        event(db, user.id, "activity", f"작업 예약 · {p.confirm} · {p.action}")
        return public(rows)


@router.delete("/jobs/{key}", dependencies=write)
def cancel(key: Key, user: User = Depends(require_admin)):
    with SessionLocal.begin() as db:
        r = db.get(DockRecord, (user.id, "container-jobs"), with_for_update=True)
        if not r or not any(
            v["id"] == key and v["status"] == "예약" for v in r.data["rows"]
        ):
            raise HTTPException(409, "예약 상태를 확인하세요.")
        r.data = {
            "rows": [
                {**v, "status": "취소"} if v["id"] == key else v for v in r.data["rows"]
            ]
        }
        return public(r.data["rows"])


def tick():
    now = time.time()
    with SessionLocal() as db:
        ids = [
            uid
            for uid, d in db.execute(
                select(DockRecord.user_id, DockRecord.data).where(
                    DockRecord.key == "container-jobs"
                )
            )
            if any(
                v["status"] in ("예약", "실행 중") and v["due"] <= now
                for v in d["rows"]
            )
        ]
    for uid in ids[:30]:
        with SessionLocal.begin() as db:
            row = db.get(DockRecord, (uid, "container-jobs"), with_for_update=True)
            if not row:
                continue
            rows = row.data["rows"]
            # Claim before sending. A crash must never replay a command.
            j = next(
                (
                    v
                    for v in rows
                    if (v["status"] == "예약" and v["due"] <= now)
                    or (v["status"] == "실행 중" and v["due"] < now - 600)
                ),
                None,
            )
            if not j:
                continue
            run = j["status"] == "예약" and now - j["due"] < 300
            status = (
                "실행 중"
                if run
                else ("결과 미확인" if j["status"] == "실행 중" else "기한 초과")
            )
            row.data = {
                "rows": [
                    {**v, "status": status} if v["id"] == j["id"] else v for v in rows
                ]
            }
            if not run:
                event(db, uid, "alarm", f"{j['confirm']} · {status}")
                continue
        try:
            with SessionLocal() as db:
                owner = db.get(User, uid)
                if owner and owner.active and owner.role == "admin":
                    db.expunge(owner)
                else:
                    raise HTTPException(403)
            remote.remote(
                j["server"],
                remote.Action(
                    **{k: j[k] for k in ("item", "action", "revision", "confirm")}
                ),
                owner,
            )
            result = "완료"
        except HTTPException as e:
            result = f"실패 · HTTP {e.status_code}"
        except Exception:
            result = "결과 미확인"
        with SessionLocal.begin() as db:
            row = db.get(DockRecord, (uid, "container-jobs"), with_for_update=True)
            if row:
                row.data = {
                    "rows": [
                        {**v, "status": result, "at": time.time()}
                        if v["id"] == j["id"]
                        else v
                        for v in row.data["rows"]
                    ]
                }
                event(
                    db,
                    uid,
                    "activity" if result == "완료" else "alarm",
                    f"{j['confirm']} · {j['action']} · {result}",
                )


def fingerprint(values, salt):
    return hmac.new(
        salt.encode(), json.dumps(sorted(values or [])).encode(), hashlib.sha256
    ).hexdigest()


@router.post("/compare/{key}", dependencies=write)
def compare(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        server = db.get(ServiceIntegration, key)
        if (
            not server
            or server.user_id != user.id
            or server.provider not in ("docker", "portainer")
        ):
            raise HTTPException(404, "컨테이너 연결을 선택하세요.")
        rid = "observed:" + key
        salt = record(db, user.id, rid).get("salt") or secrets.token_hex(32)
        revision = server.revision
    result = remote.execute_request(
        key, remote.Action(action="configuration"), user, signature=salt
    )
    now = time.time()
    with SessionLocal.begin() as db:
        server = db.get(ServiceIntegration, key)
        r = locked(db, user.id, rid)
        if (
            not server
            or server.revision != revision
            or r.data.get("salt", salt) != salt
        ):
            raise HTTPException(409, "연결을 다시 확인하세요.")
        old = r.data.get("samples", {}) if revision == r.data.get("revision") else {}
        samples = dict(old)
        changes = []
        labels = {
            "image": "이미지",
            "digest": "이미지 버전",
            "env": "환경 설정",
            "memory": "메모리",
            "cpu": "CPU",
            "ports": "포트",
            "mounts": "볼륨",
            "network": "네트워크",
            "restart": "재시작 정책",
        }
        for v in result["rows"]:
            if v.get("incomplete"):
                continue
            name = v["name"][:160]
            current = {k: v.get(k) for k in labels}
            if name in old:
                changes.extend(
                    name + " · " + labels[k]
                    for k in labels
                    if current[k] != old[name].get(k)
                )
            samples[name] = current
        history = [
            dict(
                at=now,
                changes=changes,
                checked=sum(not x.get("incomplete") for x in result["rows"]),
                total=result["total"],
            ),
            *r.data.get("history", []),
        ][:24]
        r.data = dict(
            salt=salt,
            revision=revision,
            samples=dict(list(samples.items())[-120:]),
            history=history,
        )
        if changes:
            event(
                db,
                user.id,
                "activity",
                f"{server.config['name']} · 구성 변경 {len(changes)}건",
            )
        return history


@router.get("/compare/{key}")
def history(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        return record(db, user.id, "observed:" + key).get("history", [])


class LinkGroup(Strict):
    key: Key


@router.post("/references", dependencies=write)
def referenced(p: LinkGroup, user: User = Depends(require_user)):
    from ..portability.lab import matches

    with SessionLocal() as db:
        group = record(db, user.id, "plus").get("relations", {}).get(p.key)
        if not group:
            raise HTTPException(404, "저장한 묶음이 없습니다.")
    return matches("", user, set(group["references"]))
