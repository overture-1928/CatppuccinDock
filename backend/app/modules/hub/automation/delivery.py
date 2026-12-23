"""Opt-in delivery fallbacks and foreground browser coordination."""

import time
import hashlib
from fastapi import APIRouter, Depends, Request, HTTPException
from sqlalchemy import select, delete
from pydantic import Field
from app.api.account_sessions import live_session
from app.api.dependencies import require_user
from app.core.security import cipher
from app.db.models import DockRecord, DockEvent, DockHub, User, new_id
from app.db.session import SessionLocal
from ..schemas import Strict, Key
from .flows import locked, write

router = APIRouter(prefix="/api/hub/delivery")


def policy(db, uid):
    record = db.get(DockRecord, (uid, "desk"))
    return record.data.get("utility", {}) if record else {}


def dest(db, uid, kind):
    if kind == "discord":
        record = db.get(DockHub, uid)
        return record.webhook if record else ""
    record = db.get(DockRecord, (uid, "channel-" + kind))
    return record.secret if record else ""


def binding(value):
    return hashlib.sha256(value.encode()).hexdigest()


def mark(row, label):
    row.data = {
        **row.data,
        "history": [*row.data.get("history", []), [time.time(), label]][-16:],
    }


def record(db, uid, kind, text, event_id=None, failed=False, exclude=()):
    route = DockRecord(
        user_id=uid,
        key="route:" + new_id(),
        at=time.time(),
        data=dict(kind=kind, event=event_id, title=kind + " 알림"),
    )
    db.add(route)
    mark(route, "발생 · " + kind + (" 전달 실패" if failed else " 전달 요청 수락"))
    if not failed:
        return False
    config = policy(db, uid)
    allowed = config.get("failover", {}).get(kind)
    if not allowed or allowed == kind or allowed in exclude:
        return False
    address = dest(db, uid, allowed)
    if not address:
        mark(route, allowed + " 연결 없음")
        return False
    route.secret = cipher().encrypt(text[:1500].encode()).decode()
    route.data = {
        **route.data,
        "retry": allowed,
        "binding": binding(address),
        "due": time.time() + config.get("retry_delay", 60),
    }
    mark(route, allowed + " 재시도 대기")
    return True


def retry(now):
    from .flows import deliver

    with SessionLocal.begin() as db:
        db.execute(
            delete(DockRecord).where(
                DockRecord.key.startswith("route:"), DockRecord.at < now - 604800
            )
        )
        rows = list(
            db.scalars(
                select(DockRecord)
                .where(
                    DockRecord.key.startswith("route:"),
                    DockRecord.secret != "",
                    DockRecord.data["due"].as_float() <= now,
                )
                .order_by(DockRecord.at)
                .limit(100)
                .with_for_update(skip_locked=True)
            )
        )
        jobs = []
        for r in rows:
            meta = r.data
            if meta["due"] > now:
                continue
            uid = r.user_id
            source = meta.get("event")
            e = db.get(DockEvent, source) if source else None
            permitted = policy(db, uid).get("failover", {}).get(meta["kind"])
            address = dest(db, uid, meta["retry"])
            if (
                not db.get(User, uid).active
                or permitted != meta["retry"]
                or binding(address) != meta["binding"]
                or now - meta["due"] > 3600
            ):
                mark(r, "경로 변경 또는 만료 · 취소")
            elif source and (not e or e.seen):
                mark(r, "원본 확인 또는 삭제 · 중단")
            else:
                jobs.append((uid, r.key, permitted, address, r.secret))
                mark(r, "재시도 시작")
            r.secret = ""
    for uid, key, kind, address, secret in jobs:
        with SessionLocal.begin() as db:
            r = db.get(DockRecord, (uid, key), with_for_update=True)
            if not r:
                continue
            source = r.data.get("event")
            e = db.get(DockEvent, source) if source else None
            if (
                (source and (not e or e.seen))
                or dest(db, uid, kind) != address
                or policy(db, uid).get("failover", {}).get(r.data["kind"]) != kind
                or not db.get(User, uid).active
            ):
                mark(r, "확인 또는 경로 변경 · 중단")
                continue
            try:
                deliver(kind, address, cipher().decrypt(secret.encode()).decode())
                mark(r, kind + " 대체 요청 수락")
            except Exception:
                mark(r, "대체 전송 실패")
                db.add(
                    DockEvent(
                        user_id=uid,
                        kind="warning",
                        message=kind + " 대체 전송 실패",
                        seen=False,
                    )
                )


