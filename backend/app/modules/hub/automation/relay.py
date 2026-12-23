"""Personal playlists, energy ledgers and automation limits."""

from typing import Annotated, Literal
from pydantic import Field, model_validator
from app.dashboard.schemas import BookmarkTile
from ..schemas import Strict, Key, Name
from ..workspace.wave import Revision
from ..personal.atlas import Entry, Ref, Text, Amount, register_book, validate_ids


class Song(Strict):
    id: str = Field(
        pattern=r"^([a-zA-Z0-9_-]{11}|(?:jf|koel):[a-zA-Z0-9_-]{1,48}:[0-9a-fA-F-]{1,40})$"
    )
    title: str = Field(min_length=1, max_length=240)
    artist: str = Field("", max_length=160)


class Recording(Song):
    edition: str = Field("", max_length=120)
    genre: str = Field("", max_length=64)
    release: str = Field("", pattern=r"^(?:[a-fA-F0-9-]{36})?$")
    date: str = Field("", max_length=10)
    disc: int = Field(0, ge=0, le=9999)
    number: int = Field(0, ge=0, le=9999)
    album: str = Field("", max_length=200)


class Playlist(Strict):
    watch: bool = False
    shuffle: bool | None = None
    loop: int | None = Field(None, ge=0, le=2)
    radio: bool | None = None
    id: Key
    name: Name
    tracks: list[Song] = Field(default_factory=list, max_length=200)
    pinned: bool = False
    folder: str = Field("", max_length=48, pattern=r"^[^\x00-\x1f]*$")
    cover: str = Field("", max_length=180)
    youtube_list: str = Field("", pattern=r"^(?:[a-zA-Z0-9_-]{10,100})?$")
    imported: list[Key] = Field(default_factory=list, max_length=200)


class SmartList(Strict):
    match: Literal["all", "any"] = "all"
    exclude: Text = ""
    id: Key
    name: Name
    liked: bool = False
    plays: int = Field(0, ge=0, le=1000000)
    days: int = Field(0, ge=0, le=3650)
    artist: Text = ""
    order: Literal["recent", "popular", "title"] = "recent"


class SelectionRules(Strict):
    gap: int = Field(0, ge=0, le=20)
    hours: int = Field(0, ge=0, le=720)
    blocked: dict[Annotated[str, Field(min_length=1, max_length=180)], Annotated[int, Field(ge=0, le=253402300799999)]] = Field(default_factory=dict, max_length=500)


class SongPreference(Strict):
    feedback: Literal["", "more", "repeat", "artist", "less"] = ""
    artist: str = Field("", max_length=160)
    id: str = Field(max_length=180, min_length=1)
    volume: int | None = Field(None, ge=0, le=100)
    offset: int = Field(0, ge=0, le=604800)
    skip: bool = False


class QueueSession(Strict):
    id: Key
    name: Name
    tracks: list[Song] = Field(max_length=200)
    current: str = Field("", max_length=180)
    offset: int = Field(0, ge=0, le=604800)
    shuffle: bool = False
    loop: int = Field(1, ge=0, le=2)


class MusicShelf(Revision):
    sources: list[Literal["jf", "koel", "youtube"]] = Field(default_factory=list, max_length=3)
    covers: bool = False
    tastes: dict[Annotated[str, Field(min_length=1, max_length=160)], Literal[-1, 0, 1]] = Field(default_factory=dict, max_length=200)
    catalog: list[Recording] = Field(default_factory=list, max_length=1500)
    preferences: list[SongPreference] = Field(default_factory=list, max_length=1000)
    sessions: list[QueueSession] = Field(default_factory=list, max_length=30)
    radio: bool = False
    skip_errors: bool = False
    pause_before: Literal[0, 1, 3, 5, 10, 15] = 0
    folders: list[Annotated[str, Field(min_length=1, max_length=48, pattern=r"^[^\x00-\x1f]+$")]] = Field(default_factory=list, max_length=50)
    rules: SelectionRules = Field(default_factory=SelectionRules)
    smart: list[SmartList] = Field(default_factory=list, max_length=50)
    start: Literal["홈", "좋아요", "재생목록", "최근 재생", "내 목록"] = "홈"
    selected: Ref = ""
    discover: bool = True
    lists: list[Playlist] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def valid(self):
        for group in (self.catalog, self.smart, self.lists, self.sessions, self.preferences):
            if len({row.id for row in group}) != len(group):
                raise ValueError("중복된 목록입니다.")
        if len(self.folders) != len(set(self.folders)):
            raise ValueError("중복된 폴더입니다.")
        for playlist in self.lists:
            if playlist.folder and playlist.folder not in self.folders:
                raise ValueError("저장된 폴더를 선택하세요.")
            if playlist.cover and not any(s.id == playlist.cover for s in playlist.tracks):
                playlist.cover = ""
        if self.selected and not any(p.id == self.selected for p in self.lists):
            raise ValueError("목록을 선택하세요.")
        if any(len({t.id for t in p.tracks}) != len(p.tracks) for p in self.lists + self.sessions):
            raise ValueError("중복된 곡입니다.")
        return self


