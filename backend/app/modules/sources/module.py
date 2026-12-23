import re
from dataclasses import replace
from typing import ClassVar
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import Field, model_validator

from app.api.dependencies import require_user
from app.core.security import cipher
from app.db.models import User
from app.db.session import SessionLocal
from app.integrations.readings import Connection, service, slots
from app.integrations.store import IntegrationStore
from app.integrations.transport import Client
from app.modules.base import Widget
from .adapters import ADAPTERS
from .dav import router as calendars

NAMES = dict(
    otelcollector="OpenTelemetry Collector",
    tubearchivist="Tube Archivist",
    koel="Koel",
    octoprint="OctoPrint",
    lubelogger="LubeLogger",
    wger="wger",
    tandoor="Tandoor Recipes",
    transit="GTFS Realtime",
    station="개인 기상 관측소",
    healthchecks="Healthchecks",
    rabbitmq="RabbitMQ",
    kafka="Apache Kafka",
    clickhouse="ClickHouse",
    meilisearch="Meilisearch",
    opencost="OpenCost",
    velero="Velero",
    rollouts="Argo Rollouts",
    airflow="Apache Airflow",
    stirlingpdf="Stirling PDF",
    joplin="Joplin",
    booklore="BookLore",
    hedgedoc="HedgeDoc",
    grist="Grist",
    documenso="Documenso",
    readeck="Readeck",
    zotero="Zotero",
    kiwix="Kiwix",
    miniflux="Miniflux",
    nginxpm="Nginx Proxy Manager",
    caddy="Caddy",
    haproxy="HAProxy",
    scrutiny="Scrutiny",
    librenms="LibreNMS",
    observium="Observium",
    fortigate="FortiGate",
    protect="UniFi Protect",
    adguarddns="AdGuard DNS",
    ghactions="GitHub Actions",
    teamcity="TeamCity",
    buildkite="Buildkite",
    seaweed="SeaweedFS",
    garage="Garage",
    gluster="GlusterFS",
    bazarr="Bazarr",
    overseerr="Overseerr",
    tunarr="Tunarr",
    ntfy="ntfy",
    gotify="Gotify",
    apprise="Apprise",
    homey="Homey",
    domoticz="Domoticz",
    scrypted="Scrypted",
    mapped="커스텀 API 제작기",
    lxd="LXD · LXC",
    mcp="MCP",
    openbao="OpenBao",
    pdm="Proxmox Datacenter Manager",
    zerotier="ZeroTier Central",
    tempo="Grafana Tempo",
    openobserve="OpenObserve",
    gatus="Gatus",
    nexus="Nexus Repository",
    dependencytrack="Dependency-Track",
    musicassistant="Music Assistant",
    lidarr="Lidarr",
    readarr="Readarr",
    immichkiosk="Immich Kiosk",
    karakeep="Karakeep",
    tuya="Tuya Cloud",
    smartthings="SmartThings",
    iobroker="ioBroker",
    deconz="deCONZ",
    cockpit="Cockpit",
    webmin="Webmin",
    casaos="CasaOS",
    cosmos="Cosmos Cloud",
    harvester="Harvester",
    alloy="Grafana Alloy",
    victorialogs="VictoriaLogs",
    signoz="SigNoz",
    woodpecker="Woodpecker CI",
    drone="Drone CI",
    runners="GitLab Runner",
    restic="Restic",
    kopia="Kopia",
    borg="BorgBackup",
    tautulli="Tautulli",
    ersatztv="ErsatzTV",
    kanboard="Kanboard",
    plane="Plane",
    firefly="Firefly III",
    homebridge="Homebridge",
    openhab="openHAB",
    shelly="Shelly",
    phpipam="phpIPAM", nocodb="NocoDB",
    netbird="NetBird",
    cnpg="CloudNativePG",
    searxng="SearXNG",
    keycloak="Keycloak",
    changedetection="changedetection.io",
    wakapi="Wakapi",
    guacamole="Guacamole",
    netbox="NetBox",
    headscale="Headscale",
    coolify="Coolify",
    dokploy="Dokploy",
    komodo="Komodo",
    omv="OpenMediaVault",
    checkmk="Checkmk",
    seafile="Seafile",
    photoprism="PhotoPrism",
    grocy="Grocy",
    pfsense="pfSense REST API v2",
    omada="Omada",

    vcenter="VMware vCenter",
    incus="Incus",
    xcp="XCP-ng · Xen Orchestra",
    unraid="Unraid",
    synology="Synology DSM",
    qnap="QNAP",
    zabbix="Zabbix",
    sonar="SonarQube",
    sentry="Sentry",
    bookstack="BookStack",
    outline="Outline",
    esphome="ESPHome",
    nodered="Node-RED",
    imap="IMAP 메일",
    jenkins="Jenkins",
    flux="Flux CD",
    longhorn="Longhorn",
    ceph="Ceph",
    openwrt="OpenWrt",
    mikrotik="MikroTik",
    mosquitto="Mosquitto",
    zigbee="Zigbee2MQTT",
    wazuh="Wazuh",
    crowdsec="CrowdSec",
    backrest="Backrest",
    duplicati="Duplicati",
    jdownloader="JDownloader",
    transmission="Transmission",
    prowlarr="Prowlarr",
    komga="Komga",
    calibre="Calibre-Web",
    talk="Nextcloud Talk",
    forgeactions="Forgejo Actions",
    n8n="n8n",
    openai="OpenAI",
    gemini="Gemini",
    claude="Claude",
    alertmanager="Alertmanager",
    victoria="VictoriaMetrics",
    influxdb="InfluxDB",
    opensearch="OpenSearch",
    jaeger="Jaeger",
    beszel="Beszel",
    tailscale="Tailscale",
    wireguard="WireGuard",
    cloudtunnel="Cloudflare Tunnel",
    technitium="Technitium DNS",
    harbor="Harbor",
    renovate="Renovate",
    audiobookshelf="Audiobookshelf",
    kavita="Kavita",
    homebox="Homebox",
    actual="Actual Budget",
    linkwarden="Linkwarden",
    freshrss="FreshRSS",
    vikunja="Vikunja",
    matrix="Matrix",
    jellyseerr="Jellyseerr",
    plex="Plex",
    navidrome="Navidrome",
    minio="MinIO / S3",
    webdav="WebDAV",
    redis="Redis",
    postgresql="PostgreSQL",
    gitea="Gitea / Forgejo",
    frigate="Frigate",
    speedtest="Speedtest Tracker",
    mealie="Mealie",
    ollama="Ollama",
    openwebui="Open WebUI",
    traefik="Traefik",
    glances="Glances",
    netdata="Netdata",
    syncthing="Syncthing",
    nextcloud="Nextcloud",
    paperless="Paperless-ngx",
    nut="NUT",
    opnsense="OPNsense",
    pihole="Pi-hole",
    radarr="Radarr",
    sonarr="Sonarr",
    argoworkflows="Argo Workflows",
    authentik="Authentik",
    caldav="CalDAV",
    docker="Docker",
    portainer="Portainer",
    kubernetes="Kubernetes",
    argocd="Argo CD",
    truenas="TrueNAS",
    homeassistant="Home Assistant",
    cloudflare="Cloudflare",
    github="GitHub",
    gitlab="GitLab",
    immich="Immich",
    qbittorrent="qBittorrent",
    vaultwarden="Vaultwarden",
    pbs="Proxmox Backup Server",
    grafana="Grafana",
    loki="Loki",
    unifi="UniFi",
    certificate="TLS 인증서",
    jsonapi="JSON API",
)
OPTIONAL = {"otelcollector","searxng","guacamole","transit","station","kafka","opencost","stirlingpdf","caddy","haproxy","scrutiny","ghactions","seaweed","gluster","tunarr","ntfy","apprise","domoticz","scrypted","mapped","lxd","tempo","gatus","immichkiosk","iobroker","cockpit","webmin","alloy","victorialogs","restic","kopia","borg","ersatztv","shelly","esphome","nodered","longhorn","backrest","jdownloader","alertmanager","victoria","jaeger","wireguard","renovate","frigate","traefik","ollama","glances","netdata","github", "gitlab", "docker", "jsonapi", "loki", "grafana"}
PATTERNS = {

    "phpipam":r"[A-Za-z0-9_-]{1,60}/[1-9][0-9]{0,10}",
    "nocodb":r"[A-Za-z0-9_-]{1,100}(?:/[^/\x00-\x1f]{1,80})?",
    "lubelogger": "[1-9][0-9]{0,8}",
    "wger": "[1-9][0-9]{0,10}",
    "tandoor": "[A-Za-z0-9+_./-]{1,60}",
    "transit": "[a-zA-Z0-9_.:-]{1,64}/[0-9]{1,3}/[A-Za-z0-9_+./-]{1,48}",
    "rabbitmq": "[a-zA-Z0-9@._+-]{1,90}",
    "clickhouse": "[a-zA-Z0-9@._+-]{1,90}",
    "velero": "[a-z0-9-]{1,63}",
    "rollouts": "[a-z0-9-]{1,63}",
    "airflow": "[a-zA-Z0-9._-]{1,150}",
    "joplin": "[a-fA-F0-9]{32}",
    "booklore": "[a-zA-Z0-9@._+-]{1,96}",
    "hedgedoc": "[a-zA-Z0-9_-]{1,100}",
    "grist": "[a-zA-Z0-9_-]{1,120}/[A-Za-z_][a-zA-Z0-9_]{0,100}",
    "zotero": "(?:users|groups)/[1-9][0-9]{0,14}(?:/[A-Z0-9]{8})?",
    "observium": r"[\w.@+-]+",
    "ghactions": r"[\w.-]+/[\w.-]+",
    "buildkite": r"[\w-]+",
    "ntfy": r"[\w-]{1,64}",
    "mapped": r"(?:bearer|key)\|[\w.-]+(?:\|[\w.-]+){0,5}",
    "openbao": r"[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_.-]+){1,12}",
    "pdm": r"[\w.@-]+![\w.-]+",
    "zerotier": r"[a-fA-F0-9]{16}",
    "openobserve": r"[\w.-]+/[\w.+@-]+",
    "nexus": r"[\w.+@-]+",
    "tuya": r"[\w-]+/[\w-]+",
    "iobroker": r"[\w-]+(?:\.[\w-]+)*",
    "plane":r"[\w-]+",
    **{k:r"[\w-]+\.json" for k in ("restic","borg","kopia")},







    "sonar":r"[a-zA-Z0-9_.:-]+",
    "sentry":r"[a-zA-Z0-9_-]+",




    "imap":r"[a-zA-Z0-9_@.+-]+",
    "checkmk":r"[\w.@-]+",
    "komodo":r"[\w.-]+",
    "omada":r"[\w-]+/[\w-]+",
    "jenkins":r"[\w.@-]+",
    "flux":r"[a-z0-9-]+",
    "mikrotik":r"[\w.@-]+",
    "mosquitto":r"[\w.@-]+/[\w .:-]+(?:/[\w .:-]+)*",
    "zigbee":r"[\w.@-]+/[\w.:-]+/[\w .:-]+",
    "transmission":r"[\w.@-]+",
    "komga":r"[\w.@+-]+",
    "calibre":r"[\w.@-]+",
    "talk":r"[\w.@+-]+",
    "forgeactions":r"[\w.-]+/[\w.-]+",

    "victoria":r"[^\x00-\x1f]{1,240}",
    "influxdb":r"[\w .-]+(?:/[\w .-]+){3}",
    "opensearch":r"[\w.@-]+/[\w.*-]+",
    "jaeger":r"[\w.:-]+",
    "tailscale":r"[\w.@-]+",
    "cloudtunnel":r"[\w-]+",
    "harbor":r"[\w.$+@-]+/[\w.-]+",
    "renovate":r"[\w.-]+/[\w.-]+",
    "audiobookshelf":r"[\w-]+",
    "actual":r"[\w-]+",
    "linkwarden":r"[1-9]\d{0,11}",
    "vikunja":r"[1-9]\d{0,11}",

    "navidrome": r"[^:\x00-\x1f]*",
    "minio": r"[\w+.=-]{1,128}/[\w-]{1,45}(?:/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9])?",
    "redis": r"[\w.@-]{1,100}",
    "postgresql": r"[\w.@-]{1,63}/[\w.-]{1,63}",
    "webdav": r"[^:\x00-\x1f]+",
    "gitea": r"[\w.-]+/[\w.-]+",
    "nut": r"[\w.-]{1,60}",
    "nextcloud": r"[\w.@+-]{1,128}",
    "caldav": r"[^:\x00-\x1f]+",
    "opnsense": r"[\w.+/-]+=*",
    "argoworkflows": r"[a-z0-9-]{1,63}",
    "syncthing": r"[\w.-]{0,128}",
    "grafana": r"[a-zA-Z0-9_-]{1,40}(?:/[1-9][0-9]{0,9})?",
    "loki": r'\{[^{}\x00-\x1f]+\}[^\x00-\x1f]*',
    "unifi": r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}",
    "portainer": r"[1-9][0-9]{0,8}",
    "truenas": "rpc|rest",

    "cnpg": r"[a-z0-9][a-z0-9-]{0,62}",

    "keycloak": r"[a-zA-Z0-9_.-]{1,100}",


    "guacamole": r"[a-zA-Z0-9_-]{1,60}/[a-zA-Z0-9_-]{1,80}",
    "kubernetes": r"[a-z0-9-]{0,63}",
    "homeassistant": r"(?:[a-z0-9_]+\.[a-z0-9_]+)?",
    "cloudflare": r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)?",
    "github": r"[\w.-]+/[\w.-]+",
    "gitlab": r"[\w.-]+(?:/[\w.-]+)*",
    "qbittorrent": r"[^\x00-\x1f]+",
    "pbs": r"[\w.-]+@[\w.-]+![\w.-]+",
    "jsonapi": r"[\w-]+(?:\.[\w-]+){0,15}",
}


