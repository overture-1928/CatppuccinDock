"""Bounded, read-only home server summaries via the shared pinned HTTP client."""

import json
import re
from app.integrations.transport import ServiceError


def read_home(c, conf, opts):
    from .adapters import summary

    kind = conf["platform"]
    scope = conf.get("scope", "")
    token = c.secret

    def post(path, body, headers):
        return c.exchange(
            path,
            body=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", **headers},
        )

    if kind == "coolify":
        rows = c.get("/api/v1/applications", auth="Bearer " + token)
        status = [str(i.get("status", "")).lower() for i in rows]
        return summary(
            dict(
                apps=len(rows),
                running=sum(s.startswith("running") for s in status),
                unhealthy=sum("unhealthy" in s for s in status),
            ),
            [f"{i['name']} · {s}" for i, s in zip(rows, status)],
        )
    if kind == "dokploy":
        rows = c.get("/api/project.all", headers={"x-api-key": token})
        envs = [e for r in rows for e in r.get("environments") or [r]]
        return summary(
            dict(
                projects=len(rows),
                apps=sum(len(e.get("applications") or []) for e in envs),
                compose=sum(
                    len(e.get("compose") or e.get("composes") or []) for e in envs
                ),
            ),
            [i["name"] for i in rows],
        )
    if kind == "komodo":
        rows = post(
            "/read",
            dict(type="ListServers", params={}),
            {"X-Api-Key": scope, "X-Api-Secret": token},
        )
        states = [str(i["info"]["state"]) for i in rows]
        return summary(
            dict(servers=len(rows), up=sum(s.lower() == "ok" for s in states)),
            [f"{r['name']} · {s}" for r, s in zip(rows, states)],
        )
    if kind == "omv":
        if not re.fullmatch("[a-zA-Z0-9,-]+", token):
            raise ServiceError("세션 ID만 입력하세요.")
        rows = post(
            "/rpc.php",
            dict(service="Smart", method="enumerateDevices", params=None),
            {"Cookie": "X-OPENMEDIAVAULT-SESSIONID=" + token},
        )["response"]
        temps = []
        warnings = unknown = 0
        detail = []
        for r in rows:
            status = str(r.get("overallstatus")).lower()
            if status.startswith("bad_") or status in (
                "bad",
                "failed",
                "failure",
                "warning",
                "critical",
                "false",
            ):
                warnings += 1
            elif status not in ("good", "passed", "ok", "true"):
                unknown += 1
            t = r.get("temperature")
            if str(t).isdecimal():
                temps.append(int(t))
            detail.append(
                f"{r.get('devicename', '')} {r.get('model', '')} · {status} · {t or '—'} °C"
            )
        return summary(
            dict(
                disks=len(rows),
                alerts=warnings,
                unknown=unknown,
                hottest=max(temps, default=None),
            ),
            detail,
        )
    if kind == "checkmk":
        rows = c.get(
            "/check_mk/api/1.0/domain-types/host_config/collections/all",
            auth=f"Bearer {scope} {token}",
            query={"effective_attributes": "true"},
        )["value"]
        return summary(
            dict(
                hosts=len(rows),
                disabled=sum(
                    i.get("extensions", {})
                    .get("effective_attributes", {})
                    .get("tag_criticality")
                    == "offline"
                    for i in rows
                ),
            ),
            [i["id"] for i in rows],
        )
    if kind == "seafile":
        rows = c.get("/api2/repos/", auth="Token " + token)
        return summary(
            dict(libraries=len(rows), size=sum(r["size"] for r in rows) / 2**30),
            [r["name"] for r in rows],
        )
    if kind == "photoprism":
        data = c.get("/api/v1/config", auth="Bearer " + token)["count"]
        return summary({k: data.get(k) for k in ("photos", "videos", "albums")})
    if kind == "grocy":
        data = c.get("/api/stock/volatile", headers={"GROCY-API-KEY": token})
        return summary(
            dict(
                expired=len(data["expired_products"]),
                expiring=len(
                    data.get("due_products", data.get("expiring_products", []))
                ),
                missing=len(data["missing_products"]),
            )
        )
    if kind == "pfsense":
        rows = c.get("/api/v2/interfaces", headers={"X-API-Key": token})["data"]
        return summary(
            dict(
                interfaces=len(rows), enabled=sum(bool(r.get("enable")) for r in rows)
            ),
            [r.get("descr") or r["if"] for r in rows],
        )
    if kind == "omada":
        ctrl, site = scope.split("/")
        rows = []
        for page in range(1, 11):
            info = c.get(
                f"/openapi/v1/{ctrl}/sites/{site}/devices",
                auth="AccessToken=" + token,
                query={"page": page, "pageSize": 100},
            )["result"]
            rows.extend(info["data"])
            if len(rows) >= info["totalRows"]:
                break
        return summary(
            dict(devices=len(rows), online=sum(i.get("status") == 10 for i in rows)),
            [r.get("name", "") for r in rows],
        )
    raise ServiceError("지원하지 않는 서비스입니다.")


def smart(c, item):
    """Only accept handles of devices reported by this connection, return selected counters."""
    import hashlib

    if not re.fullmatch("[a-zA-Z0-9,-]+", c.secret):
        raise ServiceError("세션 ID를 확인하세요.")

    def rpc(method, params):
        answer = c.exchange(
            "/rpc.php",
            body=json.dumps(
                dict(service="Smart", method=method, params=params)
            ).encode(),
            headers={
                "Content-Type": "application/json",
                "Cookie": "X-OPENMEDIAVAULT-SESSIONID=" + c.secret,
            },
        )
        if answer.get("error") or answer.get("response") is None:
            raise ServiceError("SMART 조회 권한과 장치를 확인하세요.")
        return answer["response"]

    items = []
    for row in rpc("enumerateDevices", None)[:100]:
        path = row.get("canonicaldevicefile", "")
        if not re.fullmatch(r"/dev/[a-zA-Z0-9._-]{1,90}", path):
            continue
        key = hashlib.sha256(path.encode()).hexdigest()
        name = (row.get("devicename", path) + " " + str(row.get("model", ""))).strip()[
            :80
        ]
        items.append(dict(id=key, name=name))
        if item == key:
            output = rpc("getExtendedInformation", dict(devicefile=path))

            def counter(pattern, limit):
                m = re.search(pattern, output, re.I | re.M)
                if m:
                    n = int(m[1].replace(",", ""))
                    if n <= limit:
                        return n

            hours = counter(r"^\s*Power On Hours:\s*([\d,]+)", 999999)
            if hours is None:
                hours = counter(
                    r"^\s*9\s+Power_On_Hours\S*\s+(?:\S+\s+){5,7}?(\d+)(?:\s|$)", 999999
                )
            wear = counter(
                r"^\s*Percentage Used(?: Endurance Indicator)?:\s*(\d+)%", 255
            )
            return dict(
                name=name,
                hours=hours,
                wear=wear,
                note=str(row.get("overallstatus", ""))[:50]
                + " · "
                + str(row.get("temperature") or "—")
                + " °C",
            )
    if item:
        raise ServiceError("장치 목록을 다시 확인하세요.")
    return dict(items=items)
