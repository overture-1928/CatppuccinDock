"""Private household records. Cooking updates both inventories and shopping under the same lock."""

import json
import time
from decimal import Decimal, InvalidOperation
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from app.api.dependencies import require_user, require_mutation_header
from app.db.models import AppDocument, DockRecord, User, new_id
from app.db.session import SessionLocal
from app.modules.personal.records import Key, Day, Amount
from ..schemas import Strict, Name
from ..automation.flows import locked

router = APIRouter(prefix="/api/hub/home")
write = [Depends(require_mutation_header)]


class Bank(Strict):
    date: Name
    title: Name
    amount: str = Field("", max_length=80)
    out: str = Field("", max_length=80)
    income: str = Field("", max_length=80)
    reference: str = Field("", max_length=80)


class Payment(Strict):
    id: Key
    day: Day
    title: Name
    amount: int = Field(ge=-(10**12), le=10**12)
    monthly: bool = False


class Account(Strict):
    id: Key
    name: Name
    day: Day
    balance: int = Field(ge=-(10**12), le=10**12)
    payments: list[Payment] = Field(default_factory=list, max_length=500)


class Loan(Strict):
    id: Key
    asset: Key
    person: Name
    contact: Key | None = None
    out: Day
    due: Day
    returned: Day | None = None
    photo: Key | None = None
    note: str = Field("", max_length=300)

    @model_validator(mode="after")
    def check(self):
        if self.due < self.out or self.returned and self.returned < self.out:
            raise ValueError("invalid loan dates")
        return self


class Supply(Strict):
    start: Day
    days: int = Field(ge=0, le=36500)
    initial: Amount
    current: Amount
    limit: Amount
    daily: float = Field(0, ge=0, le=10**9, allow_inf_nan=False)
    history: list[str] = Field(default_factory=list, max_length=100)


class Link(Strict):
    app: Literal[
        "calendar",
        "kanban",
        "meetings",
        "travel",
        "tasks",
        "wiki",
        "assets",
        "projects",
    ]
    id: Key


class Food(Strict):
    id: Key
    name: Name
    due: Day
    unit: str = Field("", max_length=30)
    amount: float = Field(ge=0, le=10**9, allow_inf_nan=False)


class House(Strict):
    revision: str = Field("", max_length=64)
    banks: dict[Name, Bank] = Field(default_factory=dict, max_length=60)
    accounts: list[Account] = Field(default_factory=list, max_length=80)
    loans: list[Loan] = Field(default_factory=list, max_length=1000)
    supplies: dict[Key, Supply] = Field(default_factory=dict, max_length=400)
    links: dict[Key, list[Link]] = Field(default_factory=dict, max_length=500)
    foods: list[Food] = Field(default_factory=list, max_length=800)


@router.get("")
def read(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "house"))
        return row.data if row else House()


def commit(row, body):
    data = body.model_dump(mode="json")
    if row.data.get("revision", "") != body.revision:
        raise HTTPException(409, "다른 곳에서 수정된 생활 기록을 먼저 확인하세요.")
    if len(json.dumps(data, ensure_ascii=False).encode()) > 1500000:
        raise HTTPException(413, "오래된 생활 기록을 정리하세요.")
    row.data = {**data, "revision": new_id()}
    return row.data


@router.put("", dependencies=write)
def save(body: House, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "house")
        for ids in [
            [v.id for v in collection]
            for collection in (body.foods, body.accounts, body.loans)
        ]:
            if len(ids) != len(set(ids)):
                raise HTTPException(422, "중복된 키입니다.")
        photos = {v.photo for v in body.loans if v.photo}
        prior = {v.get("photo") for v in row.data.get("loans", [])}
        for photo in photos - prior:
            if not db.get(DockRecord, (user.id, "file:" + photo)):
                raise HTTPException(422, "내 파일만 연결할 수 있습니다.")
        return commit(row, body)


class Meal(Strict):
    recipe: Key
    servings: int = Field(ge=1, le=1000)
    revision: str = Field("", max_length=64)
    version: Key
    shopping: bool = True


@router.post("/meal", dependencies=write)
def cook(body: Meal, user: User = Depends(require_user)):
    from app.modules.personal.workspace import validate
    from ..workspace.studio import version

    with SessionLocal.begin() as db:
        row = locked(db, user.id, "house")
        book = db.get(AppDocument, (user.id, "recipes"))
        if not book or body.version != book.revision:
            raise HTTPException(409, "레시피가 변경되었습니다.")
        recipe = next((v for v in book.records if v["id"] == body.recipe), None)
        if not recipe:
            raise HTTPException(404)
        house = House.model_validate(row.data)
        if house.revision != body.revision:
            raise HTTPException(409, "재고가 바뀌었습니다.")
        food = sorted(house.foods, key=lambda v: v.due)
        needed = {}
        for line in recipe["ingredients"].splitlines():
            if not line.strip():
                continue
            name, n, unit, *_ = [s.strip() for s in (line + "||").split("|")]
            try:
                if len(n) > 18 or "e" in n.lower():
                    raise InvalidOperation
                count = Decimal(n)
                if not count.is_finite() or count <= 0 or count > 10**9:
                    raise InvalidOperation
            except InvalidOperation:
                raise HTTPException(422, "재료마다 양수 수량이 필요합니다.")
            key = (name, unit)
            needed[key] = (
                needed.get(key, 0) + count * body.servings / recipe["servings"]
            )
        additions = []
        used = []
        for (name, unit), remaining in needed.items():
            for v in food:
                if v.name != name or v.unit != unit:
                    continue
                have = Decimal(str(v.amount))
                take = min(have, remaining)
                v.amount = float(have - take)
                remaining -= take
                if take:
                    used.append(dict(name=name, amount=float(take), unit=unit))
            if remaining > Decimal("0.000001") and body.shopping:
                additions.append(
                    dict(
                        id=new_id(),
                        shop=recipe["title"],
                        title=name,
                        quantity=f"{float(remaining):.6f}".rstrip("0").rstrip(".")
                        + " "
                        + unit,
                        done=False,
                    )
                )
        if additions:
            doc = db.get(AppDocument, (user.id, "shopping"))
            old = doc.records if doc else []
            records = validate("shopping", additions + old)
            if not doc:
                doc = AppDocument(user_id=user.id, app="shopping")
                db.add(doc)
            elif old:
                version(db, user.id, "app", "shopping", old)
            doc.records = records
            doc.revision = new_id()
            doc.count = len(records)
            doc.updated_at = time.time()
        house.foods = [v for v in food if v.amount > 0.000001]
        return dict(state=commit(row, house), used=used, added=len(additions))