class Source(Connection):
    provider: ClassVar[str]
    scope: str = Field("", max_length=240)
    bearer: bool = False
    manage: bool = Field(False,exclude_if=lambda v:not v)

    @model_validator(mode="after")
    def check(self):
        if not re.fullmatch(PATTERNS.get(self.provider, ""), self.scope) or set(self.scope.split("/")) & {
            ".",
            "..",
        }:
            raise ValueError("invalid selector")
        origins={"openai":"https://api.openai.com","gemini":"https://generativelanguage.googleapis.com","claude":"https://api.anthropic.com"}
        if self.provider in ("tandoor","transit"):
            from zoneinfo import ZoneInfo,ZoneInfoNotFoundError
            try:
                ZoneInfo(self.scope.split("/",2)[-1] if self.provider=="transit" else self.scope)
            except (ValueError,ZoneInfoNotFoundError):
                raise ValueError("invalid timezone") from None
        if self.provider == "tuya" and str(self.base_url).rstrip("/") not in {
            "https://openapi." + domain for domain in ("tuyaus.com", "tuyaeu.com", "tuyacn.com", "tuyain.com", "tuyasin.com")
        } | {"https://openapi-ueaz.tuyaus.com","https://openapi-weaz.tuyaeu.com"}:
            raise ValueError("invalid Tuya region")
        if self.provider in origins and (str(self.base_url).rstrip("/") != origins[self.provider] or self.allow_private):
            raise ValueError("use the official endpoint")
        if self.provider == "imap" and (self.base_url.scheme!="https" or self.base_url.port != 993 or self.base_url.path != "/"):
            raise ValueError("IMAPS requires port 993")
        if self.provider in ("mosquitto","zigbee") and (not self.allow_private or self.base_url.port!=(8883 if self.base_url.scheme=="https" else 1883) or self.base_url.path!="/"):
            raise ValueError("internal broker required")
        if self.manage and self.provider not in ("argocd","kubernetes","docker","portainer","jenkins","zigbee","transmission","immich","webdav","minio","imap","karakeep","homeassistant","stirlingpdf","openwebui","mcp"):
            raise ValueError("unsupported control")
        if self.provider in ("postgresql","redis") and (not self.allow_private or self.base_url.path not in ("/", "") or self.base_url.port != {"postgresql":5432,"redis":6379}[self.provider]):
            raise ValueError("invalid database endpoint")
        if self.provider not in OPTIONAL and self.bearer:
            raise ValueError("invalid authorization")
        if (self.provider in {"certificate", "navidrome"} or (self.provider == "truenas" and self.scope == "rpc")) and self.base_url.scheme != "https":
            raise ValueError("TLS required")
        return self

    def authenticated(self):
        return self.bearer if self.provider in OPTIONAL else self.provider not in ("hedgedoc","kiwix","vaultwarden", "certificate","nut")


