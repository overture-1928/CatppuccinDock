"""Owner-only planning metadata and invitation-only meeting polls."""

import json
from typing import Literal
from datetime import date
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, or_
from pydantic import Field, model_validator
from app.api.dependencies import require_user, require_mutation_header
from app.db.models import DockRecord, User, new_id
from app.db.session import SessionLocal
from app.modules.personal.records import Key, Hour
from ..automation.flows import locked
from ..schemas import Strict, Name

router = APIRouter(prefix="/api/hub/plan")
write = [Depends(require_mutation_header)]


class Estimate(Strict):
    kind: Name
    planned: int = Field(ge=1, le=50000)
    spent: int = Field(0, ge=0, le=50000)


class Work(Strict):
    assignee: str = Field("", max_length=80)
    after: list[Key] = Field(default_factory=list, max_length=30)
    minutes: int = Field(60, ge=0, le=50000)
    since: date
    blocked: str = Field("", max_length=300)


class Limit(Strict):
    count: int = Field(0, ge=0, le=500)
    days: int = Field(0, ge=0, le=3650)


class Move(Strict):
    after: list[Key] = Field(default_factory=list, max_length=30)
    travel: int = Field(0, ge=0, le=1440)


class City(Strict):
    zone: Name
    start: Hour
    end: Hour


class Decision(Strict):
    id: Key
    title: Name
    project: Name
    evidence: str = Field(min_length=1, max_length=1500)
    condition: Name
    baseline: Name
    current: Name
    when: date


class Plan(Strict):
    revision: str = Field("", max_length=64)
    estimates: dict[Key, Estimate] = Field(default_factory=dict, max_length=2000)
    work: dict[Key, Work] = Field(default_factory=dict, max_length=1000)
    limits: dict[Literal["대기", "진행", "검토", "완료"], Limit] = Field(
        default_factory=dict
    )
    moves: dict[Key, Move] = Field(default_factory=dict, max_length=1000)
    cities: list[City] = Field(default_factory=list, max_length=12)
    resolved: dict[Key, list[str]] = Field(default_factory=dict, max_length=1000)
    decisions: list[Decision] = Field(default_factory=list, max_length=300)


@router.get("")
def read(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "timeplan"))
        return row.data if row else Plan()


@router.put("", dependencies=write)
def save(body: Plan, user: User = Depends(require_user)):
    data = body.model_dump(mode="json")
    if len(json.dumps(data, ensure_ascii=False).encode()) > 2000000:
        raise HTTPException(413, "기존 계획과 결정 내역을 정리하세요.")
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "timeplan")
        if row.data.get("revision", "") != body.revision:
            raise HTTPException(
                409, "다른 곳에서 계획을 수정했습니다. 다시 불러오세요."
            )
        row.data = {**data, "revision": new_id()}
        return row.data


class Poll(Strict):
    title: Name
    people: list[Name] = Field(min_length=1, max_length=30)
    slots: list[int] = Field(min_length=1, max_length=32)
    minutes: int = Field(ge=5, le=1440)

    @model_validator(mode="after")
    def dates(self):
        if any(x % 60 or not 0 < x < 253402214400 for x in self.slots) or len(
            set(self.slots)
        ) != len(self.slots):
            raise ValueError("invalid slot")
        return self


class Answer(Strict):
    free: list[int] = Field(default_factory=list, max_length=32)
    prefer: int | None = None
    settle: int | None = None
    revision: Key


def view(row, uid):
    data = row.data
    if str(uid) not in data["people"]:
        raise HTTPException(404)
    answers = data["answers"]
    return dict(
        key=row.key[5:],
        owner=row.user_id,
        mine=uid == row.user_id,
        revision=data["revision"],
        title=data["title"],
        minutes=data["minutes"],
        slots=data["slots"],
        settled=data["settled"],
        total=len(data["people"]),
        answered=len(answers),
        answer=answers.get(str(uid), dict(free=[], prefer=None)),
        counts=[
            dict(
                free=sum(s in a["free"] for a in answers.values()),
                votes=sum(a["prefer"] == s for a in answers.values()),
            )
            for s in data["slots"]
        ],
    )


