"""Fixed service operations for the dock. All network connections use validated addresses."""

import json
import re
import secrets
import socket
import time
from urllib.parse import quote
from contextlib import closing
from app.integrations.transport import ServiceError
from app.services.monitoring import secure_tls_context
from .additional import basic
from .network import internal

JSON = {"Content-Type": "application/json"}
CLOUD = {"openai", "gemini", "claude"}
PROVIDERS = CLOUD | {"ollama", "openwebui"}


def auth(c, k):
    if k == "gemini":
        return {"x-goog-api-key": c.secret}
    if k == "claude":
        return {"x-api-key": c.secret, "anthropic-version": "2023-06-01"}
    return {"Authorization": "Bearer " + c.secret} if c.secret else {}


def get_models(c, k):
    if k in CLOUD:
        data = c.get(
            "/v1beta/models" if k == "gemini" else "/v1/models", headers=auth(c, k)
        )
        if k == "gemini":
            return [
                r["name"].removeprefix("models/")
                for r in data["models"]
                if "generateContent" in r.get("supportedGenerationMethods", [])
            ]
        return [r["id"] for r in data["data"]]
    from .network import models

    return [row[0] for row in models(c, k)]


def mqtt(c, scope, command=""):
    user, topic = scope.split("/", 1)
    tls = c.url.scheme == "https"
    port = 8883 if tls else 1883
    addr = internal(c, port)[0]

    def utf(value):
        raw = value.encode()
        return len(raw).to_bytes(2, "big") + raw

    def send(op, payload):
        n = len(payload)
        header = bytearray([op])
        while True:
            n, x = divmod(n, 128)
            header.append(x + (128 if n else 0))
            if not n:
                break
        sock.sendall(header + payload)

    def take(size):
        data = b""
        while len(data) < size:
            left = c.deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError()
            sock.settimeout(min(4, left))
            r = sock.recv(size - len(data))
            if not r:
                raise ServiceError("MQTT 연결 종료")
            data += r
        return data

    def receive():
        kind = take(1)[0] >> 4
        n = 0
        for i in range(4):
            b = take(1)[0]
            n += (b & 127) << (7 * i)
            if b < 128 and n < 65536:
                return kind, take(n)
        raise ServiceError("MQTT 메시지가 너무 큽니다.")

    raw = c.connect([addr], port)
    with closing(
        secure_tls_context().wrap_socket(raw, server_hostname=c.url.hostname)
        if tls
        else raw
    ) as sock:
        send(
            16,
            utf("MQTT")
            + b"\x04\xc2\x00\x0f"
            + utf("dock" + secrets.token_hex(6))
            + utf(user)
            + utf(c.secret),
        )
        if receive() != (2, b"\0\0"):
            raise ServiceError("MQTT 인증을 확인하세요.")
        if command:
            if command not in ("ON", "OFF"):
                raise ServiceError("지원하지 않는 명령입니다.")
            send(
                50,
                utf(topic + "/set")
                + b"\0\x01"
                + json.dumps({"state": command}).encode(),
            )
            if receive() != (4, b"\0\x01"):
                raise ServiceError("브로커 확인 실패")
            send(224, b"")
            return
        send(130, b"\0\x01" + utf(topic) + b"\0")
        for _ in range(4):
            try:
                op, data = receive()
            except socket.timeout:
                return None
            if op == 9 and data[-1] == 128:
                raise ServiceError("구독 권한을 확인하세요.")
            if op == 3 and data.startswith(utf(topic)):
                send(224, b"")
                return data[len(utf(topic)) :].decode()
        return None