class Appliance(Entry):
    server: Ref = ""
    watts: Amount = 0
    field: Text = ""
    idle: Text = ""
    threshold: Amount = 10
    hours: float = Field(24, ge=0, le=24)
    save_hours: float = Field(0, ge=0, le=24)
    price: Amount = 150


class Limits(Revision):
    calls: int = Field(30, ge=0, le=500)
    ai: int = Field(5, ge=0, le=100)
    seconds: int = Field(120, ge=1, le=3600)
    devices: list[Appliance] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def valid(self):
        validate_ids(self)
        return self


Surface = Literal["home", "expanded", "rail", "library", "footer", "top"]
Part = Literal["cover", "artist", "level", "next", "extra", "lyrics", "trend", "title", "actions"]
Accent = Literal["", "mauve", "blue", "peach", "green", "pink", "teal"]


class TileView(Strict):
    adaptive_refresh: bool = False
    group: str = Field("", max_length=32, pattern=r"^[^\x00-\x1f]*$")
    watch: Ref = ""
    fallback: str = Field("", pattern=r"^[a-zA-Z0-9_-]{0,100}$")
    rail: bool | None = None
    top: bool = False
    accent: Accent = ""
    height: int = Field(0, ge=0, le=420)
    parts: dict[Surface, list[Part]] = Field(default_factory=dict, max_length=6)
    format: Literal["auto", "icon", "summary", "full"] = "auto"
    priority: int = Field(0, ge=0, le=9)
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,100}$")
    hide: list[Literal["cover", "artist", "level", "next", "extra", "lyrics", "trend", "title", "actions", "rail"]] = Field(
        default_factory=list, max_length=10
    )
    motion: Literal["slide", "fade", "zoom", "none"] = "fade"
    duration: int = Field(180, ge=0, le=800)
    tint: bool = False
    expires: int = Field(0, ge=0, le=253402300799999)
    until_tab: Ref = ""
    adaptive: bool = True
    metric: Text = ""
    limit: float | None = Field(None, allow_inf_nan=False)
    below: bool = False


    home: bool = True
    footer: bool | None = None
    library: bool | None = None
    favorite: bool = False
    pinned: bool = False
    level: Literal["auto", "icon", "summary", "normal", "full"] = "auto"
    rail_level: Literal["icon", "summary", "normal", "full"] = "summary"
    screens: list[Literal["today","widgets","tools"]] = Field(
        default_factory=lambda: ["today", "widgets", "tools"], max_length=3
    )
    apps: list[Key] = Field(default_factory=list, max_length=100)
    follow_date: bool = False
    refresh: int = Field(0, ge=0, le=86400)


class TileChange(Strict):
    at: int
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,100}$")
    before: TileView | None = None
    after: TileView | None = None


class Dependency(Strict):
    source: Key
    target: Key


class Moment(Strict):
    id: Key
    track: str = Field(max_length=180, min_length=1)
    at: int = Field(ge=0, le=604800)
    text: Text


class LinkSpace(Strict):
    id: Key
    note: str = Field("", max_length=6000)
    widgets: list[Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,100}$")]] = Field(default_factory=list, max_length=30)
    tasks: list[Key] = Field(default_factory=list, max_length=100)


class Runbook(Strict):
    id: Key
    steps: str = Field("", max_length=10000)
    commands: str = Field("", max_length=5000)
    links: list[Annotated[str, Field(max_length=1000, pattern=r"^https?://[^\s]+$")]] = Field(default_factory=list, max_length=20)


class Companion(Revision):
    delay: int = Field(0, ge=0, le=86400)
    hold: int = Field(0, ge=0, le=86400)
    maintenance: dict[Key, int] = Field(default_factory=dict, max_length=150)
    reserve: int = Field(120, ge=60, le=360)
    compact_empty: bool = True
    group_metrics: bool = False
    smart_rail: bool = False
    runbooks: list[Runbook] = Field(default_factory=list, max_length=100)
    spaces: list[LinkSpace] = Field(default_factory=list, max_length=500)
    order: list[Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,100}$")]] = Field(default_factory=list, max_length=150)
    history: list[TileChange] = Field(default_factory=list, max_length=40)
    auto_fit: bool = False
    tiles: list[TileView] = Field(default_factory=list, max_length=150)
    edges: list[Dependency] = Field(default_factory=list, max_length=250)
    marks: list[Moment] = Field(default_factory=list, max_length=1000)
    tray: list[Key] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def valid(self):
        for values in (
            [r.id for r in self.runbooks], [r.id for r in self.spaces],
            self.order, [t.id for t in self.tiles], [m.id for m in self.marks],
            [(e.source, e.target) for e in self.edges], self.tray,
        ):
            if len(values) != len(set(values)):
                raise ValueError("중복된 항목입니다.")
        if any(e.source == e.target for e in self.edges):
            raise ValueError("다른 서비스를 선택하세요.")
        return self


