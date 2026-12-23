"""Read-only service summaries. Only selected values cross the server boundary."""

import json
import math
import re
import time
from datetime import datetime, timezone, timedelta
from urllib.parse import quote, urlencode

from app.integrations.transport import ServiceError
from .extended import read_extended
from .additional import collect_extra

from .network import collect_network

from .catalog import collect_catalog
from .platforms import platform

from .homelab import read_home

from .fleet import inspect_source
from .devices import connected
from .extensions import inspect
from .linked import linked_summary

FIELDS = {
    "otelcollector":"accepted sent refused failed",
    "phpipam":"allocated total cidr",
    "nocodb":"records columns total average",
    "tubearchivist": "title left count",
    "koel": "album latest",
    "octoprint": "job progress left",
    "lubelogger": "next distance day",
    "wger": "plan last week",
    "tandoor": "recipe start servings",
    "transit": "route at leave",
    "station": "location temp gap late",
    "healthchecks": "late checks",
    "rabbitmq": "queue backlog rate",
    "kafka": "group lag groups",
    "clickhouse": "table growth size",
    "meilisearch": "waiting failed recent",
    "opencost": "cluster total idle",
    "velero": "miss unknown total",
    "rollouts": "name progress pause",
    "airflow": "dag failed success",
    "stirlingpdf": "status",
    "joplin": "notes latest",
    "booklore": "book target books",
    "hedgedoc": "versions latest",
    "grist": "count match filter",
    "documenso": "pending due",
    "readeck": "unread minutes",
    "zotero": "items notes",
    "kiwix": "books date",
    "miniflux": "unread sources",
    "nginxpm": "hosts enabled ssl",
    "caddy": "servers routes listeners",
    "haproxy": "backends up down",
    "scrutiny": "disks failed hottest wear",
    "librenms": "ports rx tx",
    "observium": "devices up down",
    "fortigate": "interfaces rx tx",
    "protect": "cameras online",
    "adguarddns": "servers devices",
    "ghactions": "runs running failed",
    "teamcity": "builds failed passed",
    "buildkite": "builds running failed",
    "seaweed": "total free used",
    "garage": "nodes online healthy available capacity replicas",
    "gluster": "volumes bricks online",
    "bazarr": "episodes shows",
    "overseerr": "total pending approved",
    "tunarr": "channels groups",
    "ntfy": "messages urgent",
    "gotify": "messages high",
    "apprise": "online latency",
    "homey": "devices available",
    "domoticz": "devices switches",
    "scrypted": "series samples cpu memory",
    "mapped": "a b c d e f",
    "cockpit":"online latency",
    "webmin":"online latency",
    "casaos":"cpu memory",
    "cosmos":"containers running",
    "harvester":"virtual running",
    "alloy":"ready components failed",
    "victorialogs":"lines errors",
    "signoz":"rules firing",
    "woodpecker":"repos active",
    "drone":"repos active",
    "runners":"total online paused",
    "restic":"snapshots age",
    "kopia":"snapshots age",
    "borg":"snapshots age",
    "tautulli":"streams transcoding bandwidth",
    "ersatztv":"channels groups",
    "kanboard":"projects active",
    "plane":"projects archive",
    "firefly":"accounts active currencies",
    "homebridge":"bridges running",
    "openhab":"things online offline",
    "shelly":"power energy switches",
    "netbird":"online peers offline",
    "cnpg":"clusters ready instances replicas",
    "searxng":"engines active",
    "keycloak":"clients active offline",
    "changedetection":"watches unread errors",
    "wakapi":"hours projects",
    "guacamole":"online",
    "netbox":"devices active sites",
    "lxd": "instances running",
    "openbao":"version ttl",
    "mcp":"tools resources",
    "pdm": "resources online",
    "zerotier": "members online allowed",
    "tempo": "traces latency",
    "openobserve": "streams logs",
    "gatus": "endpoints passing failing",
    "nexus": "repos hosted proxy",
    "dependencytrack": "projects active",
    "musicassistant": "players playing",
    "lidarr": "queued errors",
    "readarr": "queued errors",
    "immichkiosk": "ready latency",
    "karakeep": "bookmarks archived stars",
    "tuya": "values switches",
    "smartthings": "devices rooms",
    "iobroker": "value ack",
    "deconz": "lights on reachable",
    "headscale":"nodes online",
    "coolify":"apps running unhealthy",
    "dokploy":"projects apps compose",
    "komodo":"servers up",
    "omv":"disks alerts unknown hottest",
    "checkmk":"hosts disabled",
    "seafile":"libraries size",
    "photoprism":"photos videos albums",
    "grocy":"expired expiring missing",
    "pfsense":"interfaces enabled",
    "omada":"devices online",

    "vcenter":"virtual running memory",
    "incus":"virtual running",
    "xcp":"virtual running",
    "unraid":"disks offline state",
    "synology":"cpu memory",
    "qnap":"cpu memory",
    "zabbix":"problems high",
    "sonar":"bugs coverage ncloc",
    "sentry":"issues events",
    "bookstack":"books pages",
    "outline":"documents",
    "esphome":"devices updates",
    "nodered":"flows nodes disabled",
    "imap":"total unseen",
    "jenkins":"jobs running failed",
    "flux":"total ready drift",
    "longhorn":"volumes degraded size",
    "ceph":"osds up usage",
    "openwrt":"uptime memory load",
    "mikrotik":"ports up rx tx",
    "mosquitto":"received value bytes",
    "zigbee":"on battery temperature linkquality",
    "wazuh":"total active disconnected",
    "crowdsec":"total bans captcha",
    "backrest":"plans repos",
    "duplicati":"total errors completed",
    "jdownloader":"packages progress speed",
    "transmission":"total active speed progress",
    "prowlarr":"total enabled errors",
    "komga":"libraries series",
    "calibre":"books",
    "talk":"rooms unread mentions",
    "forgeactions":"runs failed active",
    "n8n":"total errors active",
    "openai":"models",
    "gemini":"models",
    "claude":"models",
    "alertmanager":"active suppressed silences",
    "victoria":"value series",
    "influxdb":"value samples",
    "opensearch":"total errors",
    "jaeger":"traces spans latency",
    "beszel":"total up cpu memory",
    "tailscale":"devices recent unauthorized",
    "wireguard":"peers recent rx tx",
    "cloudtunnel":"total healthy down",
    "technitium":"queries blocked cached",
    "harbor":"repos images",
    "renovate":"pulls tasks",
    "audiobookshelf":"books duration longest",
    "kavita":"libraries series",
    "homebox":"items quantity shortage",
    "actual":"accounts balance spent",
    "linkwarden":"links starred",
    "freshrss":"feeds unread",
    "vikunja":"tasks open done overdue",
    "matrix":"rooms unread mentions",
    "jellyseerr": "requests pending approved declined",
    "plex": "playing paused libraries",
    "navidrome": "artists albums playing",
    "minio": "buckets objects size partial",
    "webdav": "folders files size",
    "redis": "memory clients ratio evicted",
    "postgresql": "sessions active size commits rollbacks reads slow",
    "gitea": "issues pulls runs failed",
    "frigate": "cameras events fps",
    "speedtest": "down up ping samples",
    "mealie": "recipes plans lists",
    "ollama": "models size",
    "openwebui": "models",
    "traefik": "routers services errors tls",
    "glances": "cpu memory disk network running processes temperature",
    "netdata": "cpu warnings critical alerts",
    "syncthing": "completion connected devices pending",
    "nextcloud": "usage used free files",
    "paperless": "documents inbox",
    "nut": "charge load runtime watts",
    "opnsense": "interfaces received sent errors",
    "pihole": "queries blocked ratio clients",
    "radarr": "total downloaded queued errors",
    "sonarr": "total downloaded queued errors",
    "argoworkflows": "running failed success total",
    "authentik": "users login failed",
    "caldav": "events upcoming",
    "docker": "running stopped total cpu memory",
    "portainer": "running stopped total cpu memory",
    "kubernetes": "ready nodes running pending failed pods",
    "argocd": "synced healthy drift degraded total",
    "truenas": "used free usage disks unhealthy snapshots",
    "homeassistant": "value on unavailable total",
    "cloudflare": "healthy down tunnels requests traffic dns",
    "github": "issues pulls commits ci",
    "gitlab": "issues pulls commits ci",
    "immich": "photos videos used usage",
    "qbittorrent": "progress active total speed upload",
    "vaultwarden": "online latency",
    "pbs": "usage free backups failed last",
    "grafana": "panels queries version",
    "loki": "lines errors warnings streams",
    "unifi": "devices connected offline clients wired wireless",
    "certificate": "days",
    "jsonapi": "value",
}
FIELDS = {k: set(v.split()) for k, v in FIELDS.items()}


