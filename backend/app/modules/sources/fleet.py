"""Read-only integrations. Return bounded display metrics, never response bodies."""

import json
import re
import time
from datetime import datetime, timezone

from app.integrations.transport import ServiceError
from .additional import basic


def rows(data, *keys):
    for key in keys:
        if isinstance(data, dict) and key in data:
            data = data[key]
    if not isinstance(data, list) or not all(isinstance(v, dict) for v in data):
        raise ServiceError("목록 응답을 확인하세요.")
    return data


def inspect_source(c, conf, opts):
    from .adapters import summary

    kind = conf["platform"]
    scope = conf.get("scope", "")
    token = c.secret
    auth = "Bearer " + token if token else None

    def get(path, **kwargs):
        return c.get(path, auth=auth, **kwargs)

    def raw(path):
        return c.exchange(path, auth=auth, mode="bytes", accept="*/*").decode(
            "utf8", "replace"
        )

    if kind in ("cockpit", "webmin"):
        start = time.monotonic()
        doc = raw("/ping" if kind == "cockpit" else "/")
        if ("cockpit" if kind == "cockpit" else "webmin") not in doc.lower():
            raise ServiceError("서비스 응답을 확인하세요.")
        return summary(dict(online=1, latency=round((time.monotonic() - start) * 1000)))
    if kind == "casaos":
        data = get("/v1/sys/utilization")["data"]
        mem = data["mem"]
        return summary(
            dict(
                cpu=data["cpu"]["percent"],
                memory=mem.get("percent")
                if "percent" in mem
                else mem["used"] * 100 / max(mem["total"], 1),
            )
        )
    if kind == "cosmos":
        data = get("/api/servapps")
        items = rows(data, "data", "servapps", "containers")
        return summary(
            dict(
                containers=len(items),
                running=sum(
                    str(r.get("State", r.get("state", ""))).lower() == "running"
                    for r in items
                ),
            )
        )
    if kind == "harvester":
        items = rows(get("/apis/kubevirt.io/v1/virtualmachines"), "items")
        return summary(
            dict(
                virtual=len(items),
                running=sum(
                    i.get("status", {}).get("printableStatus") == "Running"
                    for i in items
                ),
            ),
            [r["metadata"]["name"] for r in items],
        )
    if kind == "alloy":
        ready = raw("/-/ready")
        metrics = raw("/metrics")
        samples = re.findall(
            r"^(?:alloy|agent)_component_controller_components\{([^}]+)\}\s+([\d.]+)",
            metrics,
            re.M,
        )
        return summary(
            dict(
                ready=int("ready" in ready.lower()),
                components=sum(float(v) for _, v in samples) if samples else None,
                failed=sum(float(v) for l, v in samples if "unhealthy" in l)
                if samples
                else None,
            )
        )
    if kind == "victorialogs":

        def count(query):
            res = get(
                "/select/logsql/hits",
                query={"query": query, "start": "-1h", "step": "1h"},
            )
            return sum(int(x) for item in res["hits"] for x in item["values"])

        return summary(dict(lines=count("*"), errors=count('i("error")')))
    if kind == "signoz":
        items = rows(
            c.get("/api/v1/rules", headers={"SIGNOZ-API-KEY": token}), "data", "rules"
        )
        return summary(
            dict(
                rules=len(items), firing=sum(i.get("state") == "firing" for i in items)
            )
        )
    if kind in ("woodpecker", "drone"):
        items = rows(get("/api/user/repos"))
        return summary(
            dict(repos=len(items), active=sum(bool(r.get("active")) for r in items)),
            [r.get("full_name", r.get("name", "")) for r in items],
        )
    if kind == "runners":
        items = rows(
            c.get(
                "/api/v4/runners",
                headers={"PRIVATE-TOKEN": token},
                query={"per_page": 100},
            )
        )
        return summary(
            dict(
                total=len(items),
                online=sum(r["status"] == "online" for r in items),
                paused=sum(bool(r.get("paused")) for r in items),
            )
        )
    if kind in ("restic", "kopia", "borg"):
        items = rows(get("/" + scope), "archives", "snapshots")
        times = []
        for item in items:
            dt = datetime.fromisoformat(
                (item.get("time") or item.get("startTime") or item["start"]).replace(
                    "Z", "+00:00"
                )
            )
            times.append(
                (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp()
            )
        return summary(
            dict(
                snapshots=len(items),
                age=max(0, (time.time() - max(times)) / 3600) if times else None,
            )
        )
    if kind == "tautulli":
        data = c.get("/api/v2", query={"apikey": token, "cmd": "get_activity"})[
            "response"
        ]["data"]
        return summary(
            dict(
                streams=int(data["stream_count"]),
                transcoding=int(data.get("stream_count_transcode", 0)),
                bandwidth=float(data.get("total_bandwidth", 0)),
            )
        )
    if kind == "ersatztv":
        text = raw("/iptv/channels.m3u")
        if "#EXTM3U" not in text:
            raise ServiceError("M3U 목록을 확인하세요.")
        return summary(
            dict(
                channels=text.count("#EXTINF"),
                groups=len(set(re.findall('group-title="([^"]+)"', text))),
            )
        )
    if kind == "kanboard":
        data = c.exchange(
            "/jsonrpc.php",
            auth=basic("jsonrpc", token),
            headers={"Content-Type": "application/json"},
            body=json.dumps(
                dict(jsonrpc="2.0", id=1, method="getAllProjects")
            ).encode(),
        )
        items = rows(data, "result")
        return summary(
            dict(projects=len(items), active=sum(int(i["is_active"]) for i in items)),
            [i["name"] for i in items],
        )
    if kind == "plane":
        items = rows(
            c.get(
                "/api/v1/workspaces/" + scope + "/projects/",
                headers={"X-API-Key": token},
            ),
            "results",
        )
        return summary(
            dict(
                projects=len(items),
                archive=sum(bool(r.get("archived_at")) for r in items),
            ),
            [r["name"] for r in items],
        )
    if kind == "firefly":
        items = [
            r["attributes"]
            for r in rows(get("/api/v1/accounts", query={"type": "asset"}), "data")
        ]
        return summary(
            dict(
                accounts=len(items),
                active=sum(bool(r["active"]) for r in items),
                currencies=len({r["currency_code"] for r in items}),
            ),
            [i["name"] for i in items],
        )
    if kind == "homebridge":
        items = rows(get("/api/status/homebridge/child-bridges"))
        return summary(
            dict(
                bridges=len(items),
                running=sum(
                    str(r.get("status", "")).lower() in ("ok", "up", "running")
                    for r in items
                ),
            )
        )
    if kind == "openhab":
        items = rows(c.get("/rest/things", auth=basic(token, "")))
        states = [i["statusInfo"]["status"] for i in items]
        return summary(
            dict(
                things=len(items),
                online=states.count("ONLINE"),
                offline=states.count("OFFLINE"),
            )
        )
    if kind == "shelly":
        data = get("/rpc/Shelly.GetStatus")
        switches = [
            r for k, r in data.items() if k.startswith(("switch:", "pm1:", "light:"))
        ]
        if not switches:
            raise ServiceError("전력 측정 장치를 확인하세요.")
        power = [r["apower"] for r in switches if r.get("apower") is not None]
        energy = [
            r["aenergy"]["total"]
            for r in switches
            if r.get("aenergy", {}).get("total") is not None
        ]
        return summary(
            dict(
                power=sum(power) if power else None,
                energy=sum(energy) / 1000 if energy else None,
                switches=len(switches),
            )
        )
    if kind == "netbox":
        data = c.get(
            "/api/dcim/devices/",
            auth=auth if token.startswith("nbt_") else "Token " + token,
            query={"limit": 100},
        )
        items = rows(data, "results")
        return summary(
            dict(
                devices=data["count"],
                active=sum(i["status"]["value"] == "active" for i in items),
                sites=len({r["site"]["id"] for r in items if r.get("site")}),
            )
        )
    if kind == "headscale":
        items = rows(get("/api/v1/node"), "nodes")
        return summary(
            dict(nodes=len(items), online=sum(bool(r.get("online")) for r in items)),
            [r.get("givenName", r.get("name", "")) for r in items],
        )
    raise ServiceError("연결 설정을 확인하세요.")