def record_views(previous, current, at):
    old = Companion.model_validate(previous)
    before = {t.id: t for t in old.tiles}
    after = {t.id: t for t in current.tiles}
    changes = [
        TileChange(at=at, id=k, before=before.get(k), after=after.get(k))
        for k in sorted(before.keys() | after.keys())
        if before.get(k) != after.get(k)
    ]
    current.history = (old.history + changes)[-40:]


register_book("companion", Companion)
register_book("music-shelf", MusicShelf)
register_book("limits-ledger", Limits)




class ViewMode(Strict):
    trigger: Literal["", "music", "failure", "meeting"] = ""
    service: Ref = ""
    id: Key
    name: Name
    tiles: list[TileView] = Field(default_factory=list, max_length=150)
    layout: list[BookmarkTile] = Field(default_factory=list, max_length=150)
    order: list[Key] = Field(default_factory=list, max_length=150)
    start: str = Field("", pattern=r"^(([01]\d|2[0-3]):[0-5]\d)?$")
    end: str = Field("", pattern=r"^(([01]\d|2[0-3]):[0-5]\d)?$")
    days: list[int] = Field(default_factory=list, max_length=7)
    app: Ref = ""

    @model_validator(mode="after")
    def check(self):
        if bool(self.start) != bool(self.end) or any(day not in range(7) for day in self.days):
            raise ValueError("요일과 시간을 확인하세요.")
        if len({t.id for t in self.tiles}) != len(self.tiles) or len({t.i for t in self.layout}) != len(self.layout):
            raise ValueError("중복된 위젯입니다.")
        return self


class SmartRoute(Strict):
    id: Key
    local: str = Field(max_length=1800, pattern=r"^https?://[^\s]+$")
    host: Text = ""
    service: Ref = ""

    @model_validator(mode="after")
    def valid_route(self):
        from urllib.parse import urlsplit

        url = urlsplit(self.local)
        if not url.hostname or url.username is not None or url.password is not None or "\\" in self.local:
            raise ValueError("인증 정보 없는 주소를 사용하세요.")
        return self


Unit = Literal["", "B", "KB", "MB", "GB", "TB", "KiB", "MiB", "GiB", "TiB", "ms", "s", "min", "h"]


class Sensor(Strict):
    source_unit: Unit = ""
    convert: Unit = ""

    @model_validator(mode="after")
    def valid_units(self):
        times = {"ms", "s", "min", "h"}
        if self.convert and (not self.source_unit or (self.convert in times) != (self.source_unit in times)):
            raise ValueError("같은 종류의 단위를 선택하세요.")
        return self

    server: Ref = ""
    field: Text


class Formula(Strict):
    accent: Accent = ""
    graph: bool = True
    id: Key
    name: Name
    first: Sensor
    second: Sensor | None = None
    operator: Literal["value", "+", "-", "*", "/", "%"] = "value"
    unit: Text = ""
    threshold: float | None = Field(None, allow_inf_nan=False)
    below: bool = False


class Handoff(Strict):
    at: int = Field(ge=0)
    tab: Ref = ""
    view: Literal["today", "widgets", "tools", "bookmarks"]
    app: Ref = ""
    day: Text = ""
    server: Ref = ""
    at_metric: int = Field(0, ge=0)
    query: Text = ""
    song: Song | None = None
    offset: int = Field(0, ge=0, le=604800)


class NotificationPolicy(Strict):
    id: Key
    importance: Literal["normal", "urgent", "mute"] = "normal"
    minimum: int = Field(1, ge=1, le=99)
    group: bool = False


class WorkModes(Revision):
    policies: list[NotificationPolicy] = Field(default_factory=list, max_length=200)
    modes: list[ViewMode] = Field(default_factory=list, max_length=20)
    routes: list[SmartRoute] = Field(default_factory=list, max_length=500)
    formulas: list[Formula] = Field(default_factory=list, max_length=60)
    handoff: Handoff | None = None
    group: bool = False
    show_metrics: bool = False
    read: list[Key] = Field(default_factory=list, max_length=600)
    archived: list[Key] = Field(default_factory=list, max_length=600)

    @model_validator(mode="after")
    def check_ids(self):
        for values in (self.policies, self.modes, self.routes, self.formulas):
            if len({r.id for r in values}) != len(values):
                raise ValueError("중복된 설정입니다.")
        return self


register_book("work-modes", WorkModes)
