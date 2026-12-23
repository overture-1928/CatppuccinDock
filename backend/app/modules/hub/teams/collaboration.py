"""Explicitly shared snapshots, private playback handoff and aggregated usage counters."""

import time
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func, or_
from pydantic import Field, HttpUrl, model_validator
from app.api.dependencies import require_mutation_header, require_user
from app.db.models import User, DockRecord, new_id
from app.db.session import SessionLocal
from ..schemas import Strict, Name, Key
from ..automation.flows import locked

router = APIRouter(prefix="/api/hub")
write = [Depends(require_mutation_header)]


class Annotation(Strict):
    at: int = Field(gt=0, le=253402300799)
    end: int | None = Field(None, gt=0, le=253402300799)
    category: Literal["배포", "재시작", "설정", "장애", "기타"] = "기타"

    @model_validator(mode="after")
    def ordered(self):
        if self.end and self.end < self.at:
            raise ValueError("기간을 확인하세요.")
        return self


class ActionLog(Strict):
    kind: Literal["가설", "관측", "조치", "후속 작업", "인계", "결론"]
    at: int = Field(gt=0, le=253402300799)
    body: str = Field(min_length=1, max_length=600)
    assignee: str = Field("", max_length=80)
    due: str = Field("", max_length=10)
    done: bool = False

    @model_validator(mode="after")
    def check_task(self):
        if self.kind == "후속 작업":
            from datetime import date

            date.fromisoformat(self.due)
            if not self.assignee:
                raise ValueError("담당자를 입력하세요.")
        return self


class Case(Strict):
    id: Key
    at: int = Field(gt=0, le=253402300799)
    service: Name
    problem: Name
    lead: Name
    next_at: int | None = Field(None, gt=0, le=253402300799)
    closed: bool = False
    log: list[ActionLog] = Field(default_factory=list, max_length=80)


class Entry(Strict):
    id: Key | None = None
    kind: Literal[
        "북마크", "위젯", "일정", "프로젝트", "메모", "보드", "차트 주석", "장애 대응"
    ]
    incident: Case | None = None
    annotation: Annotation | None = None
    title: Name
    detail: str = Field("", max_length=2000)
    url: HttpUrl | None = None

    @model_validator(mode="after")
    def clean(self):
        if (self.kind == "장애 대응") != bool(self.incident):
            raise ValueError("장애 정보를 확인하세요.")
        if (self.kind == "차트 주석") != bool(self.annotation):
            raise ValueError("주석의 시점이 필요합니다.")
        if self.url and (
            self.kind != "북마크" or self.url.username or self.url.password
        ):
            raise ValueError("invalid url")
        return self


class Space(Strict):
    title: Name
    entries: list[Entry] = Field(default_factory=list, max_length=80)
    members: dict[Name, Literal["view", "edit"]] | None = Field(None, max_length=25)
    revision: str = Field("", max_length=64)


def space_view(row, uid):
    role = "owner" if uid == row.user_id else row.data["grants"].get(str(uid))
    if not role:
        raise HTTPException(404, "공유 공간을 찾지 못했습니다.")
    return dict(
        key=row.key[5:],
        owner=row.user_id,
        title=row.data["title"],
        role=role,
        revision=row.data["revision"],
        entries=[{**entry,"id":entry.get("id") or f"legacy-{i}"} for i, entry in enumerate(row.data["entries"])],
        members=row.data["members"] if role == "owner" else {},
    )


@router.get("/rooms")
def rooms(user: User = Depends(require_user)):
    with SessionLocal() as db:
        rows = db.scalars(
            select(DockRecord)
            .join(User)
            .where(
                User.active.is_(True),
                DockRecord.key.like("room:%"),
                or_(
                    DockRecord.user_id == user.id,
                    DockRecord.data["grants"][str(user.id)]
                    .as_string()
                    .in_(("view", "edit")),
                ),
            )
            .order_by(DockRecord.at.desc())
        )
        return [space_view(row, user.id) for row in rows]