def transmission(c, user, method="torrent-get", ids=None):
    args = (
        {"ids": ids}
        if ids
        else {"fields": ["id", "name", "status", "percentDone", "rateDownload"]}
    )
    kw = dict(
        body=json.dumps(dict(method=method, arguments=args)).encode(),
        auth=basic(user, c.secret),
    )
    value = c.exchange("/transmission/rpc", **kw, headers=JSON, mode="transmission")
    if isinstance(value, str) and re.fullmatch(r"[\w-]{1,200}", value):
        value = c.exchange(
            "/transmission/rpc",
            **kw,
            headers={**JSON, "X-Transmission-Session-Id": value},
        )
    if not isinstance(value, dict) or value.get("result") != "success":
        raise ServiceError("Transmission RPC 응답을 확인하세요.")
    return value["arguments"].get("torrents", [])


def jobs(c, user):
    rows = c.get(
        "/api/json",
        auth=basic(user, c.secret),
        query={"tree": "jobs[name,color,buildable]"},
    )["jobs"]
    return [
        v
        for v in rows
        if v.get("name") not in ("", ".", "..")
        and re.fullmatch(r"[\w .()-]{1,160}", v["name"])
    ]


def controls(c, k, scope, action, item):
    if k == "jenkins":
        rows = jobs(c, scope)
        if action == "list":
            return [
                dict(
                    id=r["name"],
                    name=r["name"],
                    state=r.get("color"),
                    actions=["build"] if r.get("buildable", True) else [],
                )
                for r in rows
            ]
        if action == "build" and item in [
            r["name"] for r in rows if r.get("buildable", True)
        ]:
            c.exchange(
                "/job/" + quote(item, safe="") + "/build",
                auth=basic(scope, c.secret),
                body=b"",
                mode="empty",
            )
            return []
    if k == "transmission":
        rows = transmission(c, scope)
        if action == "list":
            return [
                dict(
                    id=str(r["id"]),
                    name=r["name"],
                    state=str(round(r["percentDone"] * 100)) + "%",
                    actions=["resume" if r["status"] == 0 else "pause"],
                )
                for r in rows
            ]
        if action in ("resume", "pause") and any(str(r["id"]) == item for r in rows):
            transmission(
                c,
                scope,
                "torrent-start" if action == "resume" else "torrent-stop",
                [int(item)],
            )
            return []
    if k == "zigbee":
        if action == "list":
            return [
                dict(id="device", name=scope.split("/", 1)[1], actions=["ON", "OFF"])
            ]
        if item == "device" and action in ("ON", "OFF"):
            mqtt(c, scope, action)
            return []
    raise ServiceError("실행 대상을 다시 선택하세요.")