def summary(metrics, rows=(), **extra):
    clean = {}
    for key, val in metrics.items():
        if val is None:
            continue
        if isinstance(val, str):
            clean[key] = val[:150]
        elif isinstance(val, (int, float)) and math.isfinite(val) and abs(val) < 1e30:
            clean[key] = float(val)
    if not clean:
        raise ServiceError("조회할 수 있는 값이 없습니다.")
    return {"metrics": clean, "details": [str(v)[:140] for v in rows][:25], **extra}


def optional(fn, errors):
    try:
        return fn()
    except Exception:
        errors.append("일부 값의 조회 권한 또는 API 버전을 확인하세요.")
        return None


def containers(client, conf, options):
    portainer = bool(conf.get("scope"))
    base = "/api/endpoints/" + conf["scope"] + "/docker" if portainer else ""

    def get(path, params):
        kw = (
            {"headers": {"X-API-Key": client.secret}}
            if portainer
            else {"auth": "Bearer " + client.secret if client.secret else None}
        )
        return client.get(base + path, query=params, **kw)

    rows = get("/containers/json", {"all": "1"})
    active = [row for row in rows if row["State"] == "running"]
    metrics = {"running": len(active), "total": len(rows), "stopped": len(rows) - len(active)}
    details = [((row.get("Names") or [row["Id"]])[0]).lstrip("/") + " · " + row["State"] for row in rows[:20]]
    memory, cpu, measured = 0, 0, 0
    for row in active[:5]:
        if time.monotonic() >= client.deadline - 1 or not re.fullmatch("[a-f0-9]{12,64}", row["Id"]):
            break
        stats = optional(lambda: get("/containers/" + row["Id"] + "/stats", {"stream": "false"}), details)
        if not stats:
            break
        memory += stats.get("memory_stats", {}).get("usage", 0)
        measured += 1
        current = stats.get("cpu_stats", {})
        previous = stats.get("precpu_stats", {})
        diff = current.get("system_cpu_usage", 0) - previous.get("system_cpu_usage", 0)
        if diff > 0 and previous.get("system_cpu_usage"):
            cpu += (
                (current["cpu_usage"]["total_usage"] - previous["cpu_usage"]["total_usage"])
                * 100
                * current.get("online_cpus", 1)
                / diff
            )
            metrics["cpu"] = cpu
    if measured:
        metrics["memory"] = memory / 2**20
        details.insert(0, f"리소스 표본 · 실행 중 {len(active)}개 중 {measured}개")
    return summary(metrics, details, _inventory={((r.get("Names") or [r["Id"]])[0]).lstrip("/")[:65]: str(r.get("Image",""))[:100]+" "+str(r.get("ImageID","")).removeprefix("sha256:")[:12] for r in rows[:100]})


