"""Private room maps and owner-selected sensor histories."""

import time
from typing import Literal, Annotated
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from sqlalchemy import select
from app.api.dependencies import require_user
from app.db.models import User, ServiceIntegration
from app.db.session import SessionLocal
from ..automation.flows import locked, write
from ..schemas import Strict, Key, Name
from .home import commit
from ..workspace.desk import data
from ..teams.limits import source

router = APIRouter(prefix="/api/hub/habitat")
Number = Annotated[float, Field(allow_inf_nan=False, ge=-1e13, le=1e13)]
Timestamp = Annotated[int, Field(ge=1, lt=253402300800)]


class Zone(Strict):
    id: Key
    name: Name
    x: int = Field(ge=0, le=88)
    y: int = Field(ge=0, le=88)
    width: int = Field(ge=12, le=100)
    height: int = Field(ge=12, le=100)
    guide: str = Field("", max_length=2000)
    rules: list[Key] = Field(default_factory=list, max_length=24)

    @model_validator(mode="after")
    def bounds(self):
        if self.x + self.width > 100 or self.y + self.height > 100:
            raise ValueError("outside")
        return self


class Sensor(Strict):
    id: Key
    zone: Key
    name: Name
    type: Literal[
        "temperature",
        "humidity",
        "light",
        "noise",
        "lux",
        "watts",
        "solar",
        "load",
        "battery",
        "water",
        "washer",
        "dryer",
        "moisture",
        "media",
        "charge",
        "forecast",
        "state",
    ]
    service: Key | None = None
    field: Key = "value"
    every: int = Field(30, ge=1, le=1440)
    x: int = Field(50, ge=0, le=100)
    y: int = Field(50, ge=0, le=100)


class Plant(Strict):
    id: Key
    zone: Key
    name: Name
    sensor: Key | None = None
    days: int = Field(7, ge=1, le=365)


class Note(Strict):
    id: Key
    kind: Literal["event", "water", "growth", "command", "absent", "unused"]
    zone: Key | None = None
    sensor: Key | None = None
    plant: Key | None = None
    text: str = Field("", max_length=400)
    at: Timestamp
    end: Timestamp | None = None
    on: bool | None = None
    photo: Key | None = None


class Reading(Strict):
    at: Timestamp
    sensor: Key
    value: Number
    battery: float | None = Field(None, ge=0, le=100)
    state: Literal["", "running", "idle", "done"] = ""


class Home(Strict):
    revision: str = Field("", max_length=64)
    image: Key | None = None
    rooms: list[Zone] = Field(default_factory=list, max_length=32)
    sensors: list[Sensor] = Field(default_factory=list, max_length=100)
    plants: list[Plant] = Field(default_factory=list, max_length=200)
    notes: list[Note] = Field(default_factory=list, max_length=2000)
    readings: list[Reading] = Field(default_factory=list, max_length=10000)

    @model_validator(mode="after")
    def valid(self):
        for rows in (self.rooms, self.sensors, self.plants, self.notes):
            if len(set(v.id for v in rows)) != len(rows):
                raise ValueError("duplicate id")
        rooms = {v.id for v in self.rooms}
        sensors = {s.id: s for s in self.sensors}
        plants = {v.id for v in self.plants}
        if any(v.zone not in rooms for v in [*self.plants, *self.sensors]):
            raise ValueError("room")
        if any(
            p.sensor and (p.sensor not in sensors or sensors[p.sensor].zone != p.zone)
            for p in self.plants
        ):
            raise ValueError("plant")
        if any(
            r.sensor not in sensors
            or (sensors[r.sensor].type != "forecast" and r.at > time.time() + 300)
            for r in self.readings
        ):
            raise ValueError("reading")
        if len({(r.sensor, r.at) for r in self.readings}) != len(self.readings):
            raise ValueError("duplicate sample")
        for n in self.notes:
            if (
                (n.zone and n.zone not in rooms)
                or (n.plant and n.plant not in plants)
                or (n.sensor and n.sensor not in sensors)
            ):
                raise ValueError("note")
            if n.kind in ("absent", "unused") and (not n.end or n.end <= n.at):
                raise ValueError("duration")
            if n.kind == "command" and (not n.sensor or n.on is None or not n.text):
                raise ValueError("command")
        return self


def readings(db, uid, base):
    from app.modules.registry import registry

    selected = {s["service"] for s in base["sensors"] if s.get("service")}
    out = {}
    if not selected:
        return out
    for v in db.scalars(
        select(ServiceIntegration).where(
            ServiceIntegration.user_id == uid, ServiceIntegration.id.in_(selected)
        )
    ):
        if v.provider in registry.disabled or not v.config.get("enabled"):
            continue
        trend = data(db, uid, "trend:" + v.id)
        if trend.get("revision") != v.revision:
            continue
        for sensor in base["sensors"]:
            if sensor.get("service") != v.id:
                continue
            field = sensor["field"]
            points = (
                trend.get("meter", []) if field in ("value", "power", "energy") else []
            )
            series = [[t, d[field]] for t, d in points if field in d]
            if not series:
                series = [
                    [int(t), d[field][0] / d[field][1]]
                    for t, d in trend.get("series", {}).items()
                    if field in d and d[field][1]
                ]
            latest = trend.get("latest", {})
            if field in latest.get("values", {}):
                series.append([int(latest["at"]), latest["values"][field]])
            out[sensor["id"]] = sorted(series)[-2000:]
    return out


@router.get("")
def get(user: User = Depends(require_user)):
    with SessionLocal() as db:
        base = data(db, user.id, "habitat") or Home().model_dump()
        return dict(home=base, live=readings(db, user.id, base))


@router.put("", dependencies=write)
def save(body: Home, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        rec = locked(db, user.id, "habitat")
        for key in {s.service for s in body.sensors if s.service}:
            source(db, user.id, key)
        old = {v.get("photo") for v in rec.data.get("notes", [])} | {
            rec.data.get("image")
        }
        for key in {body.image, *[v.photo for v in body.notes]} - old:
            file = data(db, user.id, "file:" + key)
            if not file or file.get("isolated"):
                raise HTTPException(404, "첨부 자료를 확인하세요.")
        commit(rec, body)
        return dict(home=rec.data, live=readings(db, user.id, rec.data))
