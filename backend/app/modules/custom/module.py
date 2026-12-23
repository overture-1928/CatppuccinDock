"""User-designed cards store presentation and references, never connection credentials."""

from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.base import Module, Options, Widget
from .free import FreeDesign
from app.modules.personal.records import FORMATS
from app.modules.sources.adapters import FIELDS as EXTRA


INTEGRATIONS = {
    **EXTRA,
    "proxmox": {
        "cpu",
        "memory",
        "storage",
        "nodes",
        "vm",
        "lxc",
        "name",
        "nodes_offline",
        "vm_offline",
        "lxc_offline",
        "nodes_first",
        "vm_first",
        "lxc_first",
    },
    "adguard": {"queries", "blocked", "ratio", "latency"},
    "kuma": {"up", "down", "total", "uptime", "maintenance", "pending", "unknown", "issue"},
    "jellyfin": {"movies", "series", "episodes", "music", "playing", "sessions", "paused", "transcoding"},
    "prometheus": {"query"},
}
# Use the native widget for both module/role checks and the source list.
WIDGETS = {
    "status": "monitoring.status",
    "metric": "monitoring.metric",
    "proxy": "proxy.changes",
    "weather": "weather.current",
    "app": "personal.app",
    "clock": "personal.clock",
    "countdown": "personal.countdown",
}
FIELDS = {
    **INTEGRATIONS,
    "status": {"up", "down", "pending", "total", "ratio"},
    "metric": {"value", "name", "time", "state"},
    "proxy": {"changes", "added", "removed", "changed", "time", "state"},
    "weather": {"temperature", "location", "observed"},
    "clock": {"time", "seconds", "date", "city", "offset"},
    "countdown": {"distance", "date", "now"},
}
TEXT_FIELDS = {
    "cidr",
    "ci",
    "last",
    "location",
    "observed",
    "time",
    "name",
    "state",
    "issue",
    "nodes_first",
    "vm_first",
    "lxc_first",
}