def get(client, path, query=None):
    return client.get(path, auth="Bearer " + client.secret if client.secret else None, query=query)


def kubernetes(client, conf, options):
    scope = conf.get("scope")
    nodes = get(client, "/api/v1/nodes")["items"]
    path = "/api/v1/" + ("namespaces/" + scope + "/" if scope else "") + "pods"
    pods = get(client, path, {"limit": 300})
    ready = sum(
        any(c["type"] == "Ready" and c["status"] == "True" for c in r["status"]["conditions"]) for r in nodes
    )
    phases = [r["status"].get("phase", "Unknown") for r in pods["items"]]
    metrics = {k.lower(): phases.count(k) for k in ("Running", "Pending", "Failed")}
    rows = [
        r["metadata"]["name"] + " · " + state for r, state in zip(pods["items"], phases) if state != "Running"
    ]
    if pods.get("metadata", {}).get("continue"):
        rows.insert(0, "처음 300개 Pod 기준")
    return summary(dict(metrics, ready=ready, nodes=len(nodes), pods=len(phases)), rows)


def argo(client, conf, options):
    rows = get(client, "/api/v1/applications").get("items") or []
    sync = [r.get("status", {}).get("sync", {}).get("status", "Unknown") for r in rows]
    health = [r.get("status", {}).get("health", {}).get("status", "Unknown") for r in rows]
    return summary(
        dict(
            total=len(rows),
            synced=sync.count("Synced"),
            drift=sync.count("OutOfSync"),
            healthy=health.count("Healthy"),
            degraded=health.count("Degraded"),
        ),
        [r["metadata"]["name"] + " · " + s + " · " + h for r, s, h in zip(rows, sync, health)],
        _inventory={r["metadata"]["name"][:65]:str(r.get("status",{}).get("sync",{}).get("revision",""))[:65] for r in rows[:100]},
        _deployments={r["metadata"]["name"]: r.get("status", {}).get("operationState", {}).get("finishedAt")
                      for r in rows[:100] if r.get("status", {}).get("operationState", {}).get("phase") == "Succeeded"},
    )


