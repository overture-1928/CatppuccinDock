from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator
from app.dashboard.schemas import BookmarkGrid
from app.modules.custom.module import Canvas

Name = Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f]+$")]
Key = Annotated[str, Field(min_length=1, max_length=48, pattern=r"^[a-zA-Z0-9_-]+$")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Folder(Strict):
    name: Name
    ids: list[Key] = Field(min_length=1, max_length=64)


class Stack(Strict):
    ids: list[Key] = Field(min_length=2, max_length=12)
    every: int = Field(0, ge=0, le=3600)


class Preset(BookmarkGrid):
    revision: str = ""
    name: Name


class Template(Strict):
    name: Name
    config: Canvas


class Plugin(Strict):
    version: str = Field("1.0.0", pattern=r"^\d{1,6}\.\d{1,6}\.\d{1,6}$")
    shape: dict[Key, Literal["number", "text", "flag"]] = Field(
        default_factory=dict, max_length=32
    )
    permissions: list[Literal["open-link", "read-json"]] = Field(
        default_factory=list, max_length=1
    )
    type: Literal["app", "service"]
    name: Name
    url: HttpUrl = Field(max_length=2048)
    path: str = Field("", max_length=240)

    @model_validator(mode="after")
    def inputs(self):
        import re

        if (
            self.url.password
            or self.url.username
            or self.url.query
            or self.url.fragment
        ):
            raise ValueError("invalid URL")
        if self.permissions and self.permissions != [
            "open-link" if self.type == "app" else "read-json"
        ]:
            raise ValueError("incompatible capabilities")
        if self.type == "service" and not re.fullmatch(
            r"[\w-]+(?:\.[\w-]+){0,15}", self.path
        ):
            raise ValueError("invalid data path")
        return self


class Schedule(Strict):
    start: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    preset: Name


class Companion(Strict):
    source: Key
    target: Key


class Session(Preset):
    tab: Key
    view: Literal["bookmarks", "widgets", "tools", "today"]
    app: str = Field("", max_length=48)
    folded: list[Key] = Field(default_factory=list, max_length=500)
    bookmarks: list[Key] = Field(default_factory=list, max_length=64)


class Route(Strict):
    internal: HttpUrl = Field(max_length=2048)
    host: str = Field("", max_length=255, pattern=r"^[a-zA-Z0-9.:\[\]-]*$")
    mode: Literal["auto", "internal", "external"] = "auto"

    @model_validator(mode="after")
    def valid_address(self):
        if (
            self.internal.username
            or self.internal.password
            or (self.mode == "auto" and not self.host)
        ):
            raise ValueError("invalid route")
        return self


class Maintenance(Strict):
    service: Key
    start: int = Field(ge=0, le=32503680000)
    end: int = Field(ge=0, le=32503680000)

    @model_validator(mode="after")
    def interval(self):
        if self.start >= self.end:
            raise ValueError("invalid maintenance window")
        return self


class CollectionRule(Strict):
    name: Name
    tag: str = Field("", max_length=30)
    domain: str = Field("", max_length=160)
    visits: int = Field(0, ge=0, le=10000000)
    state: Literal["", "up", "down", "favorite"] = ""


class Engine(Strict):
    key: str = Field(pattern=r"^[a-z][a-z0-9-]{0,14}$")
    name: Name
    url: HttpUrl = Field(max_length=1000)


class Asset(Strict):
    id: Key
    inventory: str = Field("", max_length=200, pattern=r"^[^\x00-\x1f]*$")
    name: Name
    kind: Literal["서버", "라우터", "VM", "컨테이너", "스토리지", "기타"]
    parent: str = Field("", max_length=48)
    address: str = Field("", max_length=200)
    system: str = Field("", max_length=200)
    specs: str = Field("", max_length=300)
    purpose: str = Field("", max_length=200)
    warranty: str = Field("", max_length=10)
    version: str = Field("", max_length=60)
    repo: str = Field("", max_length=150, pattern=r"^(?:[\w-]+/[\w.-]+)?$")
    watts: float = Field(0, ge=0, le=1000000)
    power: str = Field("", max_length=48)
    service: str = Field("", max_length=48)


class Domain(Strict):
    name: Name
    expires: str = Field(pattern=r"^\d{4}-\d\d-\d\d$")
    dns: str = Field("", max_length=48)
    tls: str = Field("", max_length=48)


class Style(Strict):
    radius: int = Field(6, ge=0, le=32)
    opacity: int = Field(100, ge=40, le=100)
    shadow: int = Field(0, ge=0, le=48)
    gap: int = Field(8, ge=1, le=18)
    font: Literal["기본", "고딕", "명조", "고정폭"] = "기본"


class MacroStep(Strict):
    kind: Literal["app", "preset", "timer", "tab", "focus"]
    value: Name


class Macro(Strict):
    name: Name
    steps: list[MacroStep] = Field(min_length=1, max_length=10)


class Flow(Strict):
    id: Key
    name: Name
    logic: Literal["all", "any"]
    probes: list[Key] = Field(default_factory=list, max_length=10)
    service: str = Field("", max_length=48)
    webhook: bool = False
    minutes: int = Field(0, ge=0, le=1440)
    channels: list[Literal["discord", "telegram", "ntfy", "browser"]] = Field(
        default_factory=list, max_length=4
    )
    incident: bool = False
    task: bool = False
    widget: str = Field("", max_length=55)
    preset: str = Field("", max_length=80)

    @model_validator(mode="after")
    def requires_condition(self):
        if not self.probes and not self.service and not self.webhook:
            raise ValueError("empty conditions")
        return self


class Project(Strict):
    name: Name
    links: list[Key] = Field(default_factory=list, max_length=80)
    services: list[Key] = Field(default_factory=list, max_length=50)
    items: list[Annotated[str, Field(max_length=115)]] = Field(
        default_factory=list, max_length=100
    )
    description: str = Field("", max_length=2000)


class Routine(Strict):
    name: Name
    days: list[int] = Field(min_length=1, max_length=7)
    start: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    tab: Key
    preset: str = Field("", max_length=80)
    background: str = Field("", max_length=36)
    weather: Literal["", "clear", "cloud", "rain", "snow"] = ""
    season: Literal["", "spring", "summer", "autumn", "winter"] = ""


class Playbook(Strict):
    problem: str = Field("", max_length=80)
    version: str = Field("1", max_length=30)
    name: Name
    service: str = Field("", max_length=48)
    steps: list[Name] = Field(min_length=1, max_length=30)
    checked: list[int] = Field(default_factory=list, max_length=30)
    links: list[Key] = Field(default_factory=list, max_length=30)


class Evidence(Strict):
    name: Name
    hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    date: str = Field(max_length=30)
    result: str = Field("", max_length=500)


class Variable(Strict):
    servers: list[Key] = Field(min_length=1, max_length=40)
    field: str = Field("", max_length=60)
    promql: str = Field("", max_length=1024, exclude_if=lambda v: not v)


class Unit(Strict):
    asset: Key
    start: int = Field(ge=1, le=48)
    height: int = Field(ge=1, le=48)
    rack: Name


class Cost(Strict):
    name: Name
    kind: Literal["도메인", "클라우드", "구독", "기타"]
    monthly: float = Field(ge=0, le=1e12)


class InputRule(Strict):
    trigger: Name
    kind: Literal["app", "tab", "macro", "view", "shield"]
    target: Name


class FavoriteShelf(Strict):
    current_tab: bool = False
    order: list[Key] = Field(default_factory=list, max_length=4000)

    @model_validator(mode="after")
    def unique(self):
        if len(set(self.order)) != len(self.order):
            raise ValueError("duplicate favorite")
        return self


class Extensions(Strict):
    favoriteShelf: FavoriteShelf = Field(default_factory=FavoriteShelf)
    bindings: dict[Key, list[Key]] = Field(default_factory=dict, max_length=500)
    sections: dict[Key, list[Name]] = Field(default_factory=dict, max_length=500)
    dynamic: dict[Key, Variable] = Field(default_factory=dict, max_length=100)
    rack: list[Unit] = Field(default_factory=list, max_length=150)
    costs: list[Cost] = Field(default_factory=list, max_length=150)
    inputs: list[InputRule] = Field(default_factory=list, max_length=80)
    usage: bool = False
    playback: bool = False
    watchPages: list[Key] = Field(default_factory=list, max_length=12)

    projects: list[Project] = Field(default_factory=list, max_length=30)
    routines: list[Routine] = Field(default_factory=list, max_length=24)
    playbooks: list[Playbook] = Field(default_factory=list, max_length=30)
    checks: list[Evidence] = Field(default_factory=list, max_length=40)
    groups: list[Folder] = Field(default_factory=list, max_length=40)
    transition: Literal["slide", "fade", "zoom", "off"] = "slide"
    speed: int = Field(100, ge=40, le=200)
    captures: bool = True
    freeGrid: bool = False
    tags: dict[Key, list[Annotated[str, Field(min_length=1, max_length=30)]]] = Field(
        default_factory=dict, max_length=2000
    )
    collections: list[CollectionRule] = Field(default_factory=list, max_length=40)
    notes: dict[Key, Annotated[str, Field(max_length=2000)]] = Field(
        default_factory=dict, max_length=500
    )
    engines: list[Engine] = Field(default_factory=list, max_length=25)
    assets: list[Asset] = Field(default_factory=list, max_length=150)
    domains: list[Domain] = Field(default_factory=list, max_length=150)
    price: float = Field(150, ge=0, le=100000)
    flows: list[Flow] = Field(default_factory=list, max_length=30)
    macros: list[Macro] = Field(default_factory=list, max_length=30)
    styles: Style | None = None
    briefing: str = Field("", pattern=r"^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$")
    zone: str = Field("Asia/Seoul", max_length=80)
    inspect: bool = False
    localNotify: bool = False

    @model_validator(mode="after")
    def validate_extensions(self):
        used = set()
        for unit in self.rack:
            for slot in range(unit.start, unit.start + unit.height):
                if slot > 48 or (unit.rack, slot) in used:
                    raise ValueError("rack overlap")
                used.add((unit.rack, slot))
        if len({r.asset for r in self.rack}) != len(self.rack):
            raise ValueError("duplicate asset")
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(self.zone)
        except KeyError:
            raise ValueError("invalid zone") from None
        for rows, attr in (
            (self.assets, "id"),
            (self.flows, "id"),
            (self.engines, "key"),
            (self.macros, "name"),
        ):
            if len({getattr(r, attr) for r in rows}) != len(rows):
                raise ValueError("duplicate")
        if any(
            e.url.username or e.url.password or e.key in ("constructor", "prototype")
            for e in self.engines
        ):
            raise ValueError("invalid engine")
        return self


Palette = dict[
    Literal["accent", "surface", "text", "green", "peach", "mauve", "blue", "red", "base", "border"],
    Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")],
]


class Settings(Strict):
    extra: Extensions = Field(default_factory=Extensions)
    fixed: bool = False
    focus: bool = False
    schedules: list[Schedule] = Field(default_factory=list, max_length=32)
    companions: list[Companion] = Field(default_factory=list, max_length=32)
    sessions: list[Session] = Field(default_factory=list, max_length=15)
    routes: dict[Key, Route] = Field(default_factory=dict, max_length=500)
    maintenance: list[Maintenance] = Field(default_factory=list, max_length=64)
    dependencies: list[Companion] = Field(default_factory=list, max_length=128)
    aliases: dict[Key, Key] = Field(default_factory=dict, max_length=4000)
    smart: dict[Key, Key] = Field(default_factory=dict, max_length=500)
    folders: list[Folder] = Field(default_factory=list, max_length=40)
    stacks: list[Stack] = Field(default_factory=list, max_length=25)
    presets: list[Preset] = Field(default_factory=list, max_length=15)
    templates: list[Template] = Field(default_factory=list, max_length=20)
    plugins: list[Plugin] = Field(default_factory=list, max_length=30)
    # Older snapshots use a single palette for both modes. An explicit
    # empty palette in theme_colors means the user restored that mode.
    colors: Palette = Field(default_factory=dict)
    theme_colors: dict[Literal["latte", "mocha"], Palette] = Field(default_factory=dict)
    devices: bool = False
    edge: bool = True
    footer: bool = True
    footer_items: list[Literal["music", "status", "automation"]] | None = Field(
        None, max_length=3
    )

    @model_validator(mode="after")
    def unique(self):
        for items in (self.folders, self.stacks):
            keys = [key for group in items for key in group.ids]
            if len(keys) != len(set(keys)):
                raise ValueError("duplicate member")
        for items in (
            self.presets,
            self.templates,
            self.plugins,
            self.folders,
            self.sessions,
        ):
            if len({row.name for row in items}) != len(items):
                raise ValueError("duplicate name")
        if any(len(p.tiles) > 160 for p in [*self.presets, *self.sessions]):
            raise ValueError("too many tiles")
        if any(
            row.source == row.target for row in [*self.companions, *self.dependencies]
        ):
            raise ValueError("self reference")
        return self


class Save(Strict):
    revision: str = Field(max_length=36)
    settings: Settings


class Transfer(Strict):
    message: str = Field(min_length=1, max_length=1500)
    url: HttpUrl | None = Field(None, max_length=2048)
    recipient: str = Field("", max_length=36)


class Hook(Strict):
    url: str = Field(max_length=300)


class Probe(Strict):
    name: Name
    widget: Key
    field: str = Field(min_length=1, max_length=32, pattern="^[a-zA-Z0-9_]+$")
    mode: Literal["record", "above", "below", "unavailable"] = "record"
    threshold: float = Field(0, ge=-1e18, le=1e18, allow_inf_nan=False)
    minutes: int = Field(0, ge=0, le=1440)
    interval: int = Field(60, ge=60, le=86400)
    discord: bool = False
    show: str = Field("", max_length=48)
    preset: str = Field("", max_length=80)
