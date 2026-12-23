"""Curated API readers for the shared widget catalog. Only public display fields leave adapters."""

import csv
import io
import json
import re
import time
from datetime import date, datetime
from urllib.parse import quote
from app.integrations.transport import ServiceError
from .additional import basic


def unwrap(data):
    return data["data"] if isinstance(data, dict) and "data" in data else data


def recent(ts):
    if not ts:
        return False
    return (
        time.time() - datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
        < 300
    )


def canonical(value):
    if not re.fullmatch(r"[\w.-]{1,200}", str(value)) or value in (".", ".."):
        raise ServiceError("항목 번호를 확인하세요.")
    return quote(str(value), safe="")


def vikunja(c, scope):
    rows = c.get(
        "/api/v1/tasks",
        auth="Bearer " + c.secret,
        query={"filter": "project_id = " + scope, "per_page": 100},
    )
    return [
        dict(
            id=str(t["id"]),
            title=t["title"],
            done=t["done"],
            due=(t.get("due_date") or "")[:10],
            stamp=t.get("updated", ""),
        )
        for t in rows
        if str(t["project_id"]) == scope
    ]


def linkwarden(c, scope):
    rows = c.get(
        "/api/v1/links", auth="Bearer " + c.secret, query={"collectionId": scope}
    )["response"]
    return [
        dict(
            id=str(l["id"]),
            name=l.get("name") or l["url"],
            url=l["url"],
            starred=bool(l.get("pinnedBy")),
        )
        for l in rows
        if l.get("url")
        and str(l.get("collectionId") or (l.get("collection") or {}).get("id")) == scope
    ]


READER = "/api/greader.php/reader/api/0/"
READ = "user/-/state/com.google/read"


def feeds(c):
    rows = c.get(
        READER + "subscription/list",
        auth="GoogleLogin auth=" + c.secret,
        query={"output": "json"},
    )["subscriptions"]
    return [dict(id=r["id"], title=r["title"], url=r.get("url", "")) for r in rows]


def library(c, scope, query=""):
    data = c.get(
        "/api/libraries/" + scope + "/items",
        auth="Bearer " + c.secret,
        query={"limit": 100, "sort": "media.metadata.title"},
    )
    rows = []
    for r in data["results"]:
        m = r["media"]
        title = m["metadata"]["title"]
        if query.casefold() in title.casefold():
            rows.append(dict(id=r["id"], title=title, duration=m.get("duration", 0)))
    return rows, data["total"]


def logs(c, scope, query=""):
    user, index = scope.split("/")
    body = {
        "size": 30,
        "sort": [{"@timestamp": {"order": "desc", "unmapped_type": "date"}}],
        "_source": ["message", "level", "@timestamp", "log.level"],
        "query": {"match": {"message": query}} if query else {"match_all": {}},
    }
    data = c.exchange(
        "/" + quote(index, safe="*") + "/_search",
        body=json.dumps(body).encode(),
        auth=basic(user, c.secret),
        headers={"Content-Type": "application/json"},
    )["hits"]
    rows = [r["_source"] for r in data["hits"]]
    return rows, data["total"]["value"] if isinstance(data["total"], dict) else data[
        "total"
    ]