def nas_rpc(client):
    from websockets.sync.client import connect
    from app.services.monitoring import safe_addresses, secure_tls_context

    port = client.url.port or 443
    host = client.url.hostname
    if client.url.scheme != "https":
        raise ServiceError("TrueNAS WebSocket은 HTTPS 주소가 필요합니다.")
    url = "wss://" + client.url.netloc + client.url.path.rstrip("/") + "/api/current"
    try:
        with client.connect(safe_addresses(host, port, client.private), port) as sock:
            with connect(
                url,
                sock=sock,
                ssl=secure_tls_context(),
                proxy=None,
                open_timeout=4,
                close_timeout=1,
                max_size=2097152,
            ) as ws:

                def call(method, params):
                    ws.send(json.dumps(dict(jsonrpc="2.0", id=method, method=method, params=params)))
                    while True:
                        message = json.loads(ws.recv(timeout=max(0.1, client.deadline - time.monotonic())))
                        if message.get("id") == method:
                            if "error" in message:
                                raise ValueError("rpc error")
                            return message["result"]
                        if time.monotonic() > client.deadline:
                            raise TimeoutError()

                if call("auth.login_with_api_key", [client.secret]) is not True:
                    raise ValueError()
                pools = call("pool.query", [])
                disks = call("disk.query", [[], {"count": True}])
                try:
                    snapshots = call("pool.snapshot.query", [[], {"count": True}])
                except ValueError:
                    snapshots = call("zfs.snapshot.query", [[], {"count": True}])
                return pools, disks, snapshots
    except Exception:
        raise ServiceError("TrueNAS API 키, HTTPS 주소와 조회 권한을 확인하세요.") from None


def nas(client, conf, options):
    if conf["scope"] == "rest":
        pools = get(client, "/api/v2.0/pool")
        disks = len(get(client, "/api/v2.0/disk"))
        snapshots = len(get(client, "/api/v2.0/zfs/snapshot"))
    else:
        pools, disks, snapshots = nas_rpc(client)
    used = sum(p.get("allocated") or 0 for p in pools)
    free = sum(p.get("free") or 0 for p in pools)
    return summary(
        dict(
            used=used / 2**30,
            free=free / 2**30,
            usage=100 * used / (used + free) if used + free else None,
            disks=disks,
            unhealthy=sum(p.get("status") != "ONLINE" for p in pools),
            snapshots=snapshots,
        ),
        [p["name"] + " · " + p.get("status", "Unknown") for p in pools],
    )


def home(client, conf, options):
    rows = get(client, "/api/states")
    target = conf["scope"]
    match = next((r for r in rows if r["entity_id"] == target), None)
    if target and not match:
        raise ServiceError("엔티티 ID를 확인하세요.")
    state = match["state"] if match else None
    try:
        state = float(state)
    except (TypeError, ValueError):
        pass
    states = [r["state"] for r in rows]
    metrics = dict(
        on=states.count("on"), unavailable=states.count("unavailable"), total=len(rows), value=state
    )
    return summary(
        metrics,
        [
            r["entity_id"] + " · " + r["state"]
            for r in rows
            if r["entity_id"].startswith(("sensor.", "light.", "switch.", "binary_sensor."))
        ],
        unit=str((match or {}).get("attributes", {}).get("unit_of_measurement", ""))[:16],
    )


