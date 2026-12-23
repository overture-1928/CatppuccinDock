"""Per-account notification windows. Queue payloads only for authorized channels."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from hashlib import sha256
import time
from sqlalchemy import delete, select
from app.db.models import DockHub, DockRecord, DockEvent, User, new_id
from app.db.session import SessionLocal
from app.core.security import cipher


def deadline(config, zone, kind, now):
    if not config.get("enabled") or (
        config["important"] and kind in {"alarm", "warning", "incident"}
    ):
        return 0
    local = datetime.fromtimestamp(now, ZoneInfo(zone))
    a, b = config["start"], config["end"]
    stamp = local.strftime("%H:%M")
    inside = a <= stamp < b if a < b else (a > b and (stamp >= a or stamp < b))
    if inside:
        end = local.replace(hour=int(b[:2]), minute=int(b[3:]), second=0, microsecond=0)
        return (end + timedelta(days=stamp >= b)).timestamp()
    minutes = config["batch"]
    if not minutes:
        return 0
    return (
        local.replace(second=0, microsecond=0)
        + timedelta(minutes=minutes - (local.hour * 60 + local.minute) % minutes)
    ).timestamp()


def defer(db, uid, kind, text, channel="dock", address=""):
    if kind in ("activity", "transfer") or not uid:
        return False
    prefs = db.get(DockRecord, (uid, "desk"))
    if not prefs:
        return False
    config = prefs.data.get("utility", {}).get("quiet", {})
    if channel != "dock" and not config.get("channels"):
        return False
    now = time.time()
    due = deadline(config, prefs.data.get("zone", "Asia/Seoul"), kind, now)
    if due <= now:
        return False
    db.add(
        DockRecord(
            user_id=uid,
            key="pending-note:" + new_id(),
            at=due,
            data={
                "kind": kind,
                "created": now,
                "channel": channel,
                "dest": sha256(address.encode()).hexdigest(),
            },
            secret=cipher().encrypt(text[:1500].encode()).decode(),
        )
    )
    return True


def flush(now):
    from .flows import deliver

    groups = {}
    created = {}
    with SessionLocal.begin() as db:
        rows = db.scalars(
            select(DockRecord)
            .where(DockRecord.key.startswith("pending-note:"), DockRecord.at <= now)
            .order_by(DockRecord.at)
            .limit(500)
            .with_for_update(skip_locked=True)
        )
        for row in rows:
            db.delete(row)
            u = db.get(User, row.user_id)
            if not u or not u.active or now - row.at > 86400:
                continue
            try:
                text = cipher().decrypt(row.secret.encode()).decode()
            except Exception:
                continue
            key = (row.user_id, row.data["channel"], row.data["dest"])
            created[key] = min(created.get(key, now), row.data.get("created", now))
            groups.setdefault(key, []).append(text)
        outgoing = []
        for (uid, channel, dest), items in groups.items():
            title = f"모아 둔 알림 {len(items)}건"
            body = "\n".join([title, *items])
            if channel == "dock":
                stamp = new_id()
                db.add(
                    DockEvent(
                        id=stamp, user_id=uid, kind="briefing", message=body, seen=False
                    )
                )
                at = created[(uid, channel, dest)]
                db.add(
                    DockRecord(
                        user_id=uid,
                        key="route:" + new_id(),
                        at=now,
                        data=dict(
                            title=title,
                            event=stamp,
                            history=[[at, "발생 · 묶음 대기"], [now, "묶음 도착"]],
                        ),
                    )
                )
                continue
            row = (
                db.get(DockHub, uid)
                if channel == "discord"
                else db.get(DockRecord, (uid, "channel-" + channel))
            )
            if not row:
                continue
            address = row.webhook if channel == "discord" else row.secret
            if address and sha256(address.encode()).hexdigest() == dest:
                for index in range(0, len(body), 1470):
                    outgoing.append((uid, channel, address, body[index : index + 1470]))
        db.execute(
            delete(DockRecord).where(
                DockRecord.key.startswith("changes:"), DockRecord.at < now - 2592000
            )
        )
        db.execute(
            delete(DockRecord).where(
                DockRecord.key.startswith("listens:"), DockRecord.at < now - 366 * 86400
            )
        )
    for uid, channel, address, body in outgoing:
        try:
            deliver(channel, address, body)
            failed = False
        except Exception:
            failed = True
        from .delivery import record

        with SessionLocal.begin() as db:
            if not record(db, uid, channel, body, failed=failed) and failed:
                db.add(
                    DockEvent(
                        user_id=uid,
                        kind="warning",
                        message=channel + " 모아 보내기 실패",
                        seen=False,
                    )
                )


def tick():
    from .delivery import retry

    flush(time.time())
    retry(time.time())
