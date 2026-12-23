from typing import Literal
from urllib.parse import urlsplit
from pydantic import HttpUrl
from pydantic import Field, model_validator
from app.modules.personal.records import Hour
from ..schemas import Strict, Name, Key


class Hotkey(Strict):
    chord: str = Field(pattern=r"^Alt\+(Shift\+)?(Key[A-Z]|Digit[0-9])$")
    action: Literal["widget", "app", "flow", "page", "custom"]
    target: Name


class Quiet(Strict):
    enabled: bool = False
    start: Hour = "22:00"
    end: Hour = "08:00"
    important: bool = True
    batch: Literal[0, 15, 30, 60, 180] = 0
    channels: bool = False


class SiteLink(Strict):
    primary: bool = False
    name: Name
    url: str = Field(min_length=1, max_length=2048, pattern=r"^https?://[^\s\\]+$")

    @model_validator(mode="after")
    def validate_url(self):
        parsed = HttpUrl(self.url.replace("{value}", "entry"))
        if (
            parsed.username is not None
            or parsed.password is not None
            or "{" in urlsplit(self.url).netloc
            or "}" in urlsplit(self.url).netloc
        ):
            raise ValueError("주소와 입력칸의 위치를 확인하세요.")
        return self


class SiteEvent(Strict):
    at: int = Field(gt=0, le=253402300799)
    note: str = Field("", max_length=500)
    task: Key | None = None
    destination: HttpUrl | None = Field(None, max_length=2048)

    @model_validator(mode="after")
    def valid(self):
        url = self.destination
        if not (url or self.note or self.task) or (
            url and (url.username is not None or url.password is not None)
        ):
            raise ValueError("기록할 내용과 주소를 확인하세요.")
        return self


class ReadOnce(Strict):
    since: int = Field(gt=0, le=253402300799)
    until: int = Field(gt=0, le=253402300799)
    condition: Literal["visit", "archive", "manual"]
    state: Literal["waiting", "done", "kept", "note"] = "waiting"


class Response(Strict):
    service: str = Field("", max_length=48)
    problem: str = Field("", max_length=80)
    checked: dict[Name, list[int]] = Field(default_factory=dict, max_length=30)
    category: Literal["action", "answer", "info"]
    task: Key | None = None
    done: bool = False
    note: str = Field("", max_length=300)


NoticeChannel = Literal["discord","ntfy","telegram","browser"]


class Checkpoint(Strict):
    task: Name
    next: Name
    project: str=Field("", max_length=80)
    blocked: str=Field("",max_length=200)
    position: str=Field("",max_length=200)
    app: str=Field("",max_length=64)
    record: str=Field("",max_length=64)
    offset: int=Field(0,ge=0,le=10000000)

class Utility(Strict):
    checkpoint: Checkpoint|None=None
    primary_delay: int = Field(0,ge=0,le=900)
    failover: dict[NoticeChannel,NoticeChannel]=Field(default_factory=dict,max_length=4)
    retry_delay: int = Field(60,ge=10,le=3600)
    equipment: dict[Key,Key] = Field(default_factory=dict,max_length=300)
    chart_rooms: dict[Key, Key] = Field(default_factory=dict, max_length=160)
    responses: dict[Key, Response] = Field(default_factory=dict, max_length=300)
    action_badge: bool = False
    activity: dict[Key, list[SiteEvent]] = Field(default_factory=dict, max_length=500)
    once: dict[Key, ReadOnce] = Field(default_factory=dict, max_length=500)
    sites: dict[Key, list[SiteLink]] = Field(default_factory=dict, max_length=500)
    local_aliases: list[Key] = Field(default_factory=list, max_length=4000)
    keywords: dict[Name, Key] = Field(default_factory=dict, max_length=200)
    calls: dict[Name, Name] = Field(default_factory=dict, max_length=200)
    first_results: dict[Name, Name] = Field(default_factory=dict, max_length=200)
    ranking: dict[Name, Key] = Field(default_factory=dict, max_length=200)
    hotkeys: list[Hotkey] = Field(default_factory=list, max_length=20)
    quiet: Quiet = Field(default_factory=Quiet)
    bus: dict[Key, Name] = Field(default_factory=dict, max_length=160)
    listen: bool = False
    pool: dict[Key, float] = Field(default_factory=dict, max_length=100)
    budget: float = Field(default=0, ge=0, le=1e12)
    auto_bill: bool = False

    @model_validator(mode="after")
    def validate_items(self):
        if sum(map(len, self.activity.values())) > 2000 or any(
            len(rows) > 60 for rows in self.activity.values()
        ):
            raise ValueError("링크별 기록은 60개, 전체 기록은 2,000개까지 저장됩니다.")
        if self.calls.keys() & self.keywords.keys():
            raise ValueError("이미 사용 중인 개인 호출명입니다.")
        if sum(map(len, self.sites.values())) > 1500 or any(
            not 1 <= len(rows) <= 20 for rows in self.sites.values()
        ):
            raise ValueError("북마크당 20개, 전체 1500개까지만 연결하세요.")
        if len({k.chord for k in self.hotkeys}) != len(self.hotkeys) or any(
            not 0 <= v <= 10000 for v in self.pool.values()
        ):
            raise ValueError("단축키 중복 또는 배분 가중치를 확인하세요.")
        return self