def build(key, name):
    class Settings(Source):
        provider = key

    def collect(client, config, options):
        return ADAPTERS[key](client, dict(config, platform=key), options)

    return service(
        key,
        name,
        Settings,
        collect,
        (Widget(key + ".summary", name + " 현황", requires_integration=True, size=(5, 4)),),
        identity=("bearer",) if key=="jsonapi" else ("scope",),
        position=79,
    )


def definitions_for(names,adapters):
    from .adapters import FIELDS
    missing=set(names)-(set(adapters)&set(FIELDS))
    if missing:
        raise ValueError(f"Missing provider adapters or fields: {sorted(missing)}")
    return [build(key,name) for key,name in names.items()]

definitions = definitions_for(NAMES,ADAPTERS)
photos = APIRouter(prefix="/api/integrations/immich")


@photos.get("/{key}/thumbnail/{asset}")
def thumbnail(key: str, asset: UUID, user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = IntegrationStore("immich").owned(db, key, user)
        if not row.config["enabled"] or not any(
            str(asset) in entry.get("data", {}).get("photos", []) for entry in row.result.values()
        ):
            raise HTTPException(404, "사진을 찾지 못했습니다.")
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "잠시 후 다시 시도하세요.")
    try:
        token = cipher().decrypt(row.token_encrypted.encode()).decode()
        raw = Client(row.config, token).exchange(
            "/api/assets/" + str(asset) + "/thumbnail",
            headers={"x-api-key": token},
            query={"size": "thumbnail"},
            mode="image",
        )
        return Response(raw, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})
    except Exception:
        raise HTTPException(502, "미리보기를 불러오지 못했습니다.") from None
    finally:
        slots.release()


definitions = [replace(m, routers=(*m.routers, photos if m.id=="immich" else calendars)) if m.id in ("immich","caldav") else m for m in definitions]
