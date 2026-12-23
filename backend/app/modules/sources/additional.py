"""Additional protocol adapters. All remote requests share the pinned, bounded client."""

import base64
import ipaddress
import json
import shlex
import time
from datetime import date
from email.utils import parsedate_to_datetime
from urllib.parse import quote, unquote

from app.integrations.transport import ServiceError
from app.services.monitoring import safe_addresses


def basic(user, password):
    return "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()


def ups(c, name):
    if (
        not c.private
        or c.url.port != 3493
        or c.url.scheme != "http"
        or c.url.path not in ("", "/")
    ):
        raise ServiceError("내부망의 http://호스트:3493 주소를 입력하세요.")
    addresses = safe_addresses(c.url.hostname, 3493, True)
    if not all(ipaddress.ip_address(a).is_private for a in addresses):
        raise ServiceError("내부망의 UPS만 지원합니다.")
    values = {}
    with c.connect(addresses, 3493) as conn, conn.makefile("rb") as stream:
        conn.sendall(f"LIST VAR {name}\n".encode())
        for _ in range(1024):
            if time.monotonic() > c.deadline:
                break
            line = stream.readline(2048)
            if not line:
                break
            parts = shlex.split(line.decode())
            if parts == ["END", "LIST", "VAR", name]:
                return values
            if len(parts) == 4 and parts[:2] == ["VAR", name]:
                values[parts[2]] = parts[3]
    raise ServiceError("UPS 이름과 upsd 응답을 확인하세요.")


