"""Opt-in saved views and repeatable private app operations."""

import json
from typing import Literal, Annotated
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from app.api.dependencies import require_user
from app.db.models import User, DockRecord, new_id
from app.db.session import SessionLocal
from ..schemas import Strict, Key, Name
from ..automation.flows import locked, write

router = APIRouter(prefix="/api/hub/projects")
Text = Annotated[str, Field(max_length=4000)]


class Position(Strict):
    app: Key
    title: str = Field(max_length=240)
    item: str = Field("", max_length=240)
    offset: int = Field(0, ge=0, le=100000000)


class Comparison(Strict):
    target: str = Field("", max_length=200)
    when: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$")
    hours: Literal[1, 6, 12, 24, 72]


class Draft(Strict):
    app: Key
    shape: str = Field(max_length=24000)
    id: Key
    values: dict[Key, Text] = Field(max_length=16)


class Point(Strict):
    name: Name
    id: Key
    positions: list[Position] = Field(max_length=20)
    comparison: Comparison | None = None
    server: str = Field("", max_length=80)
    drafts: list[Draft] = Field(max_length=12)


class Change(Strict):
    field: Key
    value: Text
    parameter: bool


class Step(Strict):
    mode: Literal["new", "change"]
    original: Key
    changes: list[Change] = Field(min_length=1, max_length=16)


class Example(Strict):
    id: Key
    app: Key
    name: Name
    shape: str = Field(max_length=24000)
    steps: list[Step] = Field(min_length=1, max_length=20)


class Projects(Strict):
    revision: str = Field("", max_length=48)
    points: list[Point] = Field(default_factory=list, max_length=30)
    examples: list[Example] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def valid(self):
        keys = [v.id for v in self.points + self.examples]
        if (
            len(set(keys)) != len(keys)
            or len(self.model_dump_json().encode()) > 1024**2
            or "\\u0000" in json.dumps(self.model_dump())
        ):
            raise ValueError("invalid workspace size or key")
        return self


@router.get("")
def read(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "project-views"))
        return row.data if row else Projects()


@router.put("", dependencies=write)
def save(p: Projects, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "project-views")
        if row.data.get("revision", "") != p.revision:
            raise HTTPException(409, "작업 묶음이 바뀌었습니다. 다시 확인하세요.")
        p.revision = new_id()
        row.data = p.model_dump()
        return row.data
