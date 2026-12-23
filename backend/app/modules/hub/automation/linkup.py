"""Opt-in bindings, infrastructure runbooks and numeric stream snapshots."""

from typing import Annotated, Literal
import math
import re
from datetime import date
from pydantic import ConfigDict, Field, field_validator, model_validator
from ..personal.atlas import Entry, Ref, Text, register_book, validate_ids
from ..schemas import Key, Name, Strict
from ..workspace.wave import Revision
from app.dashboard.schemas import BookmarkTile


class Binding(Entry):
    link: Key
    server: Ref = ""
    target: Text = ""
    auto: bool = False
    drop: Ref = ""
    bucket: Text = ""
    metric: Ref = ""
    field: Text = ""
    unit: Text = ""

    @model_validator(mode="after")
    def behavior(self):
        if self.auto and not (self.server and self.target):
            raise ValueError("자동 기동 대상이 필요합니다.")
        return self


class Menu(Entry):
    kind: Literal["북마크", "카테고리", "위젯"]
    target: Key
    actions: list[
        Literal[
            "열기",
            "주소 복사",
            "미니 제어판",
            "이름 복사",
            "검색",
            "전체 주소 복사",
            "상태 확인",
            "새로고침",
            "위젯 탭",
            "서비스 경로",
        ]
    ] = Field(min_length=1, max_length=10)


class Service(Entry):
    link: Key
    servers: list[Key] = Field(default_factory=list, max_length=32)
    assets: list[Key] = Field(default_factory=list, max_length=32)
    widgets: list[Key] = Field(default_factory=list, max_length=48)
    cluster: Text = ""
    primary: Ref = ""
    preview: bool = False


class Variable(Entry):
    token: str = Field(pattern=r"^[a-zA-Z][a-zA-Z0-9_]{0,31}$")
    values: str = Field(max_length=1500, pattern=r"^[a-zA-Z0-9._:/-]+(,[a-zA-Z0-9._:/-]+)*$")
    widgets: list[Key] = Field(default_factory=list,max_length=100)


class Desktop(Entry):
    positions: list[BookmarkTile] = Field(default_factory=list,max_length=64)
    links: list[Key] = Field(default_factory=list,max_length=100)
    apps: list[Key] = Field(default_factory=list,max_length=40)
    documents: Text = ""

    tiles: list[Key] = Field(default_factory=list, max_length=64)
    automatic: bool = False
    start: str = Field("", pattern=r"^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$")
    end: str = Field("", pattern=r"^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$")
    place: Text = ""
    app: Ref = ""

    @model_validator(mode="after")
    def rule(self):
        if len({t.i for t in self.positions}) != len(self.positions):
            raise ValueError("중복된 카드 위치입니다.")
        if (
            bool(self.start) != bool(self.end)
            or self.automatic
            and not (self.place or self.app or self.start)
        ):
            raise ValueError("자동 전환 조건이 필요합니다.")
        return self


class LearnedSignal(Strict):
    id: Key
    server: Key
    field: Name
    threshold: float = Field(3.5, ge=2, le=20)


class Linkup(Revision):
    variables: list[Variable] = Field(default_factory=list,max_length=40)
    signals: list[LearnedSignal] = Field(default_factory=list, max_length=64)
    profiles: list[Service] = Field(default_factory=list, max_length=300)
    desktops: list[Desktop] = Field(default_factory=list, max_length=40)
    bindings: list[Binding] = Field(default_factory=list, max_length=500)
    menus: list[Menu] = Field(default_factory=list, max_length=500)

    @model_validator(mode="after")
    def distinct(self):
        validate_ids(self)
        if len({v.token for v in self.variables}) != len(self.variables):
            raise ValueError("변수 이름이 중복됩니다.")
        if len({v.link for v in self.profiles}) != len(self.profiles):
            raise ValueError("북마크마다 서비스 하나를 지정하세요.")
        if len({(s.server, s.field) for s in self.signals}) != len(self.signals):
            raise ValueError("중복 지표")
        if any(v.primary and v.primary not in v.servers for v in self.profiles):
            raise ValueError("대표 서버를 확인하세요.")
        for menu in self.menus:
            if len(set(menu.actions)) != len(menu.actions):
                raise ValueError("중복 명령입니다.")
        if len({v.link for v in self.bindings}) != len(self.bindings) or len(
            {(v.kind, v.target) for v in self.menus}
        ) != len(self.menus):
            raise ValueError("대상마다 설정 하나를 사용하세요.")
        return self


class Node(Entry):
    kind: Literal[
        "도메인", "DNS", "프록시", "서버", "컨테이너", "VM", "DB", "스토리지", "기타"
    ]
    service: Ref = ""
    runtime: Ref = ""
    target: Text = ""
    needs: list[Key] = Field(default_factory=list, max_length=24)
    link: Ref = ""
    response: Text = ""


