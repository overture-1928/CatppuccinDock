"""Personal workshop records and explicitly shared, revision-protected groceries."""

from fastapi import Depends, HTTPException, APIRouter
from pydantic import Field, model_validator
from app.api.dependencies import require_user
from app.db.models import User, new_id
from app.db.session import SessionLocal
from ..teams.collaboration import existing, space_view
from ..schemas import Strict, Name, Key
from ..teams.limits import source
from ..automation.flows import write, locked

router = APIRouter(prefix="/api/hub/life")


class Part(Strict):
    id: Key
    title: str = Field(min_length=1, max_length=180)
    need: float = Field(gt=0, le=1e8)
    alternate: Key | None = None


class Parts(Strict):
    project: Name
    parts: list[Part] = Field(max_length=60)

    @model_validator(mode="after")
    def unique(self):
        if len({p.id for p in self.parts}) != len(self.parts) or any(
            p.id == p.alternate for p in self.parts
        ):
            raise ValueError
        return self


@router.put("/{key}/parts", dependencies=write)
def parts(key: Key, p: Parts, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        if source(db, user.id, key).provider != "homebox":
            raise HTTPException(404)
        row = locked(db, user.id, "lens:" + key)
        row.data = p.model_dump()
        return row.data


class Job(Strict):
    title: str = Field(min_length=1, max_length=180)
    minutes: float = Field(gt=0, le=100000)
    length: float = Field(ge=0, le=100000)
    material: Name


@router.post("/{key}/job", dependencies=write)
def job(key: Key, p: Job, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        if source(db, user.id, key).provider != "octoprint":
            raise HTTPException(404)
        row = locked(db, user.id, "lens:" + key)
        row.data = dict(
            jobs=[dict(id=new_id(), **p.model_dump()), *row.data.get("jobs", [])][:60]
        )
        return row.data


class Shopping(Strict):
    title: Name
    id: Key
    items: list[Name] = Field(max_length=60)
    revision: str = Field("", max_length=48)


def groceries(room, user):
    space_view(room, user.id)
    return room.data.get("groceries", dict(revision="", batches=[]))


@router.get("/shopping/{owner}/{key}")
def shopping(owner: int, key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        return groceries(existing(db, owner, key), user)


@router.put("/shopping/{owner}/{key}", dependencies=write)
def share(owner: int, key: Key, p: Shopping, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        room = existing(db, owner, key)
        state = groceries(room, user)
        if space_view(room, user.id)["role"] == "view":
            raise HTTPException(403)
        if p.revision != state["revision"]:
            raise HTTPException(409, "공용 목록이 변경됐습니다. 다시 확인하세요.")
        batches = [v for v in state["batches"] if v["id"] != p.id]
        if p.items:
            batches.insert(0, dict(id=p.id, title=p.title, items=p.items))
        if len(batches) > 30:
            raise HTTPException(409, "완료한 식단을 지워주세요.")
        result = dict(revision=new_id(), batches=batches)
        room.data = {**room.data, "groceries": result}
        return result


class Screening(Strict):
    title: Name | None = None
    revision: str = Field("", max_length=48)
    minutes: int = Field(120, ge=1, le=1440)
    times: list[int] = Field(default_factory=list, max_length=12)
    seen: list[Key] = Field(default_factory=list, max_length=20)
    vote: Key | None = None
    reset: bool = False


def show(room, uid):
    role = space_view(room, uid)["role"]
    members = {str(room.user_id)} | {
        i for i, r in room.data["grants"].items() if r == "edit"
    }
    state = room.data.get("screening", {})
    valid = {k: v for k, v in state.get("ballots", {}).items() if k in members}
    options = state.get("movies", [])
    times = state.get("times", [])
    all_in = members == set(valid)
    movies = []
    for r in options:
        seen = sum(r["id"] in v["seen"] for v in valid.values())
        votes = sum(v["vote"] == r["id"] for v in valid.values())
        movies.append(dict(**r, seen=seen, votes=votes))
    movies.sort(key=lambda r: (bool(r["seen"]), -r["votes"]))
    return dict(
        role=role,
        movies=movies,
        revision=state.get("revision", ""),
        times=times,
        replies=len(valid),
        members=len(members),
        mine=valid.get(str(uid), {}),
        common=[
            t for t in times if all_in and all(t in v["times"] for v in valid.values())
        ],
    )


@router.get("/screening/{owner}/{key}")
def screening(owner: int, key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        return show(existing(db, owner, key), user.id)


@router.put("/screening/{owner}/{key}", dependencies=write)
def decide(owner: int, key: Key, p: Screening, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        room = existing(db, owner, key)
        current = show(room, user.id)
        if current["role"] == "view":
            raise HTTPException(403)
        if current["revision"] != p.revision:
            raise HTTPException(409, "응답이 바뀌었습니다. 다시 검토하세요.")
        state = room.data.get("screening", dict(movies=[], times=[], ballots={}))
        if p.reset:
            if current["role"] != "owner":
                raise HTTPException(403)
            state = dict(movies=[], times=[], ballots={})
        elif p.title:
            found = any(v["title"] == p.title for v in state["movies"])
            times = sorted(set(p.times + state["times"]))
            if (not found and len(state["movies"]) >= 20) or (
                found and times == state["times"]
            ):
                raise HTTPException(
                    409, "이미 있는 영화와 시간이거나 후보가 너무 많습니다."
                )
            if len(times) > 12 or any(t <= 0 or t > 253402300799 for t in times):
                raise HTTPException(422)
            state = dict(
                movies=state["movies"]
                if found
                else [
                    *state["movies"],
                    dict(id=new_id(), title=p.title, minutes=p.minutes),
                ],
                times=times,
                ballots={},
            )
        else:
            ids = {r["id"] for r in state["movies"]}
            if (
                set(p.times) - set(state["times"])
                or set(p.seen) - ids
                or (p.vote and (p.vote not in ids or p.vote in p.seen))
            ):
                raise HTTPException(422)
            state = {
                **state,
                "ballots": {
                    **state["ballots"],
                    str(user.id): dict(times=p.times, seen=p.seen, vote=p.vote),
                },
            }
        room.data = {**room.data, "screening": dict(state, revision=new_id())}
        return show(room, user.id)