@router.post("/cancel/{key}", dependencies=write)
def cancel(key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = db.get(DockRecord, (user.id, "route:" + key), with_for_update=True)
        if not r or not r.secret:
            raise HTTPException(409, "재시도 대기 중인 항목이 아닙니다.")
        r.secret = ""
        mark(r, "직접 확인 · 취소")
        return {"ok": True}


def events(db, uid, sid):
    return select(DockEvent).where(
        DockEvent.user_id == uid, DockEvent.recipient.in_(["", sid])
    )


class Pulse(Strict):
    device: Key
    touched: bool = False
    delivered: list[Key] = Field(default_factory=list, max_length=25)


@router.post("/pulse", dependencies=write)
def pulse(request: Request, p: Pulse, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        sid = live_session(db, request, user).public_id
        seconds = policy(db, user.id).get("primary_delay", 0)
        if not seconds:
            return {"items": []}
        now = time.time()
        row = locked(db, user.id, "attention")
        devices = {
            k: v for k, v in row.data.get("devices", {}).items() if v["last"] > now - 50
        }
        device = binding(sid + "." + p.device)[:20]
        if device not in devices and len(devices) >= 24:
            raise HTTPException(429, "활성 기기 한도를 확인하세요.")
        devices[device] = {
            "last": now,
            "touch": now if p.touched else devices.get(device, {}).get("touch", 0),
        }
        first = max(devices, key=lambda k: devices[k]["touch"])
        selected = list(
            db.scalars(
                events(db, user.id, sid)
                .where(
                    DockEvent.kind.not_in(["activity", "transfer"]),
                    DockEvent.seen.is_(False),
                    DockEvent.at > now - 1800,
                )
                .order_by(DockEvent.at.desc())
                .limit(25)
            )
        )
        sent = {
            k: {**v, "shown": dict(v["shown"])}
            for k, v in row.data.get("sent", {}).items()
            if v["at"] > now - 86400
        }
        items = []
        for e in selected:
            log = sent.get(e.id)
            if not log:
                if e.at < now - 60:
                    continue
                log = sent[e.id] = {"at": now, "first": first, "shown": {}}
            if e.id in p.delivered:
                log["shown"][device] = now
            if device in log["shown"] or (
                log["first"] != device and now < log["at"] + seconds
            ):
                continue
            items.append({"id": e.id, "message": e.message, "at": e.at})
        row.data = dict(
            devices=devices,
            sent=dict(list(sorted(sent.items(), key=lambda p: p[1]["at"]))[-300:]),
        )
        return {"items": items, "primary": device == first}


@router.get("")
def history(request: Request, user: User = Depends(require_user)):
    with SessionLocal() as db:
        uid = user.id
        sid = live_session(db, request, user).public_id
        preference = db.get(DockRecord, (uid, "attention"))
        sent = preference.data.get("sent", {}) if preference else {}
        items = {}
        for e in db.scalars(
            events(db, uid, sid).order_by(DockEvent.at.desc()).limit(300)
        ):
            if e.kind == "activity" and not e.message.startswith("점검 중"):
                continue
            if e.kind == "transfer":
                continue
            stages = [[e.at, "점검 시간 제외" if e.kind == "activity" else "독에 도착"]]
            state = sent.get(e.id)
            if state:
                stages.append([state["at"], "우선 기기 선택"])
                for device, at in state["shown"].items():
                    stages.append(
                        [
                            at,
                            "우선 창 표시"
                            if device == state["first"]
                            else "다른 창 표시",
                        ]
                    )
            items[e.id] = dict(
                id=e.id, title=e.message[:160], at=e.at, steps=stages, seen=e.seen
            )
        rows = db.scalars(
            select(DockRecord)
            .where(
                DockRecord.user_id == uid,
                (
                    DockRecord.key.startswith("route:")
                    | DockRecord.key.startswith("pending-note:")
                ),
            )
            .order_by(DockRecord.at.desc())
            .limit(300)
        )
        for r in rows:
            m = r.data
            if r.key.startswith("pending-note:"):
                try:
                    title = cipher().decrypt(r.secret.encode()).decode()[:160]
                except Exception:
                    continue
                at = m.get("created", r.at)
                items[r.key] = dict(
                    id=r.key,
                    title=title,
                    at=at,
                    steps=[[at, "발생"], [r.at, m["channel"] + " 묶음 대기"]],
                )
                continue
            entry = items.get(m.get("event"))
            if not entry:
                entry = items[r.key] = dict(
                    id=r.key, title=m["title"], at=r.at, steps=[]
                )
            entry["steps"].extend(m["history"])
            if r.secret:
                entry.setdefault("pending", []).append(dict(id=r.key[6:], due=m["due"]))
        return sorted(items.values(), key=lambda i: i["at"], reverse=True)