def cloudflare(client, conf, options):
    account, _, zone = conf["scope"].partition("/")
    data = get(
        client, "/client/v4/accounts/" + account + "/cfd_tunnel", {"is_deleted": "false", "per_page": 1000}
    )
    rows = data["result"]
    stats = dict(
        healthy=sum(r["status"] == "healthy" for r in rows),
        down=sum(r["status"] == "down" for r in rows),
        tunnels=len(rows),
    )
    details = [r["name"] + " · " + r["status"] for r in rows]
    records = []
    if zone:
        dns = optional(lambda: get(client, "/client/v4/zones/" + zone + "/dns_records", {"per_page": 100}), details)
        if dns is not None:
            stats["dns"] = dns["result_info"]["total_count"]
            # Only expose record names and types. TXT payloads may contain secrets.
            records = [f"{r['type']} · {r['name']}"[:270] for r in dns.get("result", [])[:100]]
        day = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()
        payload = {
            "query": """query Counts($zone: String!, $day: Date!) {
        viewer { zones(filter:{zoneTag:$zone}) { httpRequests1dGroups(limit:1,filter:{date:$day}) { sum { requests bytes } } } } }""",
            "variables": {"zone": zone, "day": day},
        }

        def analytics():
            data = client.exchange(
                "/client/v4/graphql",
                headers={"Content-Type": "application/json"},
                auth="Bearer " + client.secret,
                body=json.dumps(payload).encode(),
            )
            return data["data"]["viewer"]["zones"][0]["httpRequests1dGroups"][0]["sum"]

        result = optional(analytics, details)
        if result:
            stats.update(requests=result["requests"], traffic=result["bytes"] / 2**30)
    return summary(stats, details, records=records)


def git(client, conf, options):
    github = conf["platform"] == "github"
    base = "/repos/" + conf["scope"] if github else "/api/v4/projects/" + quote(conf["scope"], safe="")

    def fetch(path, **params):
        return client.get(
            base + path,
            auth="Bearer " + client.secret if client.secret else None,
            query={"per_page": 100, **params},
            headers={"User-Agent": "CatppuccinDock"},
        )

    details = ["목록별 최근 100개 기준"]
    opened = "open" if github else "opened"
    issues = fetch("/issues", state=opened)
    pulls = fetch("/pulls" if github else "/merge_requests", state=opened)
    commits = fetch("/commits" if github else "/repository/commits")
    if commits:
        details.append(
            "최근 커밋 · " + str((commits[0].get("commit") or commits[0])["message"]).splitlines()[0][:95]
        )

    def ci():
        if github:
            row = fetch("/actions/runs", per_page=1)["workflow_runs"][0]
            return row["conclusion"] or row["status"]
        return fetch("/pipelines", per_page=1)[0]["status"]

    state = optional(ci, details)
    return summary(
        dict(
            issues=sum("pull_request" not in i for i in issues),
            pulls=len(pulls),
            commits=len(commits),
            ci=state,
        ),
        details,
    )


def immich(client, conf, options):
    headers = {"x-api-key": client.secret}
    counts = client.get("/api/server/statistics", headers=headers)
    disk = client.get("/api/server/storage", headers=headers)
    details = []

    def latest():
        return client.exchange(
            "/api/search/metadata",
            headers={**headers, "Content-Type": "application/json"},
            body=b'{"type":"IMAGE","order":"desc","size":6}',
        )["assets"]["items"]

    photos = optional(latest, details) or []
    return summary(
        dict(
            photos=counts["photos"],
            videos=counts["videos"],
            used=disk["diskUseRaw"] / 2**30,
            usage=disk["diskUsagePercentage"],
        ),
        details,
        photos=[p["id"] for p in photos[:6] if re.fullmatch("[0-9a-f-]{36}", p.get("id", ""))],
    )


def torrent(client, conf, options):
    origin = client.url.scheme + "://" + client.url.netloc
    cookie = client.exchange(
        "/api/v2/auth/login",
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Origin": origin,
            "Referer": origin + "/",
        },
        body=urlencode({"username": conf["scope"], "password": client.secret}).encode(),
        mode="login",
    )
    if not re.fullmatch("[A-Za-z0-9_=.-]{1,256}", cookie):
        raise ValueError("bad cookie")
    headers = {"Cookie": "SID=" + cookie, "Referer": origin + "/"}
    try:
        rows = client.get("/api/v2/torrents/info", headers=headers)
    finally:
        try:
            client.exchange("/api/v2/auth/logout", headers=headers, body=b"", mode="empty")
        except Exception:
            pass
    sizes = sum(r["size"] for r in rows)
    return summary(
        dict(
            total=len(rows),
            active=sum(r["dlspeed"] > 0 for r in rows),
            progress=sum(r["progress"] * r["size"] for r in rows) * 100 / sizes if sizes else None,
            speed=sum(r["dlspeed"] for r in rows) / 2**20,
            upload=sum(r["upspeed"] for r in rows) / 2**20,
        ),
        [str(r["name"]) + " · " + str(round(r["progress"] * 100)) + "%" for r in rows[:20]],
    )