def collect_extra(c, conf, options):
    from .adapters import optional, summary

    kind, scope = conf["platform"], conf.get("scope", "")
    bearer = "Bearer " + c.secret if c.secret else None
    keys = {"X-API-Key": c.secret}
    details = []
    if kind == "glances":

        def plugin(key):
            return c.get("/api/4/" + key, auth=bearer)

        cpu, mem = plugin("cpu"), plugin("mem")
        disks=optional(lambda:plugin("fs"),details) or []
        net=optional(lambda:plugin("network"),details) or []
        proc = optional(lambda: plugin("processcount"), details) or {}
        sensors = optional(lambda: plugin("sensors"), details) or []
        temps = [
            s["value"]
            for s in sensors
            if s.get("type") == "temperature_core" or s.get("unit") == "C"
        ]
        details.extend(
            f"{s['label']} · {s['value']}"
            for s in sensors
            if "label" in s and "value" in s
        )
        return summary(
            dict(
                cpu=cpu["total"],
                memory=mem["percent"],
                disk=max((r["percent"] for r in disks if isinstance(r.get("percent"),(int,float))),default=None),
                network=sum((v.get("bytes_recv_rate_per_sec") or 0)+(v.get("bytes_sent_rate_per_sec") or 0) for v in net if v.get("interface_name")!="lo")/2**20 if any("bytes_recv_rate_per_sec" in v for v in net) else None,
                running=proc.get("running"),
                processes=proc.get("total"),
                temperature=max(temps, default=None),
            ),
            details,
        )
    if kind == "netdata":
        alerts = c.get("/api/v1/alarms", auth=bearer, query={"all": 1})["alarms"]
        cpu = optional(
            lambda: c.get(
                "/api/v1/data",
                auth=bearer,
                query=dict(
                    chart="system.cpu",
                    after=-60,
                    points=1,
                    group="average",
                    format="json",
                ),
            )["data"][0],
            details,
        )
        states = [a["status"] for a in alerts.values()]
        details.extend(
            k + " · " + a["status"]
            for k, a in alerts.items()
            if a["status"] in ("WARNING", "CRITICAL")
        )
        return summary(
            dict(
                alerts=len(states),
                warnings=states.count("WARNING"),
                critical=states.count("CRITICAL"),
                cpu=sum(x for x in cpu[1:] if x is not None) if cpu else None,
            ),
            details,
        )
    if kind == "syncthing":
        rows = c.get("/rest/system/connections", headers=keys)["connections"]
        status = c.get(
            "/rest/db/completion",
            headers=keys,
            query={"folder": scope} if scope else {},
        )
        return summary(
            dict(
                devices=len(rows),
                connected=sum(bool(r["connected"]) for r in rows.values()),
                completion=status["completion"],
                pending=status.get("needItems"),
            )
        )
    if kind == "nextcloud":
        auth = basic(scope, c.secret)
        q = c.get(
            "/ocs/v2.php/cloud/user",
            auth=auth,
            query={"format": "json"},
            headers={"OCS-APIRequest": "true"},
        )["ocs"]["data"]["quota"]
        path = "/remote.php/dav/files/" + quote(scope, safe="") + "/"

        def files():
            xml = c.exchange(
                path,
                auth=auth,
                method="PROPFIND",
                accept="application/xml",
                mode="xml",
                headers={"Depth": "1", "Content-Type": "application/xml"},
                body=b'<d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/></d:prop></d:propfind>',
            )
            items = [
                (
                    parsedate_to_datetime(
                        r.findtext(".//{DAV:}getlastmodified")
                    ).timestamp(),
                    unquote(r.findtext("{DAV:}href").rstrip("/").split("/")[-1]),
                )
                for r in xml
                if r.findtext(".//{DAV:}getlastmodified")
                and unquote(r.findtext("{DAV:}href")).rstrip("/").split("/")[-1]
                != scope
            ]
            details.extend(name for _, name in sorted(items, reverse=True)[:8])
            return len(items)

        return summary(
            dict(
                usage=q.get("relative"),
                used=q["used"] / 2**30,
                free=q["free"] / 2**30 if q["free"] >= 0 else None,
                files=optional(files, details),
            ),
            details,
        )
    if kind == "paperless":
        auth = "Token " + c.secret
        stats = c.get("/api/statistics/", auth=auth)
        return summary(
            dict(documents=stats["documents_total"], inbox=stats["documents_inbox"])
        )
    if kind == "nut":
        v = ups(c, scope)

        def value(k):
            return float(v[k]) if k in v else None

        return summary(
            dict(
                charge=value("battery.charge"),
                load=value("ups.load"),
                runtime=value("battery.runtime") / 60
                if "battery.runtime" in v
                else None,
                watts=value("ups.realpower"),
            ),
            [v.get("ups.status", ""), v.get("ups.model", "")],
        )
    if kind == "opnsense":
        data = c.get(
            "/api/diagnostics/interface/get_interface_statistics",
            auth=basic(scope, c.secret),
        )
        rows = data.get("statistics", data.get("rows", data))
        if isinstance(rows, dict):
            rows = list(rows.values())

        def number(row, *names):
            return next(
                (
                    float(str(row[k]).replace(",", ""))
                    for k in names
                    if row.get(k) not in ("-", None, "")
                ),
                0,
            )

        inbound = ("bytes-in", "bytesin", "ibytes", "inbytes", "bytes_in")
        outbound = ("bytes-out", "bytesout", "obytes", "outbytes", "bytes_out")
        if not any(k in r for r in rows for k in inbound):
            raise ServiceError("인터페이스의 수신 바이트 필드가 없습니다.")
        return summary(
            dict(
                interfaces=len(rows),
                received=sum(number(r, *inbound) for r in rows) / 2**30,
                sent=sum(number(r, *outbound) for r in rows) / 2**30,
                errors=sum(
                    number(r, "errors-in", "ierrs") + number(r, "errors-out", "oerrs")
                    for r in rows
                ),
            ),
            [
                str(r.get("name", r.get("interface", "")))
                + " · ↓ %.2f GiB ↑ %.2f GiB"
                % (number(r, *inbound) / 2**30, number(r, *outbound) / 2**30)
                for r in rows
            ],
        )
    if kind == "pihole":
        login = c.exchange(
            "/api/auth",
            headers={"Content-Type": "application/json"},
            body=json.dumps({"password": c.secret}).encode(),
        )["session"]
        if not login.get("sid"):
            raise ServiceError("Pi-hole 앱 비밀번호를 확인하세요.")
        headers = {"X-FTL-SID": login["sid"]}
        try:
            data = c.get("/api/stats/summary", headers=headers)
            q = data["queries"]
            return summary(
                dict(
                    queries=q["total"],
                    blocked=q["blocked"],
                    ratio=q["percent_blocked"],
                    clients=data.get("clients", {}).get("active"),
                )
            )
        finally:
            optional(
                lambda: c.exchange(
                    "/api/auth", method="DELETE", headers=headers, mode="empty"
                ),
                details,
            )
    if kind in ("radarr", "sonarr"):
        movies = kind == "radarr"
        records = c.get("/api/v3/" + ("movie" if movies else "series"), headers=keys)
        queue = c.get("/api/v3/queue", query={"pageSize": 100}, headers=keys)
        return summary(
            dict(
                total=len(records),
                queued=queue["totalRecords"],
                downloaded=sum(
                    bool(r.get("hasFile"))
                    if movies
                    else r["statistics"]["episodeFileCount"]
                    for r in records
                ),
                errors=sum(
                    r.get("trackedDownloadStatus") in ("warning", "error")
                    for r in queue["records"]
                ),
            ),
            [
                r.get("title", "") + " · " + r.get("status", "")
                for r in queue["records"]
            ],
        )
    if kind == "argoworkflows":
        items = (
            c.get(
                "/api/v1/workflows/" + scope,
                auth=bearer,
                query={
                    "listOptions.limit": 100,
                    "fields": "items.metadata.name,items.status.phase",
                },
            )["items"]
            or []
        )
        phases = [r.get("status", {}).get("phase", "Pending") for r in items]
        return summary(
            dict(
                total=len(items),
                running=phases.count("Running"),
                failed=phases.count("Failed") + phases.count("Error"),
                success=phases.count("Succeeded"),
            ),
            [r["metadata"]["name"] + " · " + s for r, s in zip(items, phases)],
        )
    if kind == "authentik":

        def count(path, **filters):
            return c.get(
                "/api/v3/" + path + "/", auth=bearer, query={"page_size": 1, **filters}
            )["pagination"]["count"]

        return summary(
            dict(
                users=count("core/users"),
                login=count("events/events", action="login"),
                failed=count("events/events", action="login_failed"),
            )
        )
    if kind == "caldav":
        from .dav import read_calendar

        items, skipped = read_calendar(c, scope)
        today = date.today().isoformat()
        upcoming = sorted(
            (r["day"], r["title"]) for r in items.values() if r["day"] >= today
        )
        return summary(
            dict(events=len(items), upcoming=len(upcoming)),
            [d + " · " + s for d, s in upcoming]
            + ([f"지원하지 않는 일정 {skipped}건"] if skipped else []),
        )
    raise ServiceError("지원하지 않는 연결입니다.")
