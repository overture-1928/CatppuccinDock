"""User-selected quotations, review status and source references. No automatic file uploads."""

import json
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from urllib.parse import urlsplit
import re
from app.api.dependencies import require_mutation_header, require_user
from app.db.models import DockRecord, User, new_id
from app.db.session import SessionLocal
from ..automation.flows import locked
from ..schemas import Name, Key, Strict

router = APIRouter(prefix="/api/hub/study")


class Source(Strict):
    source: Literal["article", "file", "wiki", "memo"]
    id: Key
    title: str = Field(min_length=1, max_length=300)
    page: int = Field(1, ge=1, le=2000)


class Quote(Source):
    start: int = Field(ge=0, le=2000000)
    quote: str = Field(min_length=1, max_length=1500)
    before: str = Field("", max_length=80)
    after: str = Field("", max_length=80)
    note: str = Field("", max_length=500)
    color: Literal["노랑", "보라", "초록", "파랑"] = "노랑"
    prompt: str = Field("", max_length=500)
    last: Literal["", "known", "retry"] = ""
    at: int = Field(ge=0, le=253402300799)


class Review(Strict):
    at: int = Field(ge=0, le=253402300799)
    result: str = Field(min_length=1, max_length=400)


class Document(Source):
    assignee: Name
    due: date
    history: list[Review] = Field(default_factory=list, max_length=50)


class Clip(Strict):
    kind: Literal["audio", "video", "youtube", "podcast"]
    id: str = Field(min_length=1, max_length=2048)
    title: str = Field(min_length=1, max_length=240)
    group: Name
    note: str = Field("", max_length=2000)
    start: float = Field(ge=0, le=864000, allow_inf_nan=False)
    end: float = Field(gt=0, le=864000, allow_inf_nan=False)
    chapter: Key | None = None
    at: int = Field(ge=0, le=253402300799)

    @model_validator(mode="after")
    def check(self):
        if self.end <= self.start:
            raise ValueError("time range")
        if self.kind == "podcast":
            url = urlsplit(self.id)
            if url.scheme != "https" or not url.hostname or url.username is not None:
                raise ValueError("podcast")
        elif self.kind == "youtube":
            if not re.fullmatch("[A-Za-z0-9_-]{11}", self.id):
                raise ValueError("video")
        elif not re.fullmatch("(?:jf|koel):[A-Za-z0-9_-]{1,48}:[a-fA-F0-9-]{1,40}", self.id):
            raise ValueError("item")
        return self


class Study(Strict):
    clips: dict[Key, Clip] = Field(default_factory=dict, max_length=500)
    revision: str = Field("", max_length=64)
    quotes: dict[Key, Quote] = Field(default_factory=dict, max_length=1000)
    reviews: dict[Key, Document] = Field(default_factory=dict, max_length=300)


@router.get("")
def get(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "study"))
        return row.data if row else Study()


@router.put("", dependencies=[Depends(require_mutation_header)])
def update(body: Study, user: User = Depends(require_user)):
    data = body.model_dump(mode="json")
    if len(json.dumps(data, ensure_ascii=False).encode()) > 2_000_000:
        raise HTTPException(413, "인용과 검토 기록을 정리한 후 다시 시도하세요.")
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "study")
        if row.data.get("revision", "") != body.revision:
            raise HTTPException(409, "다른 창의 변경을 확인하고 다시 저장하세요.")
        row.data = {**data, "revision": new_id()}
        return row.data