class Credential(Entry):
    service: Ref = ""
    account: Name
    method: Literal["API 키", "Bearer", "OIDC", "인증서", "암호", "기타"]
    expires: Text = ""
    rotate: Text = ""

    @field_validator("expires", "rotate")
    @classmethod
    def valid_date(cls, value):
        if value:
            date.fromisoformat(value)
        return value


class Unit(Entry):
    asset: Ref = ""
    rack: Name
    bottom: int = Field(ge=1, le=48)
    size: int = Field(ge=1, le=48)
    watts: float = Field(ge=0, le=100000)
    temp: float = Field(ge=-100, le=300)
    port: Text = ""
    node: Ref = ""
    metric: Ref = ""
    power: Text = ""
    heat: Text = ""


class Upgrade(Entry):
    repository: Text = ""
    repo: Ref = ""
    node: Ref = ""
    current: Name
    latest: Text = ""
    compat: Literal["미확인", "호환", "검토 필요", "보류", "완료"]
    schedule: Text = ""
    rollback: Text = ""


class Trial(Strict):
    id: Key
    name: Name
    impact: list[Name] = Field(max_length=250)
    at: int
    actions: Text


class Operations(Revision):
    nodes: list[Node] = Field(default_factory=list, max_length=250)
    keys: list[Credential] = Field(default_factory=list, max_length=250)
    rack: list[Unit] = Field(default_factory=list, max_length=250)
    changes: list[Upgrade] = Field(default_factory=list, max_length=250)
    trials: list[Trial] = Field(default_factory=list, max_length=80)

    @model_validator(mode="after")
    def integrity(self):
        validate_ids(self)
        done = set()
        pending = {n.id: set(n.needs) for n in self.nodes}
        while pending:
            ready = {k for k, v in pending.items() if v <= done}
            if not ready:
                raise ValueError("의존 관계와 순환을 확인하세요.")
            done.update(ready)
            for k in ready:
                del pending[k]
        occupied = set()
        for unit in self.rack:
            for i in range(unit.bottom, unit.bottom + unit.size):
                if (unit.rack, i) in occupied or i > 48:
                    raise ValueError("랙 위치가 겹치거나 범위를 벗어납니다.")
                occupied.add((unit.rack, i))
        return self


class Snapshot(Strict):
    model_config = ConfigDict(str_strip_whitespace=False)
    id: Key
    name: Name
    at: int
    content: Annotated[str, Field(max_length=64000)]

    @field_validator("content")
    @classmethod
    def safe_content(cls, value):
        if "\0" in value or re.search(
            r"""(?i)(?:password|secret|authorization|token|api[-_]?key|private[-_]?key)["']?\s*[:=]|-----BEGIN .*PRIVATE KEY""",
            value,
        ):
            raise ValueError("민감한 설정을 제거하세요.")
        return value


class ConfigHistory(Revision):
    versions: list[Snapshot] = Field(default_factory=list, max_length=100)


register_book("linkup", Linkup)
register_book("operations-map", Operations)
register_book("config-history", ConfigHistory)


def numeric(result):
    """Select newest samples only. Never expose raw provider responses."""
    values = {}
    for sample in sorted(
        result.values(),
        key=lambda s: s.get("at", 0) if isinstance(s, dict) else 0,
        reverse=True,
    ):
        if not isinstance(sample, dict):
            continue
        data = sample.get("data")
        if not isinstance(data, dict):
            continue
        metrics = data.get("metrics", {})
        if isinstance(metrics, list):
            metrics = {
                f"query_{i + 1}": v["values"][-1]
                for i, v in enumerate(metrics)
                if isinstance(v, dict) and v.get("values")
            }
        if isinstance(metrics, dict):
            for k, v in metrics.items():
                if (
                    len(values) < 64
                    and len(k) <= 80
                    and type(v) in (int, float)
                    and abs(v) < 1e30
                    and math.isfinite(v)
                ):
                    values.setdefault(k, v)
    return values


def notify_changes(db, connection, changes):
    from app.db.models import DockRecord
    from ..worker import event
    import time

    key = "detected:" + connection.id
    row = db.get(DockRecord, (connection.user_id, key))
    if not row:
        row = DockRecord(user_id=connection.user_id, key=key, data={}, secret="")
        db.add(row)
    old = (
        row.data.get("marks", {})
        if row.data.get("revision") == connection.revision
        else {}
    )
    count = sum(1 for uid, stamp in changes.items() if uid in old and stamp > old[uid])
    if count:
        event(
            db,
            connection.user_id,
            "alarm",
            f"{connection.config['name']} · 웹 감시 변경 {count}건",
        )
    row.data = dict(
        revision=connection.revision,
        marks={uid: max(old.get(uid, 0), t) for uid, t in changes.items()},
    )
    row.at = time.time()
