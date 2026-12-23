"""Evaluate saved conditions once per worker tick and deliver only state changes."""

import base64
import hashlib
import json
import re
import secrets
import time
from datetime import datetime
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.dependencies import require_mutation_header, require_user
from app.core.security import cipher
from app.db.models import (
    AppDocument,
    DockHub,
    DockProbe,
    DockRecord,
    ServiceIntegration,
    TodayTask,
    User,
    new_id,
)
from app.db.session import SessionLocal
from app.integrations.transport import Client

from ..worker import event, muted, notify, target

router = APIRouter(prefix="/api/hub")
write = [Depends(require_mutation_header)]


def token_hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


def locked(db, uid, key):
    db.scalar(select(User.id).where(User.id == uid).with_for_update())
    row = db.get(DockRecord, (uid, key))
    if not row:
        row = DockRecord(user_id=uid, key=key, data={}, secret="")
        db.add(row)
    return row


def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def push_key():
    import os

    # Derive only the application key. Subscriptions are private to each account.
    n = int(
        hashlib.sha256(
            ("dock-vapid-v1:" + os.environ["AUTH_ENCRYPTION_KEY"]).encode()
        ).hexdigest(),
        16,
    )
    return ec.derive_private_key(n % ec.SECP256R1().group_order or 1, ec.SECP256R1())


def public():
    return b64(
        push_key()
        .public_key()
        .public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
    )


def client(url):
    return Client({"base_url": url, "allow_private": False}, "")


