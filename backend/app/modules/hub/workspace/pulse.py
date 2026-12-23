"""Owner-scoped reporting and a shared queue bound to existing workspace permissions."""

from datetime import datetime
import json
import time
from typing import Literal
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select, delete
from app.api.dependencies import require_user, require_mutation_header
from app.db.models import User, AppDocument, DockRecord, new_id
from app.db.session import SessionLocal
from .pulse_log import size
from ..schemas import Strict, Key
from ..teams import collaboration
from . import desk
from ..automation.flows import locked

router = APIRouter(prefix="/api/hub/pulse")
write = [Depends(require_mutation_header)]


class Song(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{11}$", max_length=11)
    title: str = Field(min_length=1, max_length=240)
    artist: str = Field("", max_length=160)


class Suggest(Strict):
    action: Literal["add", "vote", "unvote", "remove", "clear"]
    song: Song | None = None
    id: Key | None = None


def song_list(data, room, uid):
    grants = set(room.data["grants"]) | {str(room.user_id)}
    items = []
    requests = {}
    for r in data.get("songs", []):
        group = requests.setdefault(r["author"],len(requests)+1)
        voters = set(r["votes"]) & grants
        items.append(
            dict(
                track=r["track"],
                requester=group,
                votes=len(voters),
                mine=str(uid) in voters,
                author=r["author"] == uid,
            )
        )
    return sorted(items, key=lambda i: -i["votes"])


@router.get("/queue/{owner}/{key}")
def queue(owner: int, key: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        room = collaboration.existing(db, owner, key)
        collaboration.space_view(room, user.id)
        return song_list(desk.data(db, owner, "jam:" + key), room, user.id)


@router.post("/queue/{owner}/{key}", dependencies=write)
def change(owner: int, key: Key, p: Suggest, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        room = collaboration.existing(db, owner, key)
        role = collaboration.space_view(room, user.id)["role"]
        if role == "view" or (p.action == "clear" and role != "owner"):
            raise HTTPException(403, "편집 가능한 공유 작업 공간을 선택하세요.")
        row = db.get(DockRecord, (owner, "jam:" + key), with_for_update=True)
        if not row:
            row = DockRecord(user_id=owner, key="jam:" + key, data={})
            db.add(row)
        songs = [dict(s) for s in row.data.get("songs", [])]
        uid = str(user.id)
        if p.action == "add":
            if not p.song or not p.song.id.isascii() or len(songs) >= 100:
                raise HTTPException(422, "YouTube 곡과 100곡 제한을 확인하세요.")
            if any(s["track"]["id"] == p.song.id for s in songs):
                raise HTTPException(409, "이미 목록에 있는 곡입니다.")
            songs.append(dict(track=p.song.model_dump(), author=user.id, votes=[uid]))
        elif p.action == "clear":
            songs = []
        else:
            item = next((s for s in songs if s["track"]["id"] == p.id), None)
            if not item:
                raise HTTPException(404, "목록을 새로고침하세요.")
            if p.action == "remove":
                if role != "owner" and item["author"] != user.id:
                    raise HTTPException(
                        403, "추가한 사람과 소유자만 삭제할 수 있습니다."
                    )
                songs.remove(item)
            else:
                votes = set(item["votes"]) & (set(room.data["grants"]) | {str(owner)})
                if p.action == "vote":
                    votes.add(uid)
                else:
                    votes.discard(uid)
                item["votes"] = sorted(votes)
        row.data = {"songs": songs}
        row.at = time.time()
        return song_list(row.data, room, user.id)


class Watch(Strict):
    track: Song | None = None
    playing: bool = False
    offset: float = Field(0, ge=0, le=864000, allow_inf_nan=False)
    revision: str = Field("",max_length=48)


def shared_player(room):
    now=time.time()
    state=room.data.get("watch") or {}
    if not state or now-state["at"]>12*3600:
        return {"revision":""}
    return {**state,"offset":state["offset"]+(now-state["at"] if state["playing"] else 0)}


@router.get("/watch/{owner}/{key}")
def watch(owner:int,key:Key,user:User=Depends(require_user)):
    with SessionLocal() as db:
        room=collaboration.existing(db,owner,key)
        collaboration.space_view(room,user.id)
        return shared_player(room)


@router.put("/watch/{owner}/{key}",dependencies=write)
def broadcast(owner:int,key:Key,body:Watch,user:User=Depends(require_user)):
    with SessionLocal.begin() as db:
        room=collaboration.existing(db,owner,key)
        role=collaboration.space_view(room,user.id)["role"]
        if role=="view":raise HTTPException(403)
        if shared_player(room)["revision"]!=body.revision:
            raise HTTPException(409,"방의 재생 상태가 바뀌었습니다.")
        room.data={**room.data,"watch":{**body.model_dump(),"revision":new_id(),"at":time.time()} if body.track else None}
        return shared_player(room)


class Listen(Strict):
    title: str = Field(min_length=1, max_length=240)
    artist: str = Field("", max_length=160)
    seconds: int = Field(ge=1, le=65)
    start: bool = False


@router.post("/listens", dependencies=write)
def listen(p: Listen, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        prefs = desk.data(db, user.id)
        if not prefs.get("utility", {}).get("listen"):
            return {"recorded": False}
        now = datetime.now(ZoneInfo(prefs["zone"]))
        key = "listens:" + now.strftime("%Y-%m")
        row = locked(db, user.id, key)
        songs = dict(row.data.get("songs", {}))
        import hashlib

        token = hashlib.sha256(json.dumps([p.artist, p.title]).encode()).hexdigest()[
            :24
        ]
        r = songs.get(token, dict(title=p.title, artist=p.artist, seconds=0, plays=0))
        songs[token] = dict(
            r, seconds=r["seconds"] + p.seconds, plays=r["plays"] + int(p.start)
        )
        if len(songs) > 500:
            del songs[min(songs, key=lambda k: songs[k]["seconds"])]
        hours = list(row.data.get("hours", [0] * 24))
        hours[now.hour] += p.seconds
        row.data = dict(songs=songs, hours=hours)
        row.at = now.timestamp()
        return {"recorded": True}


@router.get("/listens")
def listens(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return {
            r.key[8:]: dict(hours=r.data["hours"], songs=list(r.data["songs"].values()))
            for r in db.scalars(
                select(DockRecord)
                .where(
                    DockRecord.user_id == user.id, DockRecord.key.startswith("listens:")
                )
                .order_by(DockRecord.key.desc())
                .limit(12)
            )
        }


@router.delete("/listens", dependencies=write)
def reset(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.execute(
            delete(DockRecord).where(
                DockRecord.user_id == user.id, DockRecord.key.startswith("listens:")
            )
        )
        return {"ok": True}


def access(db, user):
    result = []
    uid = user.id
    apps = {a["id"]: a["name"] for a in desk.data(db, uid, "forge").get("apps", [])}
    for r in db.scalars(
        select(DockRecord).where(
            DockRecord.user_id == uid,
            (
                DockRecord.key.startswith("room:")
                | DockRecord.key.startswith("grant:")
                | (DockRecord.key == "share")
            ),
        )
    ):
        key = r.key.split(":")[-1]
        if r.key == "share":
            expiry = r.at + r.data["days"] * 86400
            if expiry > time.time():
                result.append(
                    dict(
                        kind="dashboard",
                        key=key,
                        name=r.data["title"],
                        who="링크를 가진 사람",
                        mode="read",
                        until=expiry,
                    )
                )
            continue
        space = r.key.startswith("room:")
        for other, mode in (r.data["grants"] if space else r.data).items():
            member = db.get(User, int(other))
            if member:
                result.append(
                    dict(
                        kind="room" if space else "app",
                        key=key,
                        name=r.data["title"] if space else apps.get(key, "삭제한 앱"),
                        who=member.username,
                        mode="read" if isinstance(mode,dict) else mode,
                        revision=mode["ref"] if isinstance(mode,dict) else r.data.get("revision", ""),
                    )
                )
    return result


@router.get("/access")
def permissions(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return access(db, user)


class Revoke(Strict):
    name: str
    kind: Literal["app", "room", "dashboard"]
    key: Key
    who: str = Field(max_length=160)
    mode: Literal["edit", "read", "view"]
    revision: str = ""
    until: float | None = None


@router.post("/access", dependencies=write)
def revoke(p: Revoke, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        name = {"dashboard": "share", "room": "room:" + p.key, "app": "grant:" + p.key}[
            p.kind
        ]
        row = db.get(DockRecord, (user.id, name), with_for_update=True)
        if not row or p.model_dump() not in [
            Revoke.model_validate(v).model_dump() for v in access(db, user)
        ]:
            raise HTTPException(409, "공유 상태가 변경됐습니다. 다시 확인하세요.")
        if p.kind == "dashboard":
            db.delete(row)
        else:
            uid = str(db.scalar(select(User.id).where(User.username == p.who)))
            body = dict(row.data)
            if p.kind == "room":
                body.update(
                    grants={k: v for k, v in body["grants"].items() if k != uid},
                    members={k: v for k, v in body["members"].items() if k != p.who},
                    revision=new_id(),
                )
            else:
                body.pop(uid, None)
            row.data = body
            row.at = time.time()
        return {"ok": True}


@router.get("/insights")
def insights(user: User = Depends(require_user)):
    with SessionLocal() as db:
        uid = user.id
        now = time.time()
        log = []
        delta = {}
        for r in db.scalars(
            select(DockRecord)
            .where(
                DockRecord.user_id == uid,
                DockRecord.key.startswith("changes:"),
                DockRecord.at >= now - 2592000,
            )
            .order_by(DockRecord.at.desc())
            .limit(1000)
        ):
            for item in r.data["rows"]:
                if len(log) < 500:
                    log.append(dict(**item, at=r.at))
                if item["kind"] == "앱":
                    delta[item["title"]] = (
                        delta.get(item["title"], 0) + item["after"] - item["before"]
                    )
        usage = desk.data(db, uid, "usage")
        apps = []
        for doc in db.scalars(select(AppDocument).where(AppDocument.user_id == uid)):
            freq = [
                (int(k), v.get("app:" + doc.app, 0))
                for k, v in usage.items()
                if int(k) > now // 3600 - 720
            ]
            apps.append(
                dict(
                    app=doc.app,
                    count=doc.count,
                    bytes=size(doc.records),
                    change=delta.get(doc.app, 0),
                    visits=sum(n for _, n in freq),
                    recent=max([hour * 3600 for hour, n in freq if n] or [0]),
                    updated=doc.updated_at,
                )
            )
        return dict(log=log, apps=apps)


@router.delete("/changes", dependencies=write)
def clear_log(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.execute(
            delete(DockRecord).where(
                DockRecord.user_id == user.id, DockRecord.key.startswith("changes:")
            )
        )
        return {"ok": True}