def set_space(db, row, body, user):
    owner = user.id == row.user_id
    if row.data:
        if space_view(row, user.id)["role"] == "view" or (
            not owner and body.members is not None
        ):
            raise HTTPException(403, "공유 권한을 확인하세요.")
        if body.revision != row.data["revision"]:
            raise HTTPException(409, "다른 사용자가 수정했습니다. 다시 불러오세요.")
    grants = row.data.get("grants", {})
    members = row.data.get("members", {})
    if owner and body.members is not None:
        members = body.members
        users = db.scalars(
            select(User).where(
                User.active.is_(True), User.username.in_(members), User.id != user.id
            )
        )
        grants = {str(u.id): members[u.username] for u in users}
        if len(grants) != len(members):
            raise HTTPException(422, "본인을 제외한 활성 사용자 이름을 확인하세요.")
    for item in body.entries:
        item.id = item.id or new_id()
    if len({item.id for item in body.entries})!=len(body.entries):
        raise HTTPException(422,"공유 항목 키가 중복됩니다.")
    row.data = dict(
        **{k:v for k,v in row.data.items() if k in ("home","watch","deliberation","shifts","point","club","groceries","screening","bulletin","music_list")},
        title=body.title,
        revision=new_id(),
        entries=[
            e.model_dump(
                mode="json",
                exclude={
                    k for k in ("annotation", "incident") if getattr(e, k) is None
                },
            )
            for e in body.entries
        ],
        members=members,
        grants=grants,
    )
    row.at = time.time()
    return space_view(row, user.id)


@router.post("/rooms", dependencies=write)
def create(body: Space, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "room:" + new_id())
        db.flush()
        if (
            db.scalar(
                select(func.count())
                .select_from(DockRecord)
                .where(DockRecord.user_id == user.id, DockRecord.key.like("room:%"))
            )
            >= 21
        ):
            raise HTTPException(409, "공유 공간은 최대 20개입니다.")
        return set_space(db, row, body, user)


def existing(db, owner, key):
    row = db.scalar(
        select(DockRecord)
        .join(User)
        .where(
            User.active.is_(True),
            DockRecord.user_id == owner,
            DockRecord.key == "room:" + key,
        )
        .with_for_update(of=DockRecord)
    )
    if not row:
        raise HTTPException(404, "공유 공간을 찾지 못했습니다.")
    return row