def collect_catalog(c, conf, options):
    from .adapters import summary

    kind = conf["platform"]
    scope = conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None

    def get(path, **kw):
        return c.get(path, auth=auth, query=kw)

    if kind == "alertmanager":
        rows = get("/api/v2/alerts")
        silences = get("/api/v2/silences")
        return summary(
            dict(
                active=sum(r["status"]["state"] == "active" for r in rows),
                suppressed=sum(r["status"]["state"] == "suppressed" for r in rows),
                silences=sum(r["status"]["state"] == "active" for r in silences),
            ),
            [
                r["labels"].get("alertname", "경보")
                + " · "
                + r["status"]["state"]
                + " · "
                + r.get("annotations", {}).get("summary", "")
                for r in rows
            ],
        )
    if kind == "victoria":
        data = get("/api/v1/query", query=scope)["data"]
        rows = (
            data["result"]
            if data["resultType"] == "vector"
            else [dict(value=data["result"])]
        )
        return summary(
            dict(series=len(rows), value=float(rows[0]["value"][1]) if rows else None),
            [str(r.get("metric", {})) + " · " + str(r["value"][1]) for r in rows],
        )
    if kind == "influxdb":
        org, bucket, name, field = scope.split("/")
        flux = f'from(bucket: "{bucket}") |> range(start: -24h) |> filter(fn: (r) => r._measurement == "{name}" and r._field == "{field}") |> group() |> sort(columns: ["_time"],desc:true) |> limit(n:100)'
        raw = c.exchange(
            "/api/v2/query",
            auth="Token " + c.secret,
            body=flux.encode(),
            query={"org": org},
            headers={"Content-Type": "application/vnd.flux"},
            mode="bytes",
            accept="application/csv",
        )
        rows = list(
            csv.DictReader(
                s
                for s in io.StringIO(raw.decode())
                if not s.startswith("#") and s.strip()
            )
        )
        return summary(
            dict(samples=len(rows), value=float(rows[0]["_value"]) if rows else None),
            [r["_time"] + " · " + r["_value"] for r in rows],
        )
    if kind == "opensearch":
        rows, n = logs(c, scope)
        return summary(
            dict(
                total=n,
                errors=sum(
                    str(r.get("level") or (r.get("log") or {}).get("level", "")).lower()
                    in ("fatal", "error")
                    for r in rows
                ),
            ),
            [r.get("@timestamp", "") + " " + str(r.get("message", "")) for r in rows],
        )
    if kind == "jaeger":
        traces = get("/api/traces", service=scope, limit=20, lookback="1h")["data"]
        spans = [s for r in traces for s in r["spans"]]
        return summary(
            dict(
                traces=len(traces),
                spans=len(spans),
                latency=max((s["duration"] for s in spans), default=0) / 1000,
            ),
            [
                s["traceID"][:8]
                + " · "
                + s["operationName"]
                + f" · {s['duration'] / 1000:.2f} ms"
                for s in spans
            ],
        )
    if kind == "beszel":
        data = c.get(
            "/api/collections/systems/records", auth=c.secret, query={"perPage": 200}
        )
        rows = data["items"]

        def peak(k):
            return max(
                (r["info"][k] for r in rows if k in (r.get("info") or {})), default=None
            )

        return summary(
            dict(
                total=data["totalItems"],
                up=sum(r["status"] == "up" for r in rows),
                cpu=peak("cpu"),
                memory=peak("mp"),
            ),
            [r["name"] + " · " + r["status"] for r in rows],
        )
    if kind == "tailscale":
        rows = c.get(
            "/api/v2/tailnet/" + quote(scope, safe="") + "/devices",
            auth=basic(c.secret, ""),
        )["devices"]
        return summary(
            dict(
                devices=len(rows),
                recent=sum(recent(r.get("lastSeen")) for r in rows),
                unauthorized=sum(not r.get("authorized", True) for r in rows),
            ),
            [
                (r.get("hostname") or r["name"]) + " · " + str(r.get("lastSeen", ""))
                for r in rows
            ],
        )
    if kind == "wireguard":
        raw = c.exchange(
            "/metrics", auth=auth, mode="bytes", accept="text/plain"
        ).decode()
        values = {}
        for k, n in re.findall(
            r"^wireguard_(sent_bytes_total|received_bytes_total|latest_handshake_seconds)(?:\{.*\})?\s+([0-9.eE+-]+)",
            raw,
            re.M,
        ):
            values.setdefault(k, []).append(float(n))
        if not values:
            raise ServiceError("WireGuard exporter 지표가 없습니다.")
        return summary(
            dict(
                peers=max(map(len, values.values())),
                recent=sum(
                    time.time() - n < 180
                    for n in values.get("latest_handshake_seconds", [])
                ),
                rx=sum(values.get("received_bytes_total", [])) / 2**20,
                tx=sum(values.get("sent_bytes_total", [])) / 2**20,
            )
        )
    if kind == "cloudtunnel":
        rows = get(
            "/client/v4/accounts/" + scope + "/cfd_tunnel",
            is_deleted="false",
            per_page=100,
        )["result"]
        ok = sum(r["status"] == "healthy" for r in rows)
        return summary(
            dict(total=len(rows), healthy=ok, down=len(rows) - ok),
            [
                r["name"]
                + " · "
                + r["status"]
                + " · "
                + str(len(r.get("connections") or []))
                for r in rows
            ],
        )
    if kind == "technitium":
        d = get("/api/dashboard/stats/get", type="LastHour")["response"]["stats"]
        return summary(
            dict(
                queries=d["totalQueries"],
                blocked=d["totalBlocked"],
                cached=d.get("totalCached"),
            )
        )
    if kind == "harbor":
        user, project = scope.split("/")
        rows = c.get(
            "/api/v2.0/projects/" + project + "/repositories",
            auth=basic(user, c.secret),
            query={"page_size": 100},
        )
        return summary(
            dict(repos=len(rows), images=sum(r["artifact_count"] for r in rows)),
            [r["name"] + " · " + str(r["artifact_count"]) for r in rows],
        )
    if kind == "renovate":
        path = "/repos/" + scope + "/issues"
        rows = c.get(
            path,
            query={"state": "open", "per_page": 100},
            headers={"User-Agent": "CatppuccinDock"},
            auth=auth,
        )
        prs = [
            r
            for r in rows
            if "pull_request" in r
            and "renovate" in (r.get("user") or {}).get("login", "").lower()
        ]
        tasks = [
            s.strip()[6:]
            for r in rows
            if "dependency dashboard" in r["title"].lower()
            for s in (r.get("body") or "").splitlines()
            if s.strip().startswith("- [ ] ")
        ]
        return summary(
            dict(pulls=len(prs), tasks=len(tasks)), [r["title"] for r in prs] + tasks
        )
    if kind == "audiobookshelf":
        rows, n = library(c, scope)
        return summary(
            dict(books=n, longest=max((r['duration'] or 0 for r in rows),default=0)/3600, duration=sum(r["duration"] or 0 for r in rows) / 3600),
            [r["title"] for r in rows],
        )
    if kind == "kavita":
        token = c.exchange(
            "/api/Plugin/authenticate",
            query={"apiKey": c.secret, "pluginName": "CatppuccinDock"},
            body=b"",
        )["token"]
        auth = "Bearer " + token
        libs = get("/api/Library/libraries")
        rows = c.exchange(
            "/api/Series/recently-added-v2",
            auth=auth,
            body=b"{}",
            headers={"Content-Type": "application/json"},
            query={"pageNumber": 1, "pageSize": 20},
        )
        return summary(
            dict(libraries=len(libs), series=len(rows)), [r["name"] for r in rows]
        )
    if kind == "homebox":
        from .daily import inventory
        return inventory(c,auth)
    if kind == "actual":
        headers = {"x-api-key": c.secret}
        path = "/v1/budgets/" + scope
        rows = unwrap(
            c.get(
                path + "/accounts",
                headers=headers,
                query={"include_balances": "true", "exclude_closed": "true"},
            )
        )
        if isinstance(rows, dict):
            rows = rows["accounts"]
        spent = 0
        for r in rows[:6]:
            data = unwrap(
                c.get(
                    path + "/accounts/" + canonical(r["id"]) + "/transactions",
                    headers=headers,
                    query={"since_date": date.today().replace(day=1).isoformat()},
                )
            )
            tx = data["transactions"] if isinstance(data, dict) else data
            spent += sum(
                -t["amount"]
                for t in tx
                if t["amount"] < 0
                and not t.get("transfer_id")
                and not t.get("is_child")
            )
        return summary(
            dict(
                accounts=len(rows),
                spent=spent / 100,
                balance=sum(r["workingBalance"] for r in rows) / 100,
            ),
            [r["name"] + f" · {r['workingBalance'] / 100:,.2f}" for r in rows]
            + (["월지출은 첫 6개 계좌 기준"] if len(rows) > 6 else []),
        )
    if kind == "linkwarden":
        rows = linkwarden(c, scope)
        return summary(
            dict(links=len(rows), starred=sum(r["starred"] for r in rows)),
            [r["name"] for r in rows],
        )
    if kind == "freshrss":
        rows = feeds(c)
        counts = c.get(
            READER + "unread-count",
            auth="GoogleLogin auth=" + c.secret,
            query={"output": "json"},
        )["unreadcounts"]
        return summary(
            dict(
                feeds=len(rows),
                unread=sum(
                    int(r["count"]) for r in counts if r["id"].startswith("feed/")
                ),
            ),
            [r["title"] for r in rows],
        )
    if kind == "vikunja":
        rows = vikunja(c, scope)
        return summary(
            dict(
                tasks=len(rows),
                overdue=sum(not t["done"] and "0001-01-01"<t["due"]<date.today().isoformat() for t in rows),
                open=sum(not t["done"] for t in rows),
                done=sum(t["done"] for t in rows),
            ),
            [("✓ " if t["done"] else "○ ") + t["title"] for t in rows],
        )
    if kind == "matrix":
        rooms = (
            get(
                "/_matrix/client/v3/sync",
                timeout=0,
                filter=json.dumps(
                    {
                        "room": {"timeline": {"limit": 1}, "state": {"types": []}},
                        "presence": {"types": []},
                    }
                ),
            )
            .get("rooms", {})
            .get("join", {})
        )
        totals = [r.get("unread_notifications", {}) for r in rooms.values()]
        return summary(
            dict(
                rooms=len(rooms),
                unread=sum(v.get("notification_count", 0) for v in totals),
                mentions=sum(v.get("highlight_count", 0) for v in totals),
            ),
            [
                (
                    e["sender"]
                    + " · "
                    + e.get("content", {}).get("body", "암호화 메시지")
                )
                for r in rooms.values()
                for e in r.get("timeline", {}).get("events", [])
                if e["type"] in ("m.room.message", "m.room.encrypted")
            ],
        )
    raise ServiceError("지원하지 않는 서비스입니다.")
