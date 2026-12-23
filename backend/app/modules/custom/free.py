"""Validated vector-style layout for the existing custom canvas renderer."""

from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from base64 import b64decode

Id = Annotated[str, Field(min_length=1, max_length=48, pattern="^[a-zA-Z0-9_-]+$")]
Paint = Literal[
    "accent",
    "text",
    "subtext",
    "blue",
    "teal",
    "green",
    "yellow",
    "peach",
    "red",
    "mauve",
    "lavender",
    "shared",
]


class Base(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Palette(Base):
    title: str = Field(min_length=1, max_length=44)
    color: Paint = "accent"
    font: Literal["inherit", "monospace", "serif"] = "inherit"
    size: int = Field(18, ge=9, le=84)
    gap: int = Field(6, ge=0, le=32)


class Part(Base):
    id: Id
    kind: Literal[
        "text",
        "icon",
        "chart",
        "image",
        "button",
        "value",
        "bar",
        "switch",
        "slider",
        "dial",
        "check",
    ]
    x: int = Field(ge=0, le=1200)
    y: int = Field(ge=0, le=720)
    w: int = Field(ge=12, le=1200)
    h: int = Field(ge=12, le=720)
    label: str = Field("", max_length=250)
    page: int = Field(0, ge=0, lt=8)
    image: str = Field("", max_length=42000, pattern=r"^[A-Za-z0-9+/]*={0,2}$")
    color: Paint = "shared"
    symbol: Literal[
        "cpu",
        "disk",
        "cloud",
        "star",
        "note",
        "memory",
        "energy",
        "chart",
        "clock",
        "heart",
        "server",
    ] = "chart"
    size: int = Field(0, ge=0, le=108)
    index: int = Field(0, ge=0, le=5)
    group: str = Field("", max_length=36)
    component: Id|None=Field(None,exclude_if=lambda x:x is None)
    hidden: bool = False
    locked: bool = False
    limit: float | None = Field(None, ge=-1e12, le=1e12)
    highlight: Paint = "red"
    maxValue: float = Field(100, gt=0, le=1e12)
    action: Literal["", "page", "show", "hide", "toggle", "next", "data", "refresh"] = (
        ""
    )
    dest: str = Field("", max_length=48)
    to: int = Field(0, ge=0, le=7)
    series: list[float] = Field(default_factory=list, max_length=256)

    @model_validator(mode="after")
    def image_is_local(self):
        if self.image and (
            self.kind != "image"
            or not b64decode(self.image, validate=True).startswith(b"\xff\xd8\xff")
        ):
            raise ValueError("invalid JPEG")
        return self


class Frame(Base):
    width: int = Field(480, ge=180, le=1200)
    height: int = Field(180, ge=80, le=720)
    palette: Id | None = None
    pages: list[Annotated[str, Field(min_length=1, max_length=30)]] = Field(
        min_length=1, max_length=8
    )
    parts: list[Part] = Field(max_length=64)

    @model_validator(mode="after")
    def consistent(self):
        ids = {r.id for r in self.parts}
        if (
            len(ids) != len(self.parts)
            or sum(len(p.image) for p in self.parts) > 140000
        ):
            raise ValueError("중복 레이어 또는 이미지 용량 초과")
        for p in self.parts:
            if (
                p.x + p.w > self.width
                or p.y + p.h > self.height
                or p.page >= len(self.pages)
            ):
                raise ValueError("레이어가 화면 밖으로 나갑니다.")
            if (
                p.action == "page"
                and p.to >= len(self.pages)
                or p.action in {"toggle", "show", "hide", "data"}
                and p.dest not in ids
            ):
                raise ValueError("버튼의 대상이 없습니다.")
        return self


class StateRule(Base):
    index: int = Field(ge=0, le=5, default=0)
    warn: float
    error: float
    screens: dict[Literal["정상", "주의", "오류", "복구"], int] = Field(max_length=4)

    @model_validator(mode="after")
    def ordered(self):
        if self.warn >= self.error or any(
            i < 0 or i > 7 for i in self.screens.values()
        ):
            raise ValueError("상태 조건을 확인하세요.")
        return self


class FreeDesign(Frame):
    sizes: dict[Literal["small", "large"], Frame] = Field(
        default_factory=dict, exclude_if=lambda v: not v
    )
    rule: StateRule | None = Field(None, exclude_if=lambda v: v is None)
    repeat: int | None = Field(None, ge=0, le=5, exclude_if=lambda v: v is None)


class Preset(Base):
    id: Id
    title: str = Field(min_length=1, max_length=60)
    design: FreeDesign
