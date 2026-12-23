"""Read-only live availability. Public responses are built from a strict allow list."""

from collections import Counter
import secrets
import time
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select
from app.api.dependencies import require_user
from app.db.models import DockRecord, User
from app.db.session import SessionLocal
from app.modules.monitoring.router import bookmark_monitors
from ..automation.flows import token_hash, write, locked
from ..schemas import Strict, Key, Name

router = APIRouter(prefix="/api/hub/status-page")
KEY = "status-public"


class Status(Strict):
    aliases: dict[Key, Name] = Field(min_length=1, max_length=50)
    notice: str = Field("", max_length=800)
    days: int = Field(7, ge=1, le=90)
    rotate: bool = False


def eligible(db, user):
    from app.modules.registry import registry

    return {} if "monitoring" in registry.disabled else bookmark_monitors(db, user)


@router.get("")
def settings(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, KEY))
        return (
            dict(**row.data, expires=row.at + row.data["days"] * 86400) if row else {}
        )


@router.put("", dependencies=write)
def publish(body: Status, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        monitors = eligible(db, user)
        if body.aliases.keys() - monitors.keys() or len(
            set(body.aliases.values())
        ) != len(body.aliases):
            raise HTTPException(
                422, "모니터링 중인 북마크와 서로 다른 공개 별칭을 지정하세요."
            )
        record = locked(db, user.id, KEY)
        token = None
        if (
            body.rotate
            or not record.token_hash
            or record.at + record.data["days"] * 86400 < time.time()
        ):
            token = secrets.token_urlsafe(32)
            record.token_hash = token_hash(token)
        record.data = body.model_dump(exclude={"rotate"})
        record.at = time.time()
        return dict(token=token)


@router.delete("", dependencies=write)
def revoke(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = db.get(DockRecord, (user.id, KEY))
        if row:
            db.delete(row)
        return {"ok": True}


def resolve(db, share):
    now = time.time()
    row = db.scalar(
        select(DockRecord)
        .join(User)
        .where(
            DockRecord.key == KEY,
            User.active.is_(True),
            DockRecord.token_hash == token_hash(share),
        )
    )
    if not row or row.at + row.data["days"] * 86400 < now:
        raise HTTPException(404, "공유가 만료되었거나 해제되었습니다.")
    monitors = eligible(db, db.get(User, row.user_id))
    items = []
    for key, alias in row.data["aliases"].items():
        m = monitors.get(key)
        states = (
            Counter(
                s["state"] for s in (m.history or []) if now - 604800 <= s["at"] <= now
            )
            if m
            else {}
        )
        up = states.get("up", 0) + states.get("auth", 0)
        total = up + states.get("down", 0)
        items.append(
            dict(name=alias, uptime=round(100 * up / total, 2) if total else None)
        )
    return dict(live=True, items=items, notice=row.data["notice"])