def vault(client, conf, options):
    start = time.monotonic()
    result = client.get("/alive")
    if not isinstance(result, str) or not result:
        raise ValueError()
    return summary(dict(online=1, latency=round((time.monotonic() - start) * 1000)), url=conf["base_url"])


def pbs(client, conf, options):
    auth = "PBSAPIToken " + conf["scope"] + ":" + client.secret
    rows = client.get("/api2/json/status/datastore-usage", auth=auth)["data"]
    total = sum(r.get("total") or 0 for r in rows)
    used = sum(r.get("used") or 0 for r in rows)
    details = [r["store"] + " · " + ("오류" if r.get("error") else "정상") for r in rows]

    def tasks():
        return client.get(
            "/api2/json/nodes/localhost/tasks", auth=auth, query={"typefilter": "backup", "limit": 100}
        )["data"]

    recent = optional(tasks, details)
    done = [r["status"] for r in recent or [] if r.get("status")]
    return summary(
        dict(
            usage=100 * used / total if total else None,
            free=(total - used) / 2**30 if total else None,
            running=sum(not r.get("endtime") and not r.get("status") for r in recent or []),
            backups=len(done) if recent is not None else None,
            failed=sum(s != "OK" for s in done) if recent is not None else None,
            last=done[0] if done else None,
        ),
        details, backup=max((r.get("endtime") or 0 for r in recent or [] if r.get("status")),default=None),
    )


def grafana(client, conf, options):
    uid, _, panel = conf["scope"].partition("/")
    doc = get(client, "/api/dashboards/uid/" + uid)["dashboard"]
    panels = []
    pending = list(doc.get("panels") or [])
    while pending:
        row = pending.pop()
        if row.get("type") == "row":
            pending.extend(row.get("panels") or [])
        elif not panel or str(row.get("id")) == panel:
            panels.append(row)
    if panel and not panels:
        raise ServiceError("대시보드에 해당 패널이 없습니다.")
    url = conf["base_url"].rstrip("/") + "/d/" + uid + "/dashboard"
    if panel:
        url += "?viewPanel=" + panel
    return summary(
        dict(panels=len(panels), queries=sum(len(p.get("targets") or []) for p in panels), version=doc.get("version")),
        [doc["title"], *[str(p.get("id")) + " · " + p.get("title", "") for p in reversed(panels)]],
        url=url,
    )


def loki(client, conf, options):
    options = options or {}
    end = options.get("end", time.time_ns())
    payload = get(client, "/loki/api/v1/query_range", dict(
        query=conf["scope"], start=options.get("start",end - 900_000_000_000), end=end, limit=100, direction="backward"
    ))["data"]
    if payload["resultType"] != "streams":
        raise ServiceError("로그 행을 반환하는 LogQL을 입력하세요.")
    rows = sorted(((int(row[0]), row[1]) for stream in payload["result"] for row in stream["values"]),
                  reverse=True)[:100]
    details = []
    for ts, line in rows[:20]:
        if client.secret:
            line = line.replace(client.secret, "***")
        line = re.sub(r'(?i)\b(authorization|bearer|token|password|secret|api[_-]?key)\b["\s:=]+(?:Bearer\s+)?[^\s",]+', r'\1 ***', line)
        details.append(datetime.fromtimestamp(ts / 1e9, timezone.utc).strftime("%H:%M:%S UTC · ") + line)
    return summary(dict(
        lines=len(rows), streams=len(payload["result"]),
        errors=sum(bool(re.search(r"\b(error|fatal|panic|critical)\b", line, re.I)) for _, line in rows),
        warnings=sum(bool(re.search(r"\bwarn(ing)?\b", line, re.I)) for _, line in rows),
    ), details)


def unifi(client, conf, options):
    base = "/v1/sites/" + conf["scope"]
    def page(kind):
        return client.get(base + "/" + kind, headers={"X-API-Key": client.secret}, query={"limit": 200})
    devices = page("devices")
    clients = page("clients")
    rows = devices["data"]
    users = clients["data"]
    details = [str(d.get("name") or d.get("model") or "장비") + " · " + d["state"] for d in rows]
    if len(rows) < devices["totalCount"] or len(users) < clients["totalCount"]:
        details.insert(0, "상태와 접속 방식은 처음 200개 기준입니다.")
    return summary(dict(
        devices=devices["totalCount"], clients=clients["totalCount"],
        connected=sum(d["state"] == "ONLINE" for d in rows),
        offline=sum(d["state"] == "OFFLINE" for d in rows),
        wired=sum(u.get("type") == "WIRED" for u in users),
        wireless=sum(u.get("type") == "WIRELESS" for u in users),
    ), details)