def platform(c, conf, options):
    from .adapters import summary

    k = conf["platform"]
    scope = conf.get("scope", "")

    def get(path, **query):
        return c.get(path, auth="Bearer " + c.secret if c.secret else None, query=query)

    if k in CLOUD:
        rows = get_models(c, k)
        return summary(dict(models=len(rows)), rows)
    if k == "jenkins":
        rows = jobs(c, scope)
        return summary(
            dict(
                jobs=len(rows),
                running=sum("anime" in r.get("color", "") for r in rows),
                failed=sum(r.get("color") == "red" for r in rows),
            ),
            [r["name"] + " · " + r.get("color", "") for r in rows],
        )
    if k == "flux":
        rows = get(
            "/apis/kustomize.toolkit.fluxcd.io/v1/namespaces/"
            + scope
            + "/kustomizations"
        )["items"]
        ok = sum(
            any(
                v["type"] == "Ready" and v["status"] == "True"
                for v in r.get("status", {}).get("conditions", [])
            )
            for r in rows
        )
        return summary(
            dict(total=len(rows), ready=ok, drift=len(rows) - ok),
            [
                r["metadata"]["name"]
                + " · "
                + r.get("status", {}).get("lastAppliedRevision", "대기")
                for r in rows
            ],
        )
    if k == "longhorn":
        rows = get("/v1/volumes")["data"]
        return summary(
            dict(
                volumes=len(rows),
                degraded=sum(r["robustness"] in ("degraded", "faulted") for r in rows),
                size=sum(int(r["size"]) for r in rows) / 2**30,
            ),
            [r["name"] + " · " + r["state"] + " · " + r["robustness"] for r in rows],
        )
    if k == "ceph":
        d = c.exchange(
            "/api/health/minimal",
            auth="Bearer " + c.secret,
            accept="application/vnd.ceph.api.v1.0+json",
        )
        m = d["osd_map"]
        s = d["df"]["stats"]
        return summary(
            dict(
                osds=m["num_osds"],
                up=m["num_up_osds"],
                usage=100 * s["total_used_bytes"] / max(s["total_bytes"], 1),
            ),
            [d["health"]["status"]],
        )
    if k == "openwrt":
        d = c.exchange(
            "/ubus",
            body=json.dumps(
                {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "call",
                    "params": [c.secret, "system", "info", {}],
                }
            ).encode(),
            headers=JSON,
        )["result"][1]
        m = d["memory"]
        return summary(
            dict(
                uptime=d["uptime"] / 3600,
                load=d["load"][0] / 65536,
                memory=100 * (1 - m.get("available", m["free"]) / m["total"]),
            )
        )
    if k == "mikrotik":
        rows = c.get("/rest/interface", auth=basic(scope, c.secret))
        rx = lambda r: int(r.get("rx-byte", 0))
        tx = lambda r: int(r.get("tx-byte", 0))
        return summary(
            dict(
                ports=len(rows),
                up=sum(str(v["running"]).lower() == "true" for v in rows),
                rx=sum(map(rx, rows)) / 2**20,
                tx=sum(map(tx, rows)) / 2**20,
            ),
            [
                r["name"] + f" · ↓ {rx(r) / 2**20:.1f} ↑ {tx(r) / 2**20:.1f} MiB"
                for r in rows
            ],
            interfaces=[dict(name=v["name"], rx=rx(v), tx=tx(v)) for v in rows[:128]],
        )
    if k in ("mosquitto", "zigbee"):
        msg = mqtt(c, scope)
        if msg is None:
            return summary(
                dict(received=0),
                ["4초 안에 수신된 메시지가 없습니다. retained 메시지를 확인하세요."],
            )
        if k == "mosquitto":
            return summary(
                dict(
                    received=1,
                    bytes=len(msg.encode()),
                    value=float(msg) if re.fullmatch(r"-?\d+(?:\.\d+)?", msg) else None,
                ),
                [msg],
            )
        d = json.loads(msg)
        return summary(
            dict(
                on=int(d["state"] == "ON") if "state" in d else None,
                **{k: d.get(k) for k in ("battery", "temperature", "linkquality")},
            ),
            [str(d.get("state", ""))],
        )
    if k == "wazuh":
        d = get("/agents/summary/status")["data"]
        m = d.get("connection", d)
        return summary(
            dict(
                total=m.get("total", d.get("total")),
                active=m["active"],
                disconnected=m["disconnected"],
            )
        )
    if k == "crowdsec":
        rows = c.get("/v1/decisions", headers={"X-Api-Key": c.secret}) or []
        return summary(
            dict(
                total=len(rows),
                bans=sum(r["type"] == "ban" for r in rows),
                captcha=sum(r["type"] == "captcha" for r in rows),
            ),
            [r["type"] + " · " + r.get("scenario", "") for r in rows],
        )
    if k == "backrest":
        d = c.exchange(
            "/v1.Backrest/GetConfig",
            headers={**auth(c, k), **JSON, "Connect-Protocol-Version": "1"},
            body=b"{}",
        )
        return summary(
            dict(plans=len(d.get("plans", [])), repos=len(d.get("repos", []))),
            [v["id"] for v in d.get("plans", [])],
        )
    if k == "duplicati":
        rows = get("/api/v1/backups")
        stats = [r["Backup"].get("Metadata") or {} for r in rows]
        return summary(
            dict(
                total=len(rows),
                errors=sum(
                    str(s.get("LastBackupHasError")).lower() == "true" for s in stats
                ),
                completed=sum(bool(s.get("LastBackupDate")) for s in stats),
            ),
            [
                r["Backup"]["Name"] + " · " + s.get("LastBackupDate", "대기")
                for r, s in zip(rows, stats)
            ],
        )
    if k == "jdownloader":
        c.local_only = True
        raw = c.get(
            "/downloadsV2/queryPackages",
            query={
                "queryParams": json.dumps(
                    dict(bytesLoaded=True, bytesTotal=True, speed=True, maxResults=100)
                )
            },
            headers=auth(c, k),
        )
        rows = raw.get("data", []) if isinstance(raw, dict) else raw
        total = sum(max(0, r.get("bytesTotal", 0)) for r in rows)
        return summary(
            dict(
                packages=len(rows),
                progress=100 * sum(r.get("bytesLoaded", 0) for r in rows) / total
                if total
                else None,
                speed=sum(r.get("speed", 0) for r in rows) / 1024,
            ),
            [r["name"] for r in rows],
        )
    if k == "transmission":
        rows = transmission(c, scope)
        return summary(
            dict(
                total=len(rows),
                active=sum(r["status"] == 4 for r in rows),
                speed=sum(r["rateDownload"] for r in rows) / 1024,
                progress=sum(r["percentDone"] for r in rows) * 100 / max(len(rows), 1),
            ),
            [r["name"] + f" · {r['percentDone']:.0%}" for r in rows],
        )
    if k == "prowlarr":
        headers = {"X-Api-Key": c.secret}
        rows = c.get("/api/v1/indexer", headers=headers)
        errors = c.get("/api/v1/indexerstatus", headers=headers)
        return summary(
            dict(
                total=len(rows),
                enabled=sum(v["enable"] for v in rows),
                errors=len(errors),
            ),
            [v["name"] for v in rows],
        )
    if k == "komga":
        a = basic(scope, c.secret)
        d = c.get("/api/v1/series", auth=a, query={"size": 24})
        return summary(
            dict(
                libraries=len(c.get("/api/v1/libraries", auth=a)),
                series=d["totalElements"],
            ),
            [v["name"] for v in d["content"]],
        )
    if k == "calibre":
        xml = c.exchange(
            "/opds/new",
            auth=basic(scope, c.secret),
            mode="xml",
            accept="application/atom+xml",
        )
        rows = [r.findtext("{*}title") or "" for r in xml.findall("{*}entry")]
        return summary(dict(books=len(rows)), rows)
    if k == "talk":
        rows = c.get(
            "/ocs/v2.php/apps/spreed/api/v4/room",
            auth=basic(scope, c.secret),
            headers={"OCS-APIRequest": "true"},
            query={"format": "json"},
        )["ocs"]["data"]
        return summary(
            dict(
                rooms=len(rows),
                unread=sum(r.get("unreadMessages", 0) for r in rows),
                mentions=sum(bool(r.get("unreadMention")) for r in rows),
            ),
            [v["displayName"] + " · " + str(v.get("unreadMessages", 0)) for v in rows],
        )
    if k == "forgeactions":
        raw = c.get(
            "/api/v1/repos/" + scope + "/actions/runs",
            auth="token " + c.secret,
            query={"limit": 50},
        )
        rows = (
            raw.get("workflow_runs", raw.get("runs", []))
            if isinstance(raw, dict)
            else raw
        )
    elif k == "n8n":
        rows = c.get(
            "/api/v1/executions",
            headers={"X-N8N-API-KEY": c.secret},
            query={"limit": 50},
        )["data"]
    else:
        raise ServiceError("알 수 없는 서비스입니다.")
    values = [r.get("conclusion") or r.get("status", "") for r in rows]
    return summary(
        {
            ("runs" if k == "forgeactions" else "total"): len(rows),
            ("failed" if k == "forgeactions" else "errors"): sum(
                s in ("failure", "error", "failed", "crashed") for s in values
            ),
            "active": sum(
                s in ("running", "queued", "in_progress", "waiting") for s in values
            ),
        },
        [
            str(r.get("name") or r.get("workflowId") or r.get("id")) + " · " + s
            for r, s in zip(rows, values)
        ],
    )