def deliver(channel, address, text):
    if channel == "discord":
        notify(address, text)
        return
    conf = json.loads(cipher().decrypt(address.encode()))
    if channel == "ntfy":
        client(conf["endpoint"]).exchange(
            "",
            auth=("Bearer " + conf["secret"]) if conf["secret"] else None,
            headers={"Title": "CatppuccinDock"},
            body=text.encode(),
            mode="empty",
        )
    elif channel == "telegram":
        client(
            "https://api.telegram.org/bot" + conf["secret"] + "/sendMessage"
        ).exchange(
            "",
            headers={"Content-Type": "application/json"},
            body=json.dumps({"chat_id": conf["endpoint"], "text": text}).encode(),
            mode="empty",
        )
    elif channel == "browser":
        # Payload-free wake-up. No private message or account identifier leaves the server.
        url = conf["endpoint"]
        claims = {
            "aud": "https://" + urlsplit(url).netloc,
            "exp": int(time.time() + 900),
            "sub": "mailto:admin@example.org",
        }
        jwt = (
            b64(b'{"typ":"JWT","alg":"ES256"}') + "." + b64(json.dumps(claims).encode())
        )
        r, s = utils.decode_dss_signature(
            push_key().sign(jwt.encode(), ec.ECDSA(hashes.SHA256()))
        )
        jwt += "." + b64(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
        client(url).exchange(
            "",
            headers={"TTL": "300"},
            auth="vapid t=" + jwt + ", k=" + public(),
            body=b"",
            mode="empty",
        )


class Channel(BaseModel):
    endpoint: str = Field("", max_length=2048)
    secret: str = Field("", max_length=500)


@router.get("/channels")
def channels(user: User = Depends(require_user)):
    with SessionLocal() as db:
        keys = db.scalars(
            select(DockRecord.key).where(
                DockRecord.user_id == user.id, DockRecord.key.like("channel-%")
            )
        )
        return {"connected": [k[8:] for k in keys], "vapid": public()}


@router.put("/channels/{kind}", dependencies=write)
def set_channel(kind: str, data: Channel, user: User = Depends(require_user)):
    if kind not in {"telegram", "ntfy", "browser", "hook"}:
        raise HTTPException(404)
    addr = data.endpoint
    if "\n" in data.secret or "\r" in data.secret or not data.secret.isascii():
        raise HTTPException(422, "인증 값을 확인하세요.")
    if (
        addr
        and kind == "telegram"
        and not (
            re.fullmatch(r"-?[0-9]{1,22}|@[\w_]{4,60}", addr)
            and re.fullmatch(r"[0-9]{4,18}:[\w-]{20,160}", data.secret, re.ASCII)
        )
    ):
        raise HTTPException(422, "봇 토큰과 채팅 ID를 확인하세요.")
    if addr and kind in ("ntfy", "browser"):
        if not re.fullmatch(
            r"https://[a-zA-Z0-9.-]+(?::\d+)?/[\w./~:=+%-]+", addr, re.ASCII
        ):
            raise HTTPException(422, "HTTPS 주소를 확인하세요.")
        host = urlsplit(addr).hostname
        if kind == "browser" and not (
            host
            in (
                "fcm.googleapis.com",
                "updates.push.services.mozilla.com",
                "web.push.apple.com",
            )
            or host.endswith((".notify.windows.com", ".push.apple.com"))
        ):
            raise HTTPException(422, "지원하지 않는 푸시 서버입니다.")
    with SessionLocal.begin() as db:
        key = "channel-" + kind
        if not addr:
            row = db.get(DockRecord, (user.id, key))
            if row:
                db.delete(row)
            return {"removed": True}
        row = locked(db, user.id, key)
        if kind == "hook":
            token = secrets.token_urlsafe(32)
            row.token_hash = token_hash(token)
            row.at = 0
            return {"token": token}
        row.secret = cipher().encrypt(data.model_dump_json().encode()).decode()
        return {"ok": True}


class Receipt(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    active: bool = True


@router.post("/incoming")
def receive(payload: Receipt, request: Request):
    auth = request.headers.get("authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "Bearer 토큰이 필요합니다.")
    with SessionLocal.begin() as db:
        row = db.scalar(
            select(DockRecord)
            .join(User)
            .where(
                DockRecord.key == "channel-hook",
                DockRecord.token_hash == token_hash(auth[7:]),
                User.active.is_(True),
            )
            .with_for_update()
        )
        if not row:
            raise HTTPException(401, "토큰을 확인하세요.")
        if row.at > time.time() - 3:
            raise HTTPException(429, "3초 후 다시 시도하세요.")
        from ..workspace.plus import ingest
        ingest(db,row.user_id,"웹훅",[payload.message])
        row.data = payload.model_dump()
        row.at = time.time()
        event(
            db,
            row.user_id,
            "alarm" if payload.active else "recovery",
            "외부 이벤트 · " + payload.message,
        )
    return {"ok": True}


def briefing(db, uid, day):
    def rows(key):
        doc = db.get(AppDocument, (uid, key))
        return doc.records if doc else []

    meetings = [
        r["time"] + " " + r["title"] for r in rows("calendar") if r["day"] == day
    ]
    tasks = [
        t.name
        for t in db.scalars(
            select(TodayTask).where(
                TodayTask.user_id == uid,
                TodayTask.done.is_(False),
                TodayTask.due <= day,
            )
        )
    ]
    problems = [
        r.config["name"]
        for r in db.scalars(
            select(ServiceIntegration).where(ServiceIntegration.user_id == uid)
        )
        if r.error and r.config.get("enabled")
    ]
    from app.db.models import DockEvent

    recent = list(
        db.scalars(
            select(DockEvent.message)
            .where(
                DockEvent.user_id == uid,
                DockEvent.at > time.time() - 86400,
                DockEvent.kind.in_(["alarm", "backup", "recovery"]),
            )
            .order_by(DockEvent.at.desc())
            .limit(3)
        )
    )
    return " · ".join(
        [
            day + " 브리핑",
            *(
                label + " " + str(len(values)) + "건 " + ", ".join(values[:3])
                for label, values in [
                    ("일정", sorted(meetings)),
                    ("할 일", tasks),
                    ("연결 오류", problems),
                    ("최근 소식", recent),
                ]
            ),
        ]
    )[:1500]


@router.get("/briefing")
def daily(user: User = Depends(require_user)):
    with SessionLocal() as db:
        hub = db.get(DockHub, user.id)
        zone = (
            hub.settings.get("extra", {}).get("zone", "Asia/Seoul")
            if hub
            else "Asia/Seoul"
        )
        return {
            "message": briefing(
                db, user.id, datetime.now(ZoneInfo(zone)).date().isoformat()
            )
        }


def run_actions(db, user, flow, active, now):
    from app.modules.personal.workspace import validate
    from app.modules.registry import registry

    uid = user.id
    text = flow["name"] + (" · 조건 충족" if active else " · 정상 복귀")
    notice = event(db, uid, "alarm" if active else "recovery", text)
    if not active or "personal" in registry.disabled:
        return text,notice
    if (
        flow["task"]
        and db.scalar(
            select(func.count()).select_from(TodayTask).where(TodayTask.user_id == uid)
        )
        < 200
    ):
        db.add(TodayTask(user_id=uid, name=text, important=True))
    if flow["incident"]:
        doc = db.get(AppDocument, (uid, "incidents"))
        item = dict(
            id=new_id(),
            title=flow["name"],
            severity="주의",
            link="",
            start=int(now * 1000),
            end=0,
            history=[text],
        )
        try:
            rows = validate("incidents", [item, *(doc.records if doc else [])])
            if not doc:
                doc = AppDocument(user_id=uid, app="incidents")
                db.add(doc)
            doc.count, doc.records, doc.revision, doc.updated_at = (
                len(rows),
                rows,
                new_id(),
                now,
            )
        except HTTPException:
            event(db, uid, "warning", "장애 대응 앱의 저장 한도를 확인하세요.")
    db.flush()
    return text,notice


def match_conditions(checks, logic):
    """Pause on missing samples only when they can affect the result."""
    if not checks:
        return None
    decisive = logic == "any"
    if decisive in checks:
        return decisive
    if None in checks:
        return None
    return not decisive


def evaluate(uid):
    out = []
    with SessionLocal.begin() as db:
        user = db.scalar(
            select(User).where(User.id == uid, User.active.is_(True)).with_for_update()
        )
        hub = db.get(DockHub, uid)
        if not user or not hub:
            return
        settings = hub.settings.get("extra", {})
        now = time.time()
        cache = locked(db, uid, "automation")
        local = datetime.fromtimestamp(
            now, ZoneInfo(settings.get("zone", "Asia/Seoul"))
        )
        date = local.date().isoformat()
        previous = cache.data.get("briefing", "")
        if (
            settings.get("briefing")
            and local.strftime("%H:%M") >= settings["briefing"]
            and previous != date
        ):
            event(db, uid, "briefing", briefing(db, uid, date))
            previous = date
        hook = db.get(DockRecord, (uid, "channel-hook"))
        result = {}
        for flow in settings.get("flows", []):
            old = cache.data.get("rules", {}).get(flow["id"], {})
            checks = []
            for key in flow["probes"]:
                row = db.get(DockProbe, key)
                if (
                    not row
                    or row.user_id != uid
                    or row.state.get("invalid")
                    or row.state.get("muted")
                    or (row.state.get("at", 0) < now - row.config["interval"] * 2 - 90)
                ):
                    checks.append(None)
                    continue
                try:
                    valid = target(db, user, row.config)[2] == row.config["signature"]
                except HTTPException:
                    valid = False
                checks.append(row.state.get("active") if valid else None)
            if flow["service"]:
                src = db.get(ServiceIntegration, flow["service"])
                valid = (
                    src
                    and src.user_id == uid
                    and src.checked_at
                    and src.config.get("enabled")
                    and not muted(hub, {src.id}, now)
                )
                checks.append(bool(src.error) if valid else None)
            if flow["webhook"]:
                checks.append(hook.data.get("active") if hook else None)
            ok = match_conditions(checks, flow["logic"])
            if ok is None:
                result[flow["id"]] = {**old, "since": 0, "paused": True}
                continue
            since = (old.get("since") or now) if ok else 0
            active = bool(
                ok and (old.get("active") or now - since >= 60 * flow["minutes"])
            )
            result[flow["id"]] = {"active": active, "since": since}
            if active != old.get("active", False):
                text,notice = run_actions(db, user, flow, active, now)
                for channel in set(flow["channels"]):
                    dest = db.get(DockRecord, (uid, "channel-" + channel))
                    address = (
                        hub.webhook
                        if channel == "discord"
                        else dest.secret
                        if dest
                        else ""
                    )
                    if address:
                        from .digest import defer
                        if not defer(db,uid,"alarm" if active else "recovery",text,channel,address):
                            out.append((channel, address, text,notice,flow["channels"]))
                    else:
                        event(db, uid, "warning", channel + " 연결을 확인하세요.")
        cache.data = {"briefing": previous, "rules": result}
    from .delivery import record
    for channel, address, text,notice,targets in out:
        try:
            deliver(channel, address, text)
            failed=False
        except Exception:
            failed=True
        with SessionLocal.begin() as db:
            if not record(db,uid,channel,text,notice,failed,targets) and failed:
                event(db, uid, "warning", channel + " 전송 실패")


def tick():
    with SessionLocal() as db:
        ids = [
            uid
            for uid, s in db.execute(select(DockHub.user_id, DockHub.settings))
            if s.get("extra", {}).get("flows") or s.get("extra", {}).get("briefing")
        ]
    for uid in ids:
        evaluate(uid)