def certificate(client, conf, options):
    import ssl
    cert = client.certificate()
    expires = ssl.cert_time_to_seconds(cert["notAfter"])
    issuer = dict(pair for group in cert.get("issuer", ()) for pair in group).get("commonName")
    return summary(dict(days=math.floor((expires - time.time()) / 86400)),
                   [client.url.hostname, "만료 · " + cert["notAfter"], issuer or "발급자 미표시"])


def jsonapi(client, conf, options):
    from app.integrations.usage import describe
    data = get(client, "")
    client.shape = describe(data,client.secret)
    for key in conf["scope"].split("."):
        data = data[int(key)] if isinstance(data, list) and key.isdigit() else data[key]
    if (
        isinstance(data, (dict, list))
        or data is None
        or (isinstance(data, str) and client.secret and client.secret in data)
    ):
        raise ServiceError("숫자, 문자열 또는 참/거짓 값의 JSON 경로를 지정하세요.")
    return summary({"value": data})




def inventory_summary(c,conf,opts):
    from app.modules.hub.integrations.connector import summary
    return summary(c,conf,opts)


def link_summary(c,conf,opts):
    from app.modules.hub.integrations.endpoints import collect
    data=collect(c,conf["platform"],conf)
    extra={}
    if conf["platform"]=="changedetection":
        extra["changes"]={r["id"]:r["at"] for r in data["items"]}
    return summary(data["metrics"],[v["name"]+" · "+v.get("detail","") for v in data["items"]],**extra)

def unified_summary(c,conf,opts):
    from app.modules.hub.integrations.unified_sources import summary
    return summary(c,conf,opts)


def collector(client,conf,options):
    raw=client.exchange("/metrics",mode="bytes",accept="text/plain",auth="Bearer "+client.secret if client.secret else None)
    totals=dict.fromkeys(("accepted","sent","refused","failed"),0.)
    detail=[]
    import math
    for line in raw.decode().splitlines():
        m=re.match(r"^otelcol_(?:receiver|exporter)_(accepted|sent|refused|send_failed)_(spans|metric_points|log_records)(?:_total)?(?:\{.*\})?\s+([-.0-9eE+]+)",line)
        if m and math.isfinite(value:=float(m[3])):
            totals["failed" if m[1]=="send_failed" else m[1]]+=value
            detail.append(f"{m[2]} · {m[1]} · {value:g}")
    if not detail:
        raise ValueError("Collector metrics")
    return summary(totals,detail)

