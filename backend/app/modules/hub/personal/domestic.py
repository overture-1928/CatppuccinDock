"""Each member opts into a room's household roster before sharing any records."""

from copy import deepcopy
from typing import Literal
from datetime import date
import json
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from app.api.dependencies import require_user, require_mutation_header
from app.db.models import User, new_id, DockEvent
from ..worker import event
from app.db.session import SessionLocal
from app.modules.personal.records import Amount, Day
from ..schemas import Strict, Name, Key
from ..teams import collaboration

router = APIRouter(prefix="/api/hub/household")


class Change(Strict):
    action: Literal[
        "join",
        "bill",
        "approve",
        "item",
        "reserve",
        "cancel",
        "rota",
        "absent",
        "done",
        "offer",
        "accept",
        "discard",
        "appliance",
        "collected",
    ]
    revision: str = Field("", max_length=64)
    id: Key | None = None
    target: Key | None = None
    title: Name | None = None
    weights: dict[Key, Amount] = Field(default_factory=dict, max_length=32)
    paid: dict[Key, Amount] = Field(default_factory=dict, max_length=32)
    amount: Amount = 0
    before: int = Field(0, ge=0, le=1440)
    after: int = Field(0, ge=0, le=1440)
    start: int = Field(0, ge=0, lt=253402300800)
    end: int = Field(0, ge=0, lt=253402300800)
    day: Day | None = None
    minutes: int = Field(30, ge=1, le=1440)