class RowSource(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    side: Literal["left","right"]
    path: str = Field(max_length=80)
    key: str = Field(max_length=80)
    unit: str = Field("",max_length=20)


class Collection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    title: str = Field("name",max_length=80)
    fields: str = Field("status, value",max_length=400)
    where: str = Field("",max_length=80)
    equals: str = Field("",max_length=200)
    levels: str = Field("",max_length=240)
    layout: Literal["table","cards"] = "cards"
    columns: int = Field(2,ge=1,le=4)
    limit: int = Field(6,ge=1,le=50)


class Presentation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    columns: int = Field(2, ge=1, le=3)
    size: int = Field(16, ge=11, le=32)
    gap: int = Field(6, ge=0, le=24)
    padding: int = Field(5, ge=0, le=24)
    border: bool = False
    legend: bool = True
    font: Literal["inherit", "monospace", "serif"] = "inherit"


class Example(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    name: str = Field(min_length=1, max_length=60)
    mode: Literal["normal", "empty", "long", "unit", "late", "error"]
    inputs: list[float | None] = Field(max_length=6)
    output: str = Field(max_length=3000)


class Definition(BaseModel):
    model_config = ConfigDict(extra="forbid",strict=True)
    key: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    name: str = Field(min_length=1,max_length=48)
    owner: str = Field(min_length=1,max_length=48)


class Measure(BaseModel):
    model_config = ConfigDict(extra="forbid",strict=True)
    widget: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    key: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    group: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    slot: int = Field(ge=0,le=5)


class Block(BaseModel):
    definition: Definition | None = Field(None, exclude_if=lambda x:x is None)
    measure: Measure | None = Field(None, exclude_if=lambda x:x is None)
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    kind: Literal[
        *tuple(EXTRA),
        "vcenter",
        "incus",
        "xcp",
        "unraid",
        "synology",
        "qnap",
        "zabbix",
        "sonar",
        "sentry",
        "bookstack",
        "outline",
        "esphome",
        "nodered",
        "imap",
        "jenkins",
        "flux",
        "longhorn",
        "ceph",
        "openwrt",
        "mikrotik",
        "mosquitto",
        "zigbee",
        "wazuh",
        "crowdsec",
        "backrest",
        "duplicati",
        "jdownloader",
        "transmission",
        "prowlarr",
        "komga",
        "calibre",
        "talk",
        "forgeactions",
        "n8n",
        "openai",
        "gemini",
        "claude",
        "alertmanager",
        "victoria",
        "influxdb",
        "opensearch",
        "jaeger",
        "beszel",
        "tailscale",
        "wireguard",
        "cloudtunnel",
        "technitium",
        "harbor",
        "renovate",
        "audiobookshelf",
        "kavita",
        "homebox",
        "actual",
        "linkwarden",
        "freshrss",
        "vikunja",
        "matrix",
        "text",
        "number",
        "app",
        "proxmox",
        "prometheus",
        "adguard",
        "jellyfin",
        "kuma",
        "status",
        "metric",
        "weather",
        "proxy",
        "clock",
        "countdown",
        "docker",
        "portainer",
        "kubernetes",
        "argocd",
        "truenas",
        "homeassistant",
        "cloudflare",
        "github",
        "gitlab",
        "immich",
        "qbittorrent",
        "vaultwarden",
        "pbs",
        "glances",
        "netdata",
        "syncthing",
        "nextcloud",
        "paperless",
        "nut",
        "opnsense",
        "pihole",
        "radarr",
        "sonarr",
        "jellyseerr",
        "plex",
        "navidrome",
        "minio",
        "webdav",
        "redis",
        "postgresql",
        "gitea",
        "frigate",
        "speedtest",
        "mealie",
        "ollama",
        "openwebui",
        "traefik",
        "argoworkflows",
        "authentik",
        "caldav",
        "grafana",
        "loki",
        "unifi",
        "certificate",
        "jsonapi",
        "openbao",
        "mcp",
        "formula",
    ]
    extract: RowSource | None = Field(None, exclude_if=lambda x:x is None)
    visible: Literal["both", "summary", "detail"] = Field("both", exclude_if=lambda x: x=="both")
    alarm_only: bool = Field(False, exclude_if=lambda x:not x)
    responsive: bool = Field(False, exclude_if=lambda x:not x)
    diagnosis: str = Field("", max_length=200, exclude_if=lambda x:not x)
    label: str = Field(min_length=1, max_length=40, pattern=r"^[^\x00-\x1f]+$")
    color: Literal["mauve", "blue", "teal", "green", "peach", "red", "yellow", "lavender"] = "mauve"
    icon: Literal["","cpu","cloud","star","clock","disk","memory","energy","chart","heart","note","server"] = Field("", exclude_if=lambda v:not v)
    page: str = Field("", max_length=32, exclude_if=lambda x:not x)
    jump: str = Field("", max_length=32, exclude_if=lambda x:not x)
    action: Literal["","refresh","play","macro","service","ai","bookmark"] = Field("", exclude_if=lambda x:not x)
    target: str = Field("", max_length=160, exclude_if=lambda x:not x)
    querySource: str = Field("",pattern=r"^[a-zA-Z0-9_-]{0,48}$",exclude_if=lambda x:not x)
    format: Literal["","table","image","query"] = Field("", exclude_if=lambda x:not x)
    image: str = Field("", max_length=42000, pattern=r"^[A-Za-z0-9+/]*={0,2}$", exclude_if=lambda x:not x)
    warningIcon: Literal["","cpu","cloud","star","clock","disk","memory","energy","chart","heart","note","server"] = Field("", exclude_if=lambda x:not x)
    divider: bool = Field(False,exclude_if=lambda v:not v)
    wide: bool = False
    span: int = Field(1, ge=1, le=6)
    rows: int = Field(1, ge=1, le=4)
    field: str = Field("", max_length=32)
    server: str = Field("", max_length=36)
    content: str = Field("", max_length=2000)
    view: Literal["status", "name", "description", "count", "updated"] = Field(
        "status", exclude_if=lambda value: value == "status"
    )
    threshold: float = Field(0, ge=-1e12, le=1e12, exclude_if=lambda x: x == 0)
    conditional: bool = Field(False, exclude_if=lambda x: not x)
    comparison: Literal["above", "below"] = Field("above", exclude_if=lambda x: x == "above")
    warning: Literal["red", "peach", "yellow", "green", "blue", "teal", "mauve", "lavender"] = Field(
        "red", exclude_if=lambda x: x == "red"
    )
    amount: float = Field(0, ge=-1e12, le=1e12)
    display: Literal["number", "bar", "trend"] = "number"
    maximum: float = Field(100, gt=0, le=1e12)
    decimals: int = Field(0, ge=0, le=5)
    unit: str = Field("", max_length=16, pattern=r"^[^\x00-\x1f]*$")

    @model_validator(mode="after")
    def check(self):
        from app.modules.personal.module import AppShortcut, Countdown, WorldClock

        if self.format and self.kind!="text":raise ValueError("text format")
        if self.image:
            import base64
            if self.format!="image" or not base64.b64decode(self.image,validate=True).startswith(b"\xff\xd8\xff"):raise ValueError("JPEG required")
        if not self.label.strip():
            raise ValueError("missing label")
        if self.kind not in INTEGRATIONS and self.kind not in ("metric", "proxy") and self.server:
            raise ValueError("unexpected source")
        if self.kind == "app":
            AppShortcut(target_app=self.field)
            if self.view in ("count", "updated") and self.field not in FORMATS:
                raise ValueError("this app has no saved records")
        elif self.view != "status" or self.field not in FIELDS.get(self.kind, {""}):
            raise ValueError("invalid metric")
        if self.kind == "text":
            if not self.content.strip() or "\x00" in self.content:
                raise ValueError("invalid text")
        elif self.kind == "prometheus":
            if not self.content.strip() or not self.content.isprintable() or len(self.content) > 1024:
                raise ValueError("invalid expression")
        elif self.kind == "formula":
            from .formula import calculate

            calculate(self.content, [1.0] * 6, validate=True)
        elif self.kind == "clock":
            WorldClock(zone=self.content)
        elif self.kind == "countdown":
            Countdown(target_date=self.content)
        elif self.content:
            raise ValueError("unexpected content")
        if self.display != "number" and (
            self.kind in ("text", "app", "clock", "countdown") or self.field in TEXT_FIELDS
        ):
            raise ValueError("invalid presentation")
        if self.display == "trend" and self.kind == "number":
            raise ValueError("static number has no history")
        return self


class PublicationLink(BaseModel):
    model_config = ConfigDict(extra="forbid",strict=True)
    key: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    version: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")


class DesignRow(BaseModel):
    model_config = ConfigDict(extra="forbid",strict=True)
    kind: str = Field(max_length=48)
    color: str = Field(max_length=24)
    formula: str = Field("", max_length=2000)
    wide: bool
    decimals: int = Field(ge=0,le=12)
    display: str = Field(max_length=16)


class Blueprint(BaseModel):
    model_config = ConfigDict(extra="forbid",strict=True)
    source: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    columns: int = Field(ge=1,le=3)
    summary: Presentation | None = None
    detail: Presentation | None = None
    blocks: list[DesignRow] = Field(min_length=1,max_length=6)


class Canvas(Options):
    free: FreeDesign | None = Field(None,exclude_if=lambda x:x is None)
    publication: PublicationLink | None = Field(None,exclude_if=lambda x:x is None)
    blueprint: Blueprint | None = Field(None,exclude_if=lambda x:x is None)
    collection: Collection | None = Field(None, exclude_if=lambda x:x is None)
    summary: Presentation | None = Field(None, exclude_if=lambda x:x is None)
    detail: Presentation | None = Field(None, exclude_if=lambda x:x is None)
    examples: list[Example] = Field(default_factory=list,max_length=12,exclude_if=lambda x:not x)
    columns: int = Field(2, ge=1, le=3)
    window: Literal["instant", "1h", "6h", "24h"] = "1h"
    blocks: list[Block] = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def dependencies(self):
        from .formula import calculate

        keys = [b.definition.key for b in self.blocks if b.definition]
        if len(set(keys))!=len(keys) or any(b.definition and b.measure for b in self.blocks):
            raise ValueError("공통 지표의 정의와 참조를 확인하세요.")
        sides = [b.extract.side for b in self.blocks if b.extract]
        if self.collection and (sides.count("left") != 1 or sides.count("right") > 1):
            raise ValueError("기준 원본 하나와 결합 원본 최대 하나를 선택하세요.")
        for index, block in enumerate(self.blocks):
            if block.kind == "formula":
                calculate(block.content, [1.0] * index, validate=True)
        return self


def bind(db, user, config, choices, restoring):
    # Avoid importing the registry during module discovery.
    from app.modules.registry import registry

    for block in config["blocks"]:
        kind = block["kind"]
        if kind in INTEGRATIONS:
            module = registry.modules.get(kind)
            lookup = module.connections if module and kind not in registry.disabled else None
        elif kind in WIDGETS:
            widget = registry.allowed(WIDGETS[kind], user)
            if not widget:
                if not restoring:
                    raise HTTPException(422, "사용할 수 없는 위젯 항목입니다.")
                block["server"] = ""
                continue
            lookup = widget.sources
            if not lookup:
                continue
        else:
            continue
        if lookup and lookup not in choices:
            choices[lookup] = lookup(db, user)
        if not lookup or block["server"] not in choices[lookup]:
            if not restoring:
                raise HTTPException(404, "항목마다 사용 가능한 서버 또는 데이터 소스를 선택하세요.")
            block["server"] = ""


definition = Module(
    "custom",
    "내 위젯",
    widgets=(Widget("custom.canvas", "커스텀 위젯 만들기", Canvas, size=(6, 4), bind=bind),),
)