ADAPTERS = dict(
    otelcollector=collector,
    openbao=unified_summary,
    mcp=unified_summary,
    netbird=link_summary,
    cnpg=link_summary,
    searxng=link_summary,
    keycloak=link_summary,
    changedetection=link_summary,
    wakapi=link_summary,
    guacamole=link_summary,

    phpipam=inventory_summary,
    nocodb=inventory_summary,
    tubearchivist=linked_summary,
    koel=linked_summary,
    octoprint=linked_summary,
    lubelogger=linked_summary,
    wger=linked_summary,
    tandoor=linked_summary,
    transit=linked_summary,
    station=linked_summary,
    healthchecks=linked_summary,
    rabbitmq=linked_summary,
    kafka=linked_summary,
    clickhouse=linked_summary,
    meilisearch=linked_summary,
    opencost=linked_summary,
    velero=linked_summary,
    rollouts=linked_summary,
    airflow=linked_summary,
    stirlingpdf=linked_summary,
    joplin=linked_summary,
    booklore=linked_summary,
    hedgedoc=linked_summary,
    grist=linked_summary,
    documenso=linked_summary,
    readeck=linked_summary,
    zotero=linked_summary,
    kiwix=linked_summary,
    miniflux=linked_summary,
    nginxpm=inspect,
    caddy=inspect,
    haproxy=inspect,
    scrutiny=inspect,
    librenms=inspect,
    observium=inspect,
    fortigate=inspect,
    protect=inspect,
    adguarddns=inspect,
    ghactions=inspect,
    teamcity=inspect,
    buildkite=inspect,
    seaweed=inspect,
    garage=linked_summary,
    gluster=inspect,
    bazarr=inspect,
    overseerr=inspect,
    tunarr=inspect,
    ntfy=inspect,
    gotify=inspect,
    apprise=inspect,
    homey=inspect,
    domoticz=inspect,
    scrypted=inspect,
    mapped=inspect,
    lxd=connected,
    pdm=connected,
    zerotier=connected,
    tempo=connected,
    openobserve=connected,
    gatus=connected,
    nexus=connected,
    dependencytrack=connected,
    musicassistant=connected,
    lidarr=connected,
    readarr=connected,
    immichkiosk=connected,
    karakeep=connected,
    tuya=connected,
    smartthings=connected,
    iobroker=connected,
    deconz=connected,
    cockpit=inspect_source,
    webmin=inspect_source,
    casaos=inspect_source,
    cosmos=inspect_source,
    harvester=inspect_source,
    alloy=inspect_source,
    victorialogs=inspect_source,
    signoz=inspect_source,
    woodpecker=inspect_source,
    drone=inspect_source,
    runners=inspect_source,
    restic=inspect_source,
    kopia=inspect_source,
    borg=inspect_source,
    tautulli=inspect_source,
    ersatztv=inspect_source,
    kanboard=inspect_source,
    plane=inspect_source,
    firefly=inspect_source,
    homebridge=inspect_source,
    openhab=inspect_source,
    shelly=inspect_source,
    netbox=inspect_source,
    headscale=inspect_source,
    coolify=read_home,
    dokploy=read_home,
    komodo=read_home,
    omv=read_home,
    checkmk=read_home,
    seafile=read_home,
    photoprism=read_home,
    grocy=read_home,
    pfsense=read_home,
    omada=read_home,

    vcenter=read_extended,
    incus=read_extended,
    xcp=read_extended,
    unraid=read_extended,
    synology=read_extended,
    qnap=read_extended,
    zabbix=read_extended,
    sonar=read_extended,
    sentry=read_extended,
    bookstack=read_extended,
    outline=read_extended,
    esphome=read_extended,
    nodered=read_extended,
    imap=read_extended,
    jenkins=platform,
    flux=platform,
    longhorn=platform,
    ceph=platform,
    openwrt=platform,
    mikrotik=platform,
    mosquitto=platform,
    zigbee=platform,
    wazuh=platform,
    crowdsec=platform,
    backrest=platform,
    duplicati=platform,
    jdownloader=platform,
    transmission=platform,
    prowlarr=platform,
    komga=platform,
    calibre=platform,
    talk=platform,
    forgeactions=platform,
    n8n=platform,
    openai=platform,
    gemini=platform,
    claude=platform,
    alertmanager=collect_catalog,
    victoria=collect_catalog,
    influxdb=collect_catalog,
    opensearch=collect_catalog,
    jaeger=collect_catalog,
    beszel=collect_catalog,
    tailscale=collect_catalog,
    wireguard=collect_catalog,
    cloudtunnel=collect_catalog,
    technitium=collect_catalog,
    harbor=collect_catalog,
    renovate=collect_catalog,
    audiobookshelf=collect_catalog,
    kavita=collect_catalog,
    homebox=collect_catalog,
    actual=collect_catalog,
    linkwarden=collect_catalog,
    freshrss=collect_catalog,
    vikunja=collect_catalog,
    matrix=collect_catalog,
    jellyseerr=collect_network,
    plex=collect_network,
    navidrome=collect_network,
    minio=collect_network,
    webdav=collect_network,
    redis=collect_network,
    postgresql=collect_network,
    gitea=collect_network,
    frigate=collect_network,
    speedtest=collect_network,
    mealie=collect_network,
    ollama=collect_network,
    openwebui=collect_network,
    traefik=collect_network,
    glances=collect_extra,
    netdata=collect_extra,
    syncthing=collect_extra,
    nextcloud=collect_extra,
    paperless=collect_extra,
    nut=collect_extra,
    opnsense=collect_extra,
    pihole=collect_extra,
    radarr=collect_extra,
    sonarr=collect_extra,
    argoworkflows=collect_extra,
    authentik=collect_extra,
    caldav=collect_extra,
    docker=containers,
    portainer=containers,
    kubernetes=kubernetes,
    argocd=argo,
    truenas=nas,
    homeassistant=home,
    cloudflare=cloudflare,
    github=git,
    gitlab=git,
    immich=immich,
    qbittorrent=torrent,
    vaultwarden=vault,
    pbs=pbs,
    grafana=grafana,
    loki=loki,
    unifi=unifi,
    certificate=certificate,
    jsonapi=jsonapi,
)