@router.get("/polls")
def polls(user: User = Depends(require_user)):
    with SessionLocal() as db:
        rows = db.scalars(
            select(DockRecord)
            .join(User)
            .where(
                User.active.is_(True),
                DockRecord.key.like("poll:%"),
                or_(
                    DockRecord.user_id == user.id,
                    DockRecord.data["people"][str(user.id)].as_string() == "member",
                ),
            )
            .order_by(DockRecord.at.desc())
        )
        return [view(row, user.id) for row in rows]


@router.post("/polls", dependencies=write)
def create(body: Poll, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        members = db.scalars(
            select(User.id).where(
                User.active.is_(True),
                User.username.in_(body.people),
                User.id != user.id,
            )
        ).all()
        if len(members) != len(body.people):
            raise HTTPException(422, "본인을 제외한 활성 사용자 이름을 확인하세요.")
        people = {str(uid): "member" for uid in [user.id, *members]}
        row = DockRecord(
            user_id=user.id,
            key="poll:" + new_id(),
            data={
                **body.model_dump(),
                "revision": new_id(),
                "people": people,
                "answers": {},
                "settled": None,
            },
        )
        db.add(row)
        return view(row, user.id)


@router.put("/polls/{owner}/{key}", dependencies=write)
def vote(owner: int, key: Key, body: Answer, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = db.scalar(
            select(DockRecord)
            .join(User)
            .where(
                User.active.is_(True),
                DockRecord.user_id == owner,
                DockRecord.key == "poll:" + key,
            )
            .with_for_update(of=DockRecord)
        )
        if not row:
            raise HTTPException(404)
        state = view(row, user.id)
        if state["revision"] != body.revision or state["settled"] is not None:
            raise HTTPException(409, "투표를 다시 불러오세요.")
        data = row.data
        if body.settle is not None:
            if owner != user.id:
                raise HTTPException(403)
            if (
                body.settle not in state["slots"]
                or state["counts"][state["slots"].index(body.settle)]["free"]
                != state["total"]
            ):
                raise HTTPException(422, "모두가 가능한 시간만 확정할 수 있습니다.")
            data = {**data, "settled": body.settle}
        else:
            if set(body.free) - set(state["slots"]) or (
                body.prefer is not None and body.prefer not in body.free
            ):
                raise HTTPException(422, "가능한 시간에만 투표하세요.")
            data = {
                **data,
                "answers": {
                    **data["answers"],
                    str(user.id): dict(free=sorted(set(body.free)), prefer=body.prefer),
                },
            }
        row.data = {**data, "revision": new_id()}
        return view(row, user.id)


@router.delete("/polls/{key}", dependencies=write)
def remove(key: Key, revision: Key, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = db.get(DockRecord, (user.id, "poll:" + key), with_for_update=True)
        if not row:
            raise HTTPException(404)
        if revision != row.data["revision"]:
            raise HTTPException(409)
        db.delete(row)
        return {"ok": True}


def save_estimate(db, user, task, estimate, revision):
    row = locked(db, user.id, "timeplan")
    plan = Plan.model_validate(row.data)
    if revision != plan.revision:
        raise HTTPException(409, "시간 계획이 바뀌었습니다. 할 일을 다시 열어 주세요.")
    if estimate:
        if estimate.spent and not task.done:
            raise HTTPException(422, "완료한 작업에만 실제 시간을 입력하세요.")
        if len(plan.estimates) >= 2000 and task.id not in plan.estimates:
            plan.estimates.pop(next(iter(plan.estimates)))
        plan.estimates[task.id] = estimate
    else:
        plan.estimates.pop(task.id, None)
    row.data = {**plan.model_dump(mode="json"), "revision": new_id()}


def check_limits(db, user, before, after):
    row = db.get(DockRecord, (user.id, "timeplan"))
    if not row:
        return
    for stage, policy in row.data.get("limits", {}).items():
        maximum = policy.get("count", 0)
        if not maximum:
            continue
        old = sum(item["stage"] == stage for item in before)
        new = sum(item["stage"] == stage for item in after)
        if new > max(old, maximum):
            raise HTTPException(
                422,
                f"{stage} 단계는 최대 {maximum}개입니다. 먼저 기존 카드를 마치거나 옮기세요.",
            )