def calculate(body, members):
    if (
        not body.amount
        or sum(body.paid.values()) != body.amount
        or not sum(body.weights.values())
        or (body.paid.keys() | body.weights.keys()) - members.keys()
    ):
        raise HTTPException(422, "선결제 합계, 분담 비율과 참여자를 확인하세요.")
    weights = body.weights
    total = sum(weights.values())
    shares = {k: body.amount * n // total for k, n in weights.items()}
    for k in sorted(weights, key=lambda k: (-((weights[k] * body.amount) % total), k))[
        : body.amount - sum(shares.values())
    ]:
        shares[k] += 1
    balances = {k: body.paid.get(k, 0) - shares.get(k, 0) for k in members}
    receipts = []
    for debtor in balances:
        for creditor in balances:
            amount = min(-balances[debtor], balances[creditor])
            if amount > 0:
                balances[debtor] += amount
                balances[creditor] -= amount
                receipts.append(
                    dict(
                        id=new_id(),
                        sender=debtor,
                        receiver=creditor,
                        amount=amount,
                        confirmed=[],
                    )
                )
    return dict(
        id=new_id(),
        title=body.title,
        amount=body.amount,
        weights=weights,
        shares=shares,
        paid=body.paid,
        receipts=receipts,
    )


def assign(state, day, minutes):
    day = date.fromisoformat(day)
    choices = []
    for uid, member in state["members"].items():
        if day.isoformat() in member["away"]:
            continue
        relevant = [
            v
            for v in state["rota"]
            if v["person"] == uid
            and 0 <= (day - date.fromisoformat(v["day"])).days < 28
        ]
        load = sum(v["minutes"] for v in relevant)
        choices.append(
            dict(
                person=uid,
                count=len(relevant),
                load=load,
                score=load + (len(relevant) + 1) * min(minutes, 30),
            )
        )
    return (
        min(choices, key=lambda v: (v["score"], v["count"], v["person"]))
        if choices
        else None
    )


def schedule(state):
    result = []
    for b in state["bookings"]:
        conflicts = [
            r
            for r in result
            if b["item"] == r["item"] and b["from"] < r["to"] and b["to"] > r["from"]
        ]
        b["waiting"] = (
            sum(1 for c in conflicts if c["waiting"]) + 1
            if any(not c["waiting"] for c in conflicts)
            else 0
        )
        result.append(b)


def read(room, user):
    if collaboration.space_view(room, user.id)["role"] == "view":
        raise HTTPException(403)
    state = deepcopy(
        room.data.get(
            "home",
            dict(members={}, bills=[], items=[], bookings=[], rota=[], revision=""),
        )
    )
    grants = {k for k, v in room.data["grants"].items() if v == "edit"} | {
        str(room.user_id)
    }
    state["members"] = {k: v for k, v in state["members"].items() if k in grants}
    return state


def view(state, user):
    uid = str(user.id)
    if uid not in state["members"]:
        return dict(me=uid, revision=state["revision"])
    result = deepcopy(state)
    for a in result.get("appliances", []):
        a.pop("alerts", None)
    return dict(me=uid, **result)


@router.get("/{owner}/{key}")
def get(owner: int, key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        return view(read(collaboration.existing(db, owner, key), user), user)


def find(rows, id):
    row = next((v for v in rows if v["id"] == id), None)
    if not row:
        raise HTTPException(404, "항목을 찾을 수 없습니다.")
    return row


@router.post("/{owner}/{key}", dependencies=[Depends(require_mutation_header)])
def update(owner: int, key: Key, p: Change, user: User = Depends(require_user)):
    uid = str(user.id)
    with SessionLocal.begin() as db:
        room = collaboration.existing(db, owner, key)
        state = read(room, user)
        members = state["members"]
        if state["revision"] != p.revision:
            raise HTTPException(
                409, "다른 사용자가 먼저 수정했습니다. 다시 확인하세요."
            )
        if p.action == "join":
            members.setdefault(uid, dict(name=user.username, away=[]))
        elif uid not in members:
            raise HTTPException(403)
        elif p.action == "appliance":
            if p.target not in members or not p.title or not p.id:
                raise HTTPException(422, "가전과 담당자를 선택하세요.")
            jobs = state.setdefault("appliances", [])
            if any(v["id"] == p.id and v["by"] == uid for v in jobs):
                raise HTTPException(409, "이미 보낸 종료 알림입니다.")
            if len(jobs) >= 200:
                jobs[:] = [v for v in jobs if not v.get("done")]
                if len(jobs) >= 200:
                    raise HTTPException(409, "기존 알림을 정리하세요.")
            alerts = {
                person: event(
                    db,
                    int(person),
                    "alarm",
                    f"{p.title} · {members[p.target]['name']} 수거 확인 대기",
                    recipient="",
                )
                for person in members
            }
            jobs.insert(
                0,
                dict(
                    id=p.id,
                    by=uid,
                    title=p.title,
                    target=p.target,
                    at=p.start,
                    alerts=alerts,
                ),
            )
        elif p.action == "collected":
            job = next(
                (
                    j
                    for j in state.get("appliances", [])
                    if j["id"] == p.id and j["by"] == p.target
                ),
                None,
            )
            if not job:
                raise HTTPException(404)
            if uid not in (job["target"], job["by"], str(owner)):
                raise HTTPException(403)
            for person, eid in job.pop("alerts", {}).items():
                entry = db.get(DockEvent, eid)
                if entry and entry.user_id == int(person):
                    entry.seen = True
            job["done"] = uid
        elif p.action == "bill":
            if not p.title:
                raise HTTPException(422)
            state["bills"].insert(0, dict(**calculate(p, members), by=uid))
        elif p.action == "approve":
            payment = find([v for b in state["bills"] for v in b["receipts"]], p.id)
            if uid not in (payment["sender"], payment["receiver"]):
                raise HTTPException(403)
            if uid not in payment["confirmed"]:
                payment["confirmed"].append(uid)
        elif p.action == "item":
            if not p.title or any(v["title"] == p.title for v in state["items"]):
                raise HTTPException(422, "새 자원 이름을 입력하세요.")
            state["items"].append(
                dict(id=new_id(), title=p.title, before=p.before, after=p.after, by=uid)
            )
        elif p.action == "reserve":
            item = find(state["items"], p.id)
            if p.end <= p.start or any(
                v["item"] == p.id and v["start"] == p.start and v["by"] == uid
                for v in state["bookings"]
            ):
                raise HTTPException(422, "기간 또는 중복 예약을 확인하세요.")
            state["bookings"].append(
                {
                    "id": new_id(),
                    "by": uid,
                    "item": p.id,
                    "start": p.start,
                    "end": p.end,
                    "from": p.start - item["before"] * 60,
                    "to": p.end + item["after"] * 60,
                }
            )
            schedule(state)
        elif p.action == "cancel":
            item = find(state["bookings"], p.id)
            if item["by"] != uid and user.id != owner:
                raise HTTPException(403)
            state["bookings"].remove(item)
            schedule(state)
        elif p.action == "absent":
            if not p.day:
                raise HTTPException(422)
            dates = members[uid]["away"]
            if p.day in dates:
                dates.remove(p.day)
            else:
                dates.append(p.day)
        elif p.action == "rota":
            if not p.title or not p.day:
                raise HTTPException(422)
            best = assign(state, p.day, p.minutes)
            if not best:
                raise HTTPException(422, "이 날짜에 가능한 사람이 없습니다.")
            state["rota"].insert(
                0,
                dict(
                    id=new_id(),
                    title=p.title,
                    day=p.day,
                    minutes=p.minutes,
                    done=False,
                    offer=None,
                    by=uid,
                    **best,
                ),
            )
        elif p.action in ("done", "offer", "accept"):
            item = find(state["rota"], p.id)
            if item["person"] != uid or item["done"]:
                raise HTTPException(403)
            if p.action == "done":
                item["done"] = True
                item["offer"] = None
            elif p.action == "offer":
                if p.target:
                    other = find(state["rota"], p.target)
                    if other["person"] == uid or other["done"]:
                        raise HTTPException(422)
                    item["offer"] = {"id": other["id"], "person": other["person"]}
                else:
                    item["offer"] = None
            else:
                other = find(state["rota"], p.target)
                if (
                    other["done"]
                    or other["offer"] != {"id": item["id"], "person": uid}
                    or other["person"] not in members
                ):
                    raise HTTPException(409)
                if (
                    other["day"] in members[uid]["away"]
                    or item["day"] in members[other["person"]]["away"]
                ):
                    raise HTTPException(422, "제외일이 겹칩니다.")
                item["person"], other["person"] = other["person"], item["person"]
                item["offer"] = other["offer"] = None
        elif p.action == "discard":
            section = next(
                (
                    kind
                    for kind in ["items", "rota", "bills"]
                    if any(v["id"] == p.id for v in state[kind])
                ),
                None,
            )
            if not section:
                raise HTTPException(404)
            item = find(state[section], p.id)
            if item["by"] != uid and user.id != owner:
                raise HTTPException(403)
            if section == "items" and any(b["item"] == p.id for b in state["bookings"]):
                raise HTTPException(409, "기존 예약을 먼저 정리하세요.")
            state[section].remove(item)
        if (
            max(len(state[k]) for k in ("items", "bills", "bookings", "rota")) > 500
            or len(json.dumps(state).encode()) > 1500000
        ):
            raise HTTPException(413, "오래된 기록을 정리하세요.")
        state["revision"] = new_id()
        room.data = {**room.data, "home": state}
        return view(state, user)
