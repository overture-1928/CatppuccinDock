"""Private, resumable account copies. Transfer state is scoped to the authenticated user."""

import hashlib
import time

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy import select

from app.api.dependencies import require_user, require_mutation_header
from app.core.security import cipher
from app.db.models import DockRecord, User, new_id
from app.db.session import SessionLocal
from ..schemas import Name, Strict, Key
from ..content.forge import file_meta

router = APIRouter(
    prefix="/api/hub/transfers", dependencies=[Depends(require_mutation_header)]
)
CHUNK = 1024**2
QUOTA = 64 * CHUNK


class Manifest(Strict):
    name: Name
    album: Name
    size: int = Field(ge=0, le=24 * CHUNK)
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")


def lock(db, uid):
    db.scalar(select(User.id).where(User.id == uid).with_for_update())


def pieces(db, uid, key):
    # Exact keys avoid interpreting user-controlled identifiers as LIKE wildcards.
    return list(
        db.scalars(
            select(DockRecord).where(
                DockRecord.user_id == uid,
                DockRecord.key.in_(["part:" + key + ":" + str(i) for i in range(24)]),
            )
        )
    )


def clear(db, row):
    for part in pieces(db, row.user_id, row.data["id"]):
        db.delete(part)
    db.delete(row)


def lookup(db, uid, key):
    row = db.get(DockRecord, (uid, "upload:" + key))
    if not row:
        raise HTTPException(
            404, "전송 정보를 찾을 수 없습니다. 원본을 다시 선택하세요."
        )
    return row


@router.post("")
def start(body: Manifest, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock(db, user.id)
        pending = 0
        active = 0
        for row in db.scalars(
            select(DockRecord).where(
                DockRecord.user_id == user.id, DockRecord.key.like("upload:%")
            )
        ):
            if row.at < time.time() - 7 * 86400:
                clear(db, row)
                continue
            if all(row.data.get(k) == v for k, v in body.model_dump().items()):
                return row.data
            active += 1
            pending += row.data["size"]
        existing = file_meta(db, user.id)
        if (
            active >= 12
            or len(existing) + active >= 120
            or pending + body.size + sum(f["size"] for f in existing) > QUOTA
        ):
            raise HTTPException(
                409, "완료 파일과 진행 중인 전송의 수 또는 용량을 확인하세요."
            )
        key = new_id()
        data = dict(**body.model_dump(), id=key, parts=[], chunk=CHUNK)
        db.add(DockRecord(user_id=user.id, key="upload:" + key, data=data))
        return data


def part(uid, key, n, raw):
    with SessionLocal.begin() as db:
        lock(db, uid)
        row = lookup(db, uid, key)
        size = row.data["size"]
        if n < 0 or n * CHUNK >= size or len(raw) != min(CHUNK, size - n * CHUNK):
            raise HTTPException(422, "조각 위치와 크기를 확인하세요.")
        id = "part:" + key + ":" + str(n)
        block = db.get(DockRecord, (uid, id))
        if not block:
            block = DockRecord(user_id=uid, key=id)
            db.add(block)
        block.secret = cipher().encrypt(raw).decode()
        block.data = {"n": n}
        row.data = dict(row.data, parts=sorted(set(row.data["parts"]) | {n}))
        row.at = time.time()
        return {"parts": row.data["parts"]}


@router.put("/{key}/{n}")
async def receive(
    key: Key, n: int, request: Request, user: User = Depends(require_user)
):
    payload = bytearray()
    async for buf in request.stream():
        if len(payload) + len(buf) > CHUNK:
            raise HTTPException(413, "조각이 너무 큽니다.")
        payload.extend(buf)
    return await run_in_threadpool(part, user.id, key, n, bytes(payload))


@router.post("/{key}/finish")
def finish(key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock(db, user.id)
        row = lookup(db, user.id, key)
        cfg = row.data
        blocks = sorted(pieces(db, user.id, key), key=lambda b: b.data["n"])
        if [b.data["n"] for b in blocks] != list(
            range((cfg["size"] + CHUNK - 1) // CHUNK)
        ):
            raise HTTPException(409, "수신하지 못한 조각이 있습니다.")
        existing = file_meta(db, user.id)
        if (
            len(existing) >= 120
            or cfg["size"] + sum(f["size"] for f in existing) > QUOTA
        ):
            raise HTTPException(409, "계정 보관함 한도에 도달했습니다.")
        payload = b"".join(cipher().decrypt(b.secret.encode()) for b in blocks)
        if (
            len(payload) != cfg["size"]
            or hashlib.sha256(payload).hexdigest() != cfg["digest"]
        ):
            raise HTTPException(
                422, "파일 내용이 다릅니다. 전송 기록을 지우고 다시 시도하세요."
            )
        ident = new_id()
        data = dict(
            id=ident,
            name=cfg["name"],
            album=cfg["album"],
            size=cfg["size"],
            digest=cfg["digest"],
            at=time.time(),
        )
        db.add(
            DockRecord(
                user_id=user.id,
                key="file:" + ident,
                data=data,
                secret=cipher().encrypt(payload).decode(),
            )
        )
        clear(db, row)
        return data


@router.get("")
def list_pending(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return [
            dict(r.data, at=r.at)
            for r in db.scalars(
                select(DockRecord).where(
                    DockRecord.user_id == user.id, DockRecord.key.like("upload:%")
                )
            )
        ]


@router.delete("/{key}")
def cancel(key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock(db, user.id)
        clear(db, lookup(db, user.id, key))
        return {"removed": True}
