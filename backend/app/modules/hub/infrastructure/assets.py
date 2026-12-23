"""Per-owner attachments with explicit version pins and reversible quarantine."""

import json
import re
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from sqlalchemy import select, func

from app.api.dependencies import require_user, require_mutation_header
from app.db.models import (
    AppDocument,
    BackgroundImage,
    UploadedIcon,
    DockHub,
    DockRecord,
    TrashItem,
    User,
    new_id,
)
from app.db.session import SessionLocal
from ..automation.flows import locked
from ..content.forge import file_meta
from ..portability.transfers import lock, QUOTA
from ..schemas import Strict, Key, Name

router = APIRouter(prefix="/api/hub/assets")
write = [Depends(require_mutation_header)]
DAY = 86400
WAIT = 7 * DAY


class Family(Strict):
    name: Name
    versions: list[Key] = Field(min_length=1, max_length=120)
    places: dict[
        Annotated[str, Field(pattern="^(wiki|project):[^\\x00-\\x1f]{1,200}$")],
        Key | None,
    ] = Field(default_factory=dict, max_length=150)

    @model_validator(mode="after")
    def valid(self):
        if any(v and v not in self.versions for v in self.places.values()):
            raise ValueError("version")
        return self


class Families(Strict):
    groups: dict[Key, Family] = Field(default_factory=dict, max_length=120)
    revision: str = Field("", max_length=48)


def references(db, uid, items):
    keys = {r["id"] for r in items}
    used = set()
    sizes = {"문서": 0, "기록": 0, "휴지통": 0}
    pattern = (
        re.compile("|".join(map(re.escape, sorted(keys, key=len, reverse=True))))
        if keys
        else None
    )

    def inspect(kind, data):
        text = json.dumps(data, ensure_ascii=False)
        sizes[kind] += len(text.encode())
        if pattern:
            used.update(pattern.findall(text))

    for column, kind in [
        (AppDocument.records, "문서"),
        (DockHub.settings, "기록"),
        (TrashItem.snapshot, "휴지통"),
    ]:
        for data in db.scalars(select(column).where(column.class_.user_id == uid)):
            inspect(kind, data)
    for key, data in db.execute(
        select(DockRecord.key, DockRecord.data)
        .where(DockRecord.user_id == uid)
        .execution_options(yield_per=20)
    ):
        if key.startswith(("part:", "upload:", "file:")) or key == "sizes":
            continue
        inspect("기록", data)
    sizes["이미지"] = sum(
        db.scalar(select(func.sum(c.byte_size)).where(c.user_id == uid)) or 0
        for c in (BackgroundImage, UploadedIcon)
    )
    sizes["계정 파일"] = sum(r["size"] for r in items)
    return used, sizes


def guard_delete(db, uid, key):
    row = db.get(DockRecord, (uid, "attachments"))
    if row and any(key in r["versions"] for r in row.data.get("groups", {}).values()):
        raise HTTPException(409, "첨부 위치와 버전을 먼저 분리하세요.")
    f = db.get(DockRecord, (uid, "file:" + key))
    if f and f.data.get("isolated"):
        if time.time() - f.data["isolated"] < WAIT:
            raise HTTPException(409, "격리 기간이 끝나지 않았습니다.")
        if key in references(db, uid, [f.data])[0]:
            raise HTTPException(409, "이 파일을 다시 참조하고 있습니다.")


@router.get("")
def assets(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "attachments"))
        return row.data if row else Families()


@router.put("", dependencies=write)
def link(body: Families, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock(db, user.id)
        row = locked(db, user.id, "attachments")
        if row.data.get("revision", "") != body.revision:
            raise HTTPException(409, "다른 창에서 첨부 연결이 바뀌었습니다.")
        ids = [id for g in body.groups.values() for id in g.versions]
        files = {f["id"] for f in file_meta(db, user.id) if not f.get("isolated")}
        if len(ids) != len(set(ids)) or set(ids) - files:
            raise HTTPException(422, "버전이 중복되거나 사용할 수 없는 파일입니다.")
        previous = {
            id for g in row.data.get("groups", {}).values() for id in g["versions"]
        }
        for id in previous - set(ids):
            file = db.get(DockRecord, (user.id, "file:" + id))
            if file:
                file.data = dict(file.data, unlinked=time.time())
        row.data = dict(body.model_dump(), revision=new_id())
        return row.data


@router.post("/usage", dependencies=write)
def usage(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock(db, user.id)
        items = file_meta(db, user.id)
        used, sizes = references(db, user.id, items)
        row = locked(db, user.id, "sizes")
        days = row.data.get("days", {})
        day = int(time.time() // DAY)
        days[str(day)] = dict(total=sum(sizes.values()), files=sizes["계정 파일"])
        row.data = dict(days={k: v for k, v in days.items() if int(k) > day - 180})
        return dict(
            sizes=sizes,
            limit=QUOTA,
            days=row.data["days"],
            candidates=[
                dict(f, in_use=f["id"] in used)
                for f in items
                if f["id"] not in used or f.get("isolated")
            ],
            wait=WAIT,
        )


@router.post("/{key}/isolate", dependencies=write)
def isolate(key: Key, restore: bool = False, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock(db, user.id)
        row = db.get(DockRecord, (user.id, "file:" + key))
        if not row:
            raise HTTPException(404, "파일을 확인하세요.")
        if not restore and key in references(db, user.id, [row.data])[0]:
            raise HTTPException(409, "참조되는 파일입니다.")
        row.data = dict(
            row.data,
            isolated=None if restore else row.data.get("isolated") or time.time(),
        )
        return row.data
