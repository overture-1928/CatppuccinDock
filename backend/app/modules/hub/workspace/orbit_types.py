"""Validated preferences shared by the dock surfaces and the portable backup."""

from typing import Literal
from pydantic import Field, field_validator
from app.modules.personal.records import Hour, Day
from ..schemas import Key, Strict, Name


class Display(Strict):
    trigger: Literal[
        "always", "alarm", "healthy", "due", "time", "active", "offline", "metric"
    ] = "always"
    start: Hour = "08:00"
    end: Hour = "18:00"
    days: list[int] = Field(default_factory=list, max_length=7)
    server: Key | None = None
    field: str = Field("", max_length=100)
    above: bool = True
    threshold: float = Field(0, ge=-1e15, le=1e15)
    responsive: bool = False
    metric: str = Field("", max_length=60)
    scope: Literal["both", "home", "widgets"] = "both"


class Scene(Strict):
    mode: Literal["off", "time", "weather", "service", "auto"] = "off"
    intensity: int = Field(16, ge=0, le=50)
    accent: bool = True
    server: Key | None = None


class Meter(Strict):
    field: str = Field(min_length=1, max_length=100)
    unit: Literal["W", "Wh", "kWh", "kW"]
    rate: float = Field(ge=0, le=1000000)
    base: float = Field(0, ge=0, le=10000000)


class Parcel(Strict):
    name: Name
    carrier: str = Field(max_length=50)
    number: str = Field(min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9 -]+$")
    status: Literal["접수", "이동 중", "배송 중", "배송 완료", "지연"] = "접수"
    eta: Day | Literal[""] = ""
    url: str = Field("", pattern=r"^(https://[^\s@]+)?$", max_length=512)
    server: Key | None = None
    metric: str = Field("value", max_length=80)
    eta_metric: str = Field("", max_length=80)


class Edge(Strict):
    left: str = Field(pattern=r"^[a-z][\w-]{1,80}$")
    right: str = Field(pattern=r"^[a-z][\w-]{1,80}$")
    label: Name


class Briefing(Strict):
    kinds: list[Literal["bills", "budget", "warranty", "stock", "parcels"]] = Field(
        default_factory=list, max_length=5
    )
    days: int = Field(3, ge=0, le=31)
    after: Hour = "09:00"
    threshold: int = Field(80, ge=1, le=100)


class Orbit(Strict):
    briefing: Briefing = Field(default_factory=Briefing)
    edges: dict[Key, Edge] = Field(default_factory=dict, max_length=500)
    parcels: dict[Key, Parcel] = Field(default_factory=dict, max_length=100)
    meters: dict[Key, Meter] = Field(default_factory=dict, max_length=100)
    displays: dict[Key, Display] = Field(default_factory=dict, max_length=160)
    scene: Scene = Field(default_factory=Scene)
    history_sync: bool = False
    history_local: list[Key] = Field(default_factory=list, max_length=160)
    feature_pins: list[Name] = Field(default_factory=list, max_length=8)

    @field_validator("feature_pins")
    @classmethod
    def unique_pins(cls, pins):
        return list(dict.fromkeys(pins))
