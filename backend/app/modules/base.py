"""Contracts for bundled code. No imports based on user or database input."""
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.db.models import User


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    refresh_interval: int = Field(60, ge=10, le=86400, title="새로고침 간격 (초)")
    summary_fields: list[Annotated[str, Field(pattern=r'^[a-z][a-z0-9_]{0,31}$')]] = Field(
        default_factory=list, max_length=2, exclude_if=lambda fields: not fields, title="요약 카드 표시 항목",
    )


class GaugeOptions(Options):
    display: Literal["bar", "number"] = Field("bar", title="표시 방식")


Sources = Callable[[Session, User], dict[str, str]]


@dataclass(frozen=True)
class Widget:
    type: str
    name: str
    options: type[Options] = Options
    schema_version: int = 1
    requires_integration: bool = False
    sources: Sources | None = None
    admin_only: bool = False
    size: tuple[int, int] = (4, 3)
    bind: Callable[[Session, User, dict, dict, bool], None] | None = None


@dataclass(frozen=True)
class Section:
    id: str
    position: int = 100
    admin_only: bool = False


@dataclass(frozen=True)
class Module:
    id: str
    name: str
    routers: tuple[APIRouter, ...] = ()
    widgets: tuple[Widget, ...] = ()
    version: int = 1
    sections: tuple[Section, ...] = ()
    settings: type[BaseModel] | None = None
    connections: Sources | None = None
    jobs: tuple[Callable[[], None], ...] = ()
    start: Callable[[], None] | None = None
    stop: Callable[[], None] | None = None
