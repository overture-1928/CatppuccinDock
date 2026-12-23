"""Fixed read-only requests for the additional dock sources."""

import csv
import io
import json
import math
import re
import time
from app.integrations.transport import ServiceError
from .additional import basic
from .fleet import rows


def values(d):
    return rows(list(d.values()) if isinstance(d, dict) else d)


def total(items, field):
    return sum(float(r.get(field) or 0) for r in items)


def metrics(raw):
    result = {}
    for line in raw.splitlines():
        if not line or line.startswith("#"):
            continue
        name, _, rest = line.partition("{")
        if rest:
            value = rest.rpartition("}")[2].split()
        else:
            name, *value = line.split()
        if not value:
            continue
        try:
            v = float(value[0])
        except ValueError:
            continue
        if math.isfinite(v):
            result.setdefault(name, []).append(v)
    if not result:
        raise ServiceError("Prometheus 지표 형식을 확인하세요.")
    return result


def inspect(c, conf, opts):
    from .adapters import summary

    k = conf["platform"]
    scope = conf.get("scope", "")
    token = c.secret
    auth = "Bearer " + token if token else None

    def get(path, **query):
        return c.get(path, auth=auth, query=query or None)

    def raw(path, **query):
        return c.exchange(
            path, auth=auth, mode="bytes", accept="*/*", query=query or None
        ).decode("utf-8", "replace")

    if k == "mapped":
        mode, *paths = scope.split("|")
        data = c.get(
            "",
            headers={"X-API-Key": token} if mode == "key" and token else None,
            auth=auth if mode == "bearer" else None,
        )
        from app.integrations.usage import describe
        c.shape = describe(data,token)
        out = {}
        for key, path in zip("abcdef", paths):
            v = data
            try:
                for part in path.split("."):
                    v = (
                        v[int(part)]
                        if isinstance(v, list) and part.isdigit()
                        else v[part]
                    )
            except (IndexError, ValueError, TypeError, KeyError):
                continue
            if isinstance(v, (int, float, str)) and not (token and token in str(v)):
                out[key] = v
        return summary(
            out, [key.upper() + " · " + path for key, path in zip("abcdef", paths)]
        )
    if k == "nginxpm":
        a = rows(get("/api/nginx/proxy-hosts"))
        return summary(
            dict(
                hosts=len(a),
                enabled=total(a, "enabled"),
                ssl=sum(bool(x.get("certificate_id")) for x in a),
            ),
            [", ".join(x["domain_names"]) for x in a],
        )
    if k == "caddy":
        servers = get("/config/apps/http/servers/")
        a = values(servers)
        return summary(
            dict(
                servers=len(a),
                routes=sum(len(x.get("routes", [])) for x in a),
                listeners=sum(len(x.get("listen", [])) for x in a),
            ),
            list(servers),
        )
    if k == "haproxy":
        lines = raw("/stats;csv").lstrip("# ")
        a = [
            x
            for x in csv.DictReader(io.StringIO(lines))
            if x.get("svname") == "BACKEND"
        ]
        if not a:
            raise ServiceError("HAProxy /stats;csv 설정을 확인하세요.")
        return summary(
            dict(
                backends=len(a),
                up=sum(x["status"].startswith("UP") for x in a),
                down=sum(x["status"].startswith("DOWN") for x in a),
            ),
            [x["pxname"] + " · " + x["status"] for x in a],
        )
    if k == "scrutiny":
        a = values(get("/api/summary")["data"]["summary"])
        devices = []
        for r in a[:150]:
            d = r["device"]
            st = r.get("smart") or {}

            def val(v):
                return v if type(v) in (int, float) and math.isfinite(v) else None

            devices.append(
                dict(
                    name=str(d.get("device_name") or d.get("model_name") or "Disk")[
                        :80
                    ],
                    status=int(d["device_status"]),
                    temp=val(st.get("temp")),
                    hours=val(st.get("power_on_hours")),
                    wear=val(st.get("percentage_used", st.get("nvme_percentage_used"))),
                )
            )
        return summary(
            dict(
                disks=len(a),
                failed=sum(bool(r["device"]["device_status"]) for r in a),
                hottest=max(
                    (d["temp"] for d in devices if d["temp"] is not None), default=None
                ),
                wear=max(
                    (d["wear"] for d in devices if d["wear"] is not None), default=None
                ),
            ),
            [d["name"] + " · " + ("경고" if d["status"] else "정상") for d in devices],
            disks=devices,
        )
    if k == "librenms":
        a = rows(
            c.get(
                "/api/v0/ports",
                query={"columns": "ifName,ifInOctets_rate,ifOutOctets_rate,device_id"},
                headers={"X-Auth-Token": token},
            ),
            "ports",
        )
        return summary(
            dict(
                ports=len(a),
                rx=total(a, "ifInOctets_rate") * 8e-6,
                tx=total(a, "ifOutOctets_rate") * 8e-6,
            ),
            [str(x.get("device_id")) + " · " + str(x["ifName"]) for x in a],
        )
    if k == "observium":
        a = values(c.get("/api/v0/devices/", auth=basic(scope, token))["devices"])
        n = sum(str(x["status"]) == "1" for x in a)
        return summary(
            dict(devices=len(a), up=n, down=len(a) - n), [r["hostname"] for r in a]
        )
    if k == "fortigate":
        a = values(get("/api/v2/monitor/system/interface")["results"])
        return summary(
            dict(
                interfaces=len(a),
                rx=total(a, "rx_bytes") / 2**30,
                tx=total(a, "tx_bytes") / 2**30,
            )
        )
    if k == "protect":
        a = rows(
            c.get(
                "/proxy/protect/integration/v1/cameras", headers={"X-API-Key": token}
            ),
            "data",
        )
        return summary(
            dict(
                cameras=len(a),
                online=sum(
                    str(x.get("state", "")).upper() == "CONNECTED"
                    or bool(x.get("isConnected"))
                    for x in a
                ),
            ),
            [x["name"] for x in a],
        )
    if k == "adguarddns":
        a = rows(get("/oapi/v1/dns_servers"), "dns_servers")
        b = rows(get("/oapi/v1/devices"), "devices")
        return summary(dict(servers=len(a), devices=len(b)), [x["name"] for x in a])
    if k == "ghactions":
        a = rows(get("/repos/" + scope + "/actions/runs", per_page=50), "workflow_runs")
        return summary(
            dict(
                runs=len(a),
                running=sum(x["status"] == "in_progress" for x in a),
                failed=sum(x.get("conclusion") == "failure" for x in a),
            ),
            [
                str(x.get("name")) + " · " + str(x.get("conclusion") or x["status"])
                for x in a
            ],
        )
    if k == "teamcity":
        a = rows(
            get(
                "/app/rest/builds",
                locator="count:50",
                fields="build(number,status,state)",
            ),
            "build",
        )
        return summary(
            dict(
                builds=len(a),
                passed=sum(x.get("status") == "SUCCESS" for x in a),
                failed=sum(x.get("status") == "FAILURE" for x in a),
            )
        )
    if k == "buildkite":
        a = rows(get("/v2/organizations/" + scope + "/builds", per_page=50))
        return summary(
            dict(
                builds=len(a),
                running=sum(x["state"] == "running" for x in a),
                failed=sum(x["state"] == "failed" for x in a),
            )
        )
    if k == "seaweed":
        t = get("/dir/status")["Topology"]
        return summary(
            dict(
                total=t["Max"],
                free=t["Free"],
                used=t.get("VolumeCount", t["Max"] - t["Free"]),
            )
        )
    if k == "gluster":
        data = metrics(raw("/metrics"))
        counts = data.get("gluster_volume_brick_count") or data.get(
            "glusterfs_volume_brick_count"
        )
        if not counts:
            raise ServiceError(
                "Gluster exporter의 gluster_volume_brick_count 지표가 필요합니다."
            )
        states = data.get("gluster_brick_status") or data.get("glusterfs_brick_up")
        return summary(
            dict(
                volumes=len(counts),
                bricks=sum(counts),
                online=sum(states) if states else None,
            )
        )
    if k == "bazarr":
        a = c.get(
            "/api/episodes/wanted",
            headers={"X-API-KEY": token},
            query={"start": 0, "length": 100},
        )
        return summary(
            dict(
                episodes=a["total"],
                shows=len(
                    {
                        r.get("sonarrSeriesId") or r.get("seriesTitle")
                        for r in rows(a, "data")
                    }
                    - {None}
                ),
            )
        )
    if k == "overseerr":
        a = c.get("/api/v1/request/count", headers={"X-Api-Key": token})
        return summary(
            dict(total=a["total"], pending=a["pending"], approved=a["approved"])
        )
    if k == "tunarr":
        a = rows(get("/api/channels"), "channels")
        return summary(
            dict(
                channels=len(a),
                groups=len({r.get("groupTitle") for r in a if r.get("groupTitle")}),
            ),
            [x["name"] for x in a],
        )
    if k == "ntfy":
        a = [
            json.loads(v)
            for v in raw("/" + scope + "/json", poll=1, since="24h").splitlines()
            if v.strip()
        ]
        a = [v for v in a if v.get("event") == "message"]
        return summary(
            dict(messages=len(a), urgent=sum((r.get("priority") or 0) >= 4 for r in a))
        )
    if k == "gotify":
        a = rows(
            c.get("/message", headers={"X-Gotify-Key": token}, query={"limit": 100}),
            "messages",
        )
        return summary(dict(messages=len(a), high=sum(r["priority"] >= 7 for r in a)))
    if k == "apprise":
        start = time.monotonic()
        if not raw("/status").strip():
            raise ServiceError("상태 응답이 비어 있습니다.")
        return summary(dict(online=1, latency=(time.monotonic() - start) * 1000))
    if k == "homey":
        a = values(get("/api/manager/devices/device"))
        return summary(
            dict(devices=len(a), available=sum(bool(x["available"]) for x in a)),
            [x["name"] for x in a],
        )
    if k == "domoticz":
        a = rows(
            get("/json.htm", type="command", param="getdevices", used="true"), "result"
        )
        return summary(
            dict(devices=len(a), switches=sum(r.get("Status") == "On" for r in a)),
            [r["Name"] for r in a],
        )
    if k == "scrypted":
        data = metrics(raw("/endpoint/telemetry/metrics"))

        def first(pattern):
            return next(
                (v[0] for name, v in data.items() if re.search(pattern, name)), None
            )

        mem = first(r"memory_(?:usage|used|resident)_bytes$")
        return summary(
            dict(
                series=len(data),
                samples=sum(map(len, data.values())),
                cpu=first(r"cpu_(?:usage_)?percent$"),
                memory=mem / 2**20 if mem is not None else None,
            ),
            list(data),
        )
    raise ServiceError("지원하지 않는 서비스입니다.")
