"""Bounded inventory and measurements for the dock. Never return raw payloads."""

import hashlib
import hmac
import re
import time

from app.integrations.transport import ServiceError
from .additional import basic
from .fleet import rows


def tuya(c, scope):
    client, device = scope.split("/")

    def call(path, token="", query=None):
        stamp = str(int(time.time() * 1000))
        suffix = "?grant_type=1" if query else ""
        canonical = "GET\n" + hashlib.sha256(b"").hexdigest() + "\n\n" + path + suffix
        signature = (
            hmac.new(
                c.secret.encode(),
                (client + token + stamp + canonical).encode(),
                hashlib.sha256,
            )
            .hexdigest()
            .upper()
        )
        headers = {
            "client_id": client,
            "t": stamp,
            "sign": signature,
            "sign_method": "HMAC-SHA256",
        }
        if token:
            headers["access_token"] = token
        data = c.get(path, headers=headers, query=query)
        if not data.get("success"):
            raise ServiceError("Tuya 리전, 장치와 읽기 권한을 확인하세요.")
        return data["result"]

    token = call("/v1.0/token", query={"grant_type": "1"})["access_token"]
    if not re.fullmatch(r"[\w.-]{1,512}", token):
        raise ServiceError("인증 응답을 확인하세요.")
    return rows(call("/v1.0/devices/" + device + "/status", token))


def connected(c, conf, opts):
    from .adapters import summary

    k, scope, secret = conf["platform"], conf.get("scope", ""), c.secret
    auth = "Bearer " + secret if secret else None

    def get(path, **params):
        return c.get(path, auth=auth, query=params or None)

    if k == "lxd":
        data = rows(get("/1.0/instances", recursion=1), "metadata")
        return summary(
            dict(
                instances=len(data), running=sum(x["status"] == "Running" for x in data)
            ),
            [x["name"] for x in data],
        )
    if k == "pdm":
        data = rows(
            c.get("/api2/json/resources/list", auth=f"PDMAPIToken={scope}:{secret}"),
            "data",
        )
        items = (
            [v for r in data for v in rows(r["resources"])]
            if data and "resources" in data[0]
            else data
        )
        return summary(
            dict(
                resources=len(items),
                online=sum(x.get("status") in ("running", "online") for x in items),
            ),
            [x.get("name") or x.get("id") for x in items],
        )
    if k == "zerotier":
        items = rows(get(f"/api/v1/network/{scope}/member"))
        return summary(
            dict(
                members=len(items),
                online=sum(bool(r.get("online")) for r in items),
                allowed=sum(bool(r["config"]["authorized"]) for r in items),
            )
        )
    if k == "tempo":
        items = rows(get("/api/search", limit=50).get("traces", []))
        return summary(
            dict(
                traces=len(items),
                latency=max(
                    (float(x.get("durationMs", 0)) for x in items), default=None
                ),
            )
        )
    if k == "openobserve":
        org, user = scope.split("/")
        items = rows(
            c.get(
                f"/api/{org}/streams",
                auth=basic(user, secret),
                query={"fetchSchema": "false"},
            ),
            "list",
        )
        return summary(
            dict(
                streams=len(items),
                logs=sum(x.get("stream_type") == "logs" for x in items),
            ),
            [r["name"] for r in items],
        )
    if k == "gatus":
        items = rows(get("/api/v1/endpoints/statuses"))
        results = [r["results"][-1]["success"] for r in items if r.get("results")]
        return summary(
            dict(
                endpoints=len(items),
                passing=results.count(True),
                failing=results.count(False),
            ),
            [r["name"] for r in items],
        )
    if k == "nexus":
        items = rows(c.get("/service/rest/v1/repositories", auth=basic(scope, secret)))
        return summary(
            dict(
                repos=len(items),
                hosted=sum(x["type"] == "hosted" for x in items),
                proxy=sum(x["type"] == "proxy" for x in items),
            ),
            [r["name"] for r in items],
        )
    if k == "dependencytrack":
        items = rows(
            c.get(
                "/api/v1/project",
                headers={"X-Api-Key": secret},
                query={"pageSize": 100},
            )
        )
        return summary(
            dict(projects=len(items), active=sum(bool(x.get("active")) for x in items)),
            [x["name"] for x in items],
        )
    if k == "musicassistant":
        data = c.exchange(
            "/api",
            auth=auth,
            body=b'{"command":"players/all","args":{}}',
            headers={"Content-Type": "application/json"},
        )
        items = rows(data, "result", "players")
        return summary(
            dict(
                players=len(items),
                playing=sum(
                    x.get("playback_state", x.get("state")) == "playing" for x in items
                ),
            ),
            [x.get("display_name") or x.get("name") for x in items],
        )
    if k in ("lidarr", "readarr"):
        data = c.get(
            "/api/v1/queue", headers={"X-Api-Key": secret}, query={"pageSize": 100}
        )
        items = rows(data, "records")
        return summary(
            dict(
                queued=data["totalRecords"],
                errors=sum(
                    bool(r.get("errorMessage"))
                    or r.get("trackedDownloadStatus") == "error"
                    for r in items
                ),
            )
        )
    if k == "immichkiosk":
        start = time.monotonic()
        ready = (
            c.exchange("/health", mode="bytes", auth=auth, accept="text/plain").strip()
            == b"OK"
        )
        return summary(
            dict(ready=int(ready), latency=round((time.monotonic() - start) * 1000))
        )
    if k == "karakeep":
        items = rows(get("/api/v1/bookmarks", limit=50), "bookmarks")
        return summary(
            dict(
                bookmarks=len(items),
                archived=sum(bool(x.get("archived")) for x in items),
                stars=sum(bool(x.get("favourited")) for x in items),
            )
        )
    if k == "tuya":
        items = tuya(c, scope)
        return summary(
            dict(
                values=len(items),
                switches=sum(
                    r["code"].startswith("switch") and r["value"] is True for r in items
                ),
            )
        )
    if k == "smartthings":
        items = rows(get("/v1/devices"), "items")
        return summary(
            dict(
                devices=len(items),
                rooms=len({r["roomId"] for r in items if r.get("roomId")}),
            ),
            [x.get("label") or x["name"] for x in items],
        )
    if k == "iobroker":
        data = get("/get/" + scope)
        value = data["val"]
        if not isinstance(value, (bool, int, float)):
            raise ServiceError("숫자 또는 스위치 상태를 선택하세요.")
        return summary(dict(value=value, ack=int(bool(data.get("ack")))))
    if k == "deconz" and re.fullmatch(r"[a-zA-Z0-9_-]+", secret):
        items = rows(list(c.get("/api/" + secret + "/lights").values()))
        return summary(
            dict(
                lights=len(items),
                on=sum(bool(x["state"].get("on")) for x in items),
                reachable=sum(bool(x["state"].get("reachable")) for x in items),
            ),
            [x["name"] for x in items],
        )
    raise ServiceError("연결 종류와 인증 정보를 확인하세요.")