@router.put("/rooms/{owner}/{key}", dependencies=write)
def update(owner: int, key: str, body: Space, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        return set_space(db, existing(db, owner, key), body, user)


@router.delete("/rooms/{key}", dependencies=write)
def remove(key: str, revision: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = existing(db, user.id, key)
        if row.data["revision"] != revision:
            raise HTTPException(409, "변경된 내용을 다시 확인하세요.")
        queue = db.get(DockRecord, (user.id, "jam:" + key))
        if queue:
            db.delete(queue)
        db.delete(row)
        return {"ok": True}


class Play(Strict):
    id: str = Field(pattern="^[A-Za-z0-9_-]{11}$")
    title: str = Field(max_length=300)
    artist: str = Field("", max_length=200)
    offset: int = Field(ge=0, le=604800)
    device: Key


class Count(Strict):
    kind: Literal["app", "bookmark", "service"]
    target: Key


@router.get("/personal/{section}")
def read(section: Literal["music", "usage"], user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, section))
        return row.data if row else {}


@router.delete("/personal/{section}", dependencies=write)
def clear(section: Literal["music", "usage"], user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = db.get(DockRecord, (user.id, section), with_for_update=True)
        if row:
            db.delete(row)
        return {"ok": True}


@router.put("/personal/music", dependencies=write)
def music(body: Play, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "music")
        row.data = dict(**body.model_dump(), at=time.time())
        return {"ok": True}


@router.post("/personal/usage", dependencies=write)
def usage(body: Count, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "usage")
        hour = int(time.time() // 3600)
        data = {k: v for k, v in row.data.items() if int(k) > hour - 24 * 30}
        counts = data[str(hour)] = dict(data.get(str(hour), {}))
        key = body.kind + ":" + body.target
        if len(counts) < 160 or key in counts:
            counts[key] = counts.get(key, 0) + 1
        row.data = data
        return {"ok": True}

class Notice(Strict):
    id: Key
    revision: str = Field("", max_length=48)
    title: Name
    kind: Literal["공지", "점검", "오프라인 자료"]
    state: Literal["안내", "진행", "완료"]
    text: str = Field(min_length=1, max_length=10000)
    remove: bool = False


class Notices(Strict):
    edits: list[Notice] = Field(max_length=100)


def bulletin_data(room, user):
    v = space_view(room, user.id)
    return dict(title=v["title"], role=v["role"], items=room.data.get("bulletin", []))


@router.get("/bulletin/{owner}/{key}")
def bulletin(owner: int,key: Key,user: User=Depends(require_user)):
    with SessionLocal() as db:
        return bulletin_data(existing(db,owner,key),user)


@router.put("/bulletin/{owner}/{key}",dependencies=write)
def post_notices(owner:int,key:Key,body:Notices,user:User=Depends(require_user)):
    with SessionLocal.begin() as db:
        room=existing(db,owner,key)
        if space_view(room,user.id)["role"]=="view":
            raise HTTPException(403,"보기 전용 공간입니다.")
        items={v["id"]:v for v in room.data.get("bulletin",[])}
        if len(set(n.id for n in body.edits))!=len(body.edits):
            raise HTTPException(422,"중복 항목입니다.")
        conflicts=[]
        for n in body.edits:
            old=items.get(n.id)
            values=n.model_dump(exclude={"revision","remove"})
            if not old and n.remove:
                continue
            if not n.remove and old and all(old[k]==v for k,v in values.items()):
                continue
            if (old["revision"] if old else "")!=n.revision:
                conflicts.append(n.id)
                continue
            if n.remove:
                del items[n.id]
            else:
                items[n.id]=dict(**values,revision=new_id(),at=time.time(),author=user.username)
        if len(items)>100 or sum(len(r["text"]) for r in items.values())>150000:
            raise HTTPException(422,"게시판의 글 100건 또는 본문 15만 자 한도를 초과했습니다.")
        room.data=dict(room.data,bulletin=sorted(items.values(),key=lambda r:-r["at"]))
        return dict(**bulletin_data(room,user),conflicts=conflicts)


class PublicTrack(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{11}$")
    title: str = Field(min_length=1, max_length=240)
    artist: str = Field("", max_length=160)


class RoomMusic(Strict):
    name: Name
    revision: str = Field("", max_length=64)
    tracks: list[PublicTrack] = Field(max_length=200)


@router.get("/room-music/{owner}/{key}")
def room_music(owner: int, key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        room = existing(db, owner, key)
        access = space_view(room, user.id)
        return dict(role=access["role"], playlist=room.data.get("music_list"))


@router.put("/room-music/{owner}/{key}", dependencies=write)
def save_room_music(owner: int, key: Key, body: RoomMusic, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        room = existing(db, owner, key)
        access = space_view(room, user.id)
        if access["role"] == "view":
            raise HTTPException(403, "보기 전용 공간입니다.")
        old = room.data.get("music_list") or {}
        if body.revision != old.get("revision", ""):
            raise HTTPException(409, "다른 사용자가 변경했습니다. 새 목록을 확인하세요.")
        if len({s.id for s in body.tracks}) != len(body.tracks):
            raise HTTPException(422, "이미 있는 곡입니다.")
        updated = {**body.model_dump(), "revision": new_id()}
        room.data = {**room.data, "music_list": updated}
        room.at = time.time()
        return dict(role=access["role"], playlist=updated)
