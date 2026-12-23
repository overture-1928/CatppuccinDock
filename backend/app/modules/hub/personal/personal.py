"""Small personal records. Files and credentials stay outside the account book."""

from typing import Literal, Annotated
from datetime import date
import re
from pydantic import Field, model_validator, HttpUrl, TypeAdapter
from .atlas import Entry, Amount, Text, Ref, register_book, validate_ids
from ..workspace.wave import Revision
from ..schemas import Key, Strict

Date = Annotated[str, Field(pattern=r"^\d{4}-\d\d-\d\d$")]


class Place(Entry):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    day: Date
    route: Text = ""
    step: int = Field(1, ge=0, le=10000)
    photo: Ref = ""


class Photo(Entry):
    day: Date
    location: Text = ""
    album: Text = ""
    thumb: str = Field(pattern="^/9j/[A-Za-z0-9+/]*={0,2}$", max_length=80000)
    signature: str = Field(pattern="^[01]{64}$")


class Reading(Strict):
    value: Amount
    at: int = Field(ge=0, le=253402300799999)


class Product(Entry):
    url: Text = ""
    goal: Amount
    history: list[Reading] = Field(default_factory=list, max_length=300)
    source: Ref = ""


class Parcel(Entry):
    carrier: Text = ""
    code: Text = ""
    eta: Date
    url: Text = ""
    state: Literal["주문", "발송", "이동 중", "배달 중", "도착"]
    steps: list[Text] = Field(default_factory=list, max_length=80)


class Course(Entry):
    subject: Text = ""


class Lesson(Entry):
    course: Key
    url: Text = ""
    kind: Literal["문서", "영상", "퀴즈"]
    answer: Text = ""
    done: bool = False


class Goal(Entry):
    day: Date
    unit: Text = ""
    target: Amount


class Plan(Entry):
    goal: Key
    month: str = Field(pattern=r"^\d{4}-\d\d$")
    target: Amount


class Task(Entry):
    plan: Key
    day: Date
    result: Amount = 0
    done: bool = False


def validate_urls(rows):
    for row in rows:
        if row.url:
            url = TypeAdapter(HttpUrl).validate_python(row.url)
            if (
                url.username
                or url.password
                or re.search(r"[\s\\]", row.url)
                or not row.url.lower().startswith(("http://", "https://"))
            ):
                raise ValueError("url")


class Prices(Revision):
    prices: list[Product] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def check(self):
        validate_ids(self)
        validate_urls(self.prices)
        return self


register_book("prices", Prices)


class Personal(Revision):
    places: list[Place] = Field(default_factory=list, max_length=400)
    photos: list[Photo] = Field(default_factory=list, max_length=200)
    parcels: list[Parcel] = Field(default_factory=list, max_length=300)
    courses: list[Course] = Field(default_factory=list, max_length=80)
    lessons: list[Lesson] = Field(default_factory=list, max_length=600)
    goals: list[Goal] = Field(default_factory=list, max_length=80)
    months: list[Plan] = Field(default_factory=list, max_length=400)
    tasks: list[Task] = Field(default_factory=list, max_length=1200)

    @model_validator(mode="after")
    def check(self):
        validate_ids(self)
        for row in [*self.places, *self.photos, *self.goals, *self.tasks]:
            date.fromisoformat(row.day)
        for row in self.parcels:
            date.fromisoformat(row.eta)
        for row in self.months:
            date.fromisoformat(row.month + "-01")
        validate_urls([*self.lessons, *self.parcels])
        for rows, key, parents in [
            (self.lessons, "course", self.courses),
            (self.places, "photo", self.photos),
            (self.months, "goal", self.goals),
            (self.tasks, "plan", self.months),
        ]:
            ids = {v.id for v in parents}
            if any(getattr(v, key) and getattr(v, key) not in ids for v in rows):
                raise ValueError("parent")
        if any(v.kind == "퀴즈" and not v.answer for v in self.lessons):
            raise ValueError("answer")
        return self


register_book("personal", Personal)


class Mix(Entry):
    genre: Text = ""
    artist: Text = ""
    source: Literal["전체", "좋아요", "최근", "숨은 곡"]
    limit: int = Field(ge=1, le=200)


class Slot(Entry):
    start: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    kind: Literal["음악", "팟캐스트", "녹음"]
    mix: Ref = ""
    term: Text = ""


class Radio(Revision):
    mixes: list[Mix] = Field(default_factory=list, max_length=60)
    slots: list[Slot] = Field(default_factory=list, max_length=96)

    @model_validator(mode="after")
    def validate_slots(self):
        validate_ids(self)
        if len(set(x.start for x in self.slots)) != len(self.slots) or any(
            (x.mix and not any(m.id == x.mix for m in self.mixes))
            or (not x.mix and not x.term)
            for x in self.slots
        ):
            raise ValueError("radio slot")
        return self


register_book("radio", Radio)


def price_events(db, uid, old, new):
    from ..worker import event

    def reached(row):
        return row.get("history") and row["history"][-1]["value"] <= row["goal"]

    previous = {v["id"]: v for v in old.get("prices", [])}
    for v in new.get("prices", []):
        if reached(v) and not reached(previous.get(v["id"], {})):
            event(
                db,
                uid,
                "alarm",
                f"목표 가격 도달 · {v['name']} · {v['history'][-1]['value']:g}",
            )


def observe_price(db, uid, key, now, value):
    from app.db.models import DockRecord, new_id

    if type(value) not in (int, float) or not 0 <= value <= 1e12:
        return
    row = db.get(DockRecord, (uid, "wave:prices"), with_for_update=True)
    if not row:
        return
    prices = row.data.get("prices", [])
    if not any(
        x.get("source") == key
        and (not x.get("history") or x["history"][-1]["value"] != value)
        for x in prices
    ):
        return
    next_data = {
        **row.data,
        "revision": new_id(),
        "prices": [
            dict(
                x,
                history=[
                    *x.get("history", [])[-299:],
                    {"at": round(now * 1000), "value": value},
                ],
            )
            if x.get("source") == key
            else x
            for x in prices
        ],
    }
    price_events(db, uid, row.data, next_data)
    row.data = next_data
    row.at = now
