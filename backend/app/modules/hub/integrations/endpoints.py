"""Bounded provider operations. All paths stay within the configured integration."""

import base64
import hashlib
import json
import re
import secrets
from datetime import datetime, timezone
from urllib.parse import urlsplit

from fastapi import HTTPException

from .connector import require

KINDS = {
    "netbird",
    "cnpg",
    "searxng",
    "changedetection",
    "guacamole",
    "keycloak",
    "wakapi",
}


def public_url(value):
    u = urlsplit(str(value or ""))
    return (
        str(value)[:2048]
        if u.scheme in ("https", "http")
        and u.hostname
        and not u.username
        and not u.password
        and "\\" not in str(value)
        else ""
    )


def item(name, detail="", **kw):
    return dict(name=str(name)[:180], detail=str(detail)[:500], **kw)


def collect(c, k, conf, key=""):
    auth = "Bearer " + c.secret if c.secret else None
    scope = conf.get("scope", "")
    rows = []
    if k == "netbird":
        peers = c.get("/api/peers", auth="Token " + c.secret)
        online = sum(bool(r.get("connected")) for r in peers)
        metrics = dict(peers=len(peers), online=online, offline=len(peers) - online)
        for r in sorted(peers, key=lambda x: bool(x.get("connected")))[:250]:
            rows.append(
                item(
                    r.get("name") or r["ip"],
                    " · ".join(
                        str(v or "—")
                        for v in (
                            r.get("ip"),
                            r.get("os"),
                            r.get("version"),
                            r.get("last_seen"),
                        )
                    ),
                    state="연결" if r.get("connected") else "오프라인",
                )
            )
    elif k == "cnpg":
        clusters = c.get(
            "/apis/postgresql.cnpg.io/v1/namespaces/" + scope + "/clusters", auth=auth
        )["items"]
        metrics = dict(clusters=len(clusters), ready=0, instances=0, replicas=0)
        for r in clusters:
            status = r.get("status") or {}
            total = r["spec"].get("instances", 1)
            ready = status.get("readyInstances", 0)
            primary = status.get("currentPrimary")
            healthy = status.get("instancesStatus", {}).get("healthy", [])
            replicas = (
                sum(p != primary for p in healthy)
                if primary and healthy
                else max(0, ready - 1)
            )
            metrics["instances"] += total
            metrics["ready"] += ready
            metrics["replicas"] += replicas
            rows.append(
                item(
                    r["metadata"]["name"],
                    f"기본 {primary or '—'} · 준비 {ready}/{total} · 복제본 {replicas} · "
                    + ", ".join(healthy),
                    state=status.get("phase", "—"),
                )
            )
    elif k == "keycloak":
        clients = c.get("/admin/realms/" + scope + "/client-session-stats", auth=auth)
        metrics = dict(clients=len(clients), active=0, offline=0)
        for r in clients:
            active = int(r.get("active", 0))
            offline = int(r.get("offline", 0))
            rows.append(item(r["clientId"], f"활성 {active} · 오프라인 {offline}"))
            metrics["active"] += active
            metrics["offline"] += offline
    elif k == "changedetection":
        kw = {"headers": {"x-api-key": c.secret}}
        if key:
            require(re.fullmatch(r"[\da-fA-F-]{32,36}", key))
            history = c.get("/api/v1/watch/" + key + "/history", **kw)
            rows = [
                item(
                    datetime.fromtimestamp(int(ts), timezone.utc).isoformat(),
                    "변경 감지",
                )
                for ts in sorted(history, key=int, reverse=True)[:100]
            ]
            metrics = dict(changes=len(history))
        else:
            watches = c.get("/api/v1/watch", **kw)
            metrics = dict(watches=len(watches), unread=0, errors=0)
            for uid, r in watches.items():
                unread = bool(
                    r.get("last_changed")
                    and (not r.get("viewed", True) or r.get("unviewed"))
                )
                metrics["unread"] += int(unread)
                metrics["errors"] += int(bool(r.get("last_error")))
                rows.append(
                    item(
                        r.get("title") or urlsplit(r.get("url", "")).hostname or uid,
                        "확인 필요"
                        if r.get("last_error")
                        else ("새 변경" if unread else "감시 중"),
                        id=uid,
                        at=int(r.get("last_changed") or 0),
                    )
                )
            rows.sort(key=lambda r: -r["at"])
    elif k == "searxng":
        if key:
            result = c.get(
                "/search", auth=auth, query={"q": key[:300], "format": "json"}
            )
            rows = [
                item(r["title"], r.get("content", ""), url=url)
                for r in result["results"][:40]
                if (url := public_url(r.get("url")))
            ]
            metrics = dict(results=len(rows))
        else:
            engines = c.get("/config", auth=auth)["engines"]
            metrics = dict(
                engines=len(engines), active=sum(not v.get("disabled") for v in engines)
            )
            rows = [item(v["name"]) for v in engines if not v.get("disabled")]
    elif k == "wakapi":
        data = c.get(
            "/api/compat/wakatime/v1/users/current/stats/last_7_days",
            auth="Basic " + base64.b64encode(c.secret.encode()).decode(),
        )["data"]
        metrics = dict(
            hours=round(float(data["total_seconds"]) / 3600, 2),
            projects=len(data["projects"]),
        )
        for p in data["projects"]:
            mins = int(p["total_seconds"]) // 60
            rows.append(
                item(
                    p["name"],
                    f"{mins // 60}시간 {mins % 60}분",
                    seconds=int(p["total_seconds"]),
                )
            )
    elif k == "guacamole":
        source, number = scope.split("/")
        c.exchange("/api/languages", auth=auth, mode="bytes", cap=256000)
        code = (
            base64.urlsafe_b64encode((number + "\0c\0" + source).encode())
            .decode()
            .rstrip("=")
        )
        metrics = dict(online=1)
        rows = [
            item(
                scope,
                "Guacamole 로그인 후 연결",
                url=public_url(str(conf["base_url"]).rstrip("/") + "/#/client/" + code),
            )
        ]
    else:
        raise HTTPException(422)
    return dict(items=rows[:250], metrics=metrics)


def kubernetes(c, scope, auth):
    ns = "/namespaces/" + scope if scope else ""

    def fetch(path):
        return c.get(path, auth=auth, query={"limit": 300})

    data = [
        fetch(prefix + ns + "/" + kind)
        for prefix, kind in [
            ("/api/v1", "pods"),
            ("/api/v1", "services"),
            ("/apis/apps/v1", "deployments"),
        ]
    ]
    pods, services, deployments = [part["items"] for part in data]

    def matches(p, obj, selector, expressions=()):
        if p["metadata"].get("namespace") != obj["metadata"].get("namespace") or not (
            selector or expressions
        ):
            return False
        labels = p["metadata"].get("labels", {})
        for expr in expressions:
            k, op = expr["key"], expr["operator"]
            inside = labels.get(k) in expr.get("values", [])
            if not {
                "In": inside,
                "NotIn": not inside,
                "Exists": k in labels,
                "DoesNotExist": k not in labels,
            }.get(op, False):
                return False
        return all(labels.get(k) == v for k, v in (selector or {}).items())

    items = []
    for p in pods:
        meta = p["metadata"]
        deploy = [
            d["metadata"]["name"]
            for d in deployments
            if matches(
                p,
                d,
                d["spec"]["selector"].get("matchLabels"),
                d["spec"]["selector"].get("matchExpressions", []),
            )
        ]
        svc = [
            s["metadata"]["name"]
            for s in services
            if matches(p, s, s["spec"].get("selector"))
        ]
        items.append(
            item(
                meta["name"],
                meta.get("namespace", "default"),
                state=p["status"]["phase"],
                deploy=deploy,
                services=svc,
            )
        )
    return dict(
        items=items,
        partial=any(row["metadata"].get("continue") for row in data),
        metrics=dict(
            pods=len(pods), services=len(services), deployments=len(deployments)
        ),
    )


def explore(c, k, conf, p):
    auth = "Bearer " + c.secret if c.secret else None
    scope = conf.get("scope", "")
    if k in KINDS:
        return collect(c, k, conf, p.item)
    if k == "kubernetes":
        return kubernetes(c, scope, auth)
    if k == "github":
        header = {"User-Agent": "CatppuccinDock"}
        if p.item == "reviews":
            result = c.get(
                "/search/issues",
                auth=auth,
                headers=header,
                query={"q": "is:open is:pr repo:" + scope + " review-requested:@me"},
            )
            return dict(
                metrics=dict(reviews=result["total_count"]),
                items=[
                    item(r["title"], url=public_url(r["html_url"]))
                    for r in result["items"]
                ],
            )
        r = c.get("/repos/" + scope + "/releases/latest", auth=auth, headers=header)
        return dict(
            tag=r["tag_name"][:180],
            notes=(r.get("body") or "")[:6000],
            url=public_url(r.get("html_url")),
        )
    if k == "alloy":
        from app.modules.sources.fleet import inspect_source

        return inspect_source(c, dict(conf, platform=k), {})
    if k == "loki":
        from app.modules.sources.adapters import loki

        return loki(c, conf, {})
    if k == "openwebui":
        result = c.get("/api/v1/knowledge/", auth=auth)
        return dict(
            items=[
                item(r["name"], id=r["id"])
                for r in (result["items"] if isinstance(result, dict) else result)[:150]
            ]
        )
    if k == "homeassistant":
        require(
            re.fullmatch(
                r"(?:switch|scene|sensor|climate|light|input_boolean|input_number|number)\.[a-z0-9_]+", scope
            )
        )
        value = c.get("/api/states/" + scope, auth=auth)
        attr = value.get("attributes", {})
        return dict(
            entity=scope,
            value=value["state"],
            low=attr.get("min", 0),
            high=attr.get("max", 100),
            step=attr.get("step", 1),
        )
    raise HTTPException(422, "지원하지 않는 연결입니다.")


def multipart(name, filename, data, mime, fields):
    boundary = "Dock" + secrets.token_hex(20)
    parts = []
    for k, v in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        )
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\nContent-Type: {mime}\r\n\r\n'.encode()
    )
    return dict(
        body=b"".join(parts + [data, f"\r\n--{boundary}--\r\n".encode()]),
        headers={"Content-Type": "multipart/form-data; boundary=" + boundary},
    )


def mutate(c, k, conf, p):
    auth = "Bearer " + c.secret
    if k == "homeassistant" and p.action == "operate":
        value = explore(c, k, conf, p)
        require(value["entity"] == p.item)
        domain = p.item.split(".")[0]
        data = dict(entity_id=p.item)
        if domain in ("number", "input_number"):
            require(re.fullmatch(r"-?[0-9]{1,8}(?:\.[0-9]{1,8})?", p.question))
            amount = float(p.question)
            require(value["low"] <= amount <= value["high"])
            data["value"] = amount
            action = "set_value"
        else:
            require(domain in ("scene","switch","light","input_boolean") and (domain!="scene" or p.question=="on") and p.question in ("on", "off"))
            action = "turn_" + p.question
        c.exchange(
            f"/api/services/{domain}/{action}",
            auth=auth,
            body=json.dumps(data).encode(),
            headers={"Content-Type": "application/json"},
        )
    elif k == "openwebui" and p.action == "attach":
        require(re.fullmatch(r"[a-zA-Z0-9_-]{1,72}", p.item) and p.context.strip())
        require(any(r["id"] == p.item for r in explore(c, k, conf, p)["items"]))
        params = multipart(
            "file",
            "dock-" + secrets.token_hex(5) + ".md",
            p.context.encode(),
            "text/markdown",
            {},
        )
        file = c.exchange(
            "/api/v1/files/",
            auth=auth,
            query={"process_in_background": "false"},
            **params,
        )
        require(file.get("id") and not file.get("error"))
        try:
            c.exchange(
                "/api/v1/knowledge/" + p.item + "/file/add",
                auth=auth,
                body=json.dumps({"file_id": file["id"]}).encode(),
                headers={"Content-Type": "application/json"},
            )
        except Exception:
            raise HTTPException(
                502,
                "업로드는 완료됐습니다. Open WebUI에서 파일 처리와 지식 베이스 연결을 확인하세요.",
            ) from None
    elif k in ("immich", "stirlingpdf") and p.action == "dropfile":
        require(re.fullmatch(r"[\w.() -]{1,180}", p.item))
        try:
            data = base64.b64decode(p.payload, validate=True)
        except ValueError:
            raise HTTPException(422, "파일을 확인하세요.") from None
        require(0 < len(data) <= 1024**2)
        now = datetime.now(timezone.utc).isoformat()
        if k == "immich":
            ext = (
                "jpg"
                if data.startswith(b"\xff\xd8\xff")
                else "png"
                if data.startswith(b"\x89PNG\r\n\x1a\n")
                else ""
            )
            require(ext)
            headers = {"x-api-key": c.secret}
            version = c.get("/api/server/version", headers=headers)
            fields = dict(fileCreatedAt=now, fileModifiedAt=now)
            if int(version["major"]) < 3:
                fields.update(
                    deviceAssetId=hashlib.sha256(data).hexdigest(),
                    deviceId="CatppuccinDock",
                )
            params = multipart(
                "assetData",
                p.item.rsplit(".", 1)[0] + "." + ext,
                data,
                "image/jpeg" if ext == "jpg" else "image/png",
                fields,
            )
            params["headers"]["x-api-key"] = c.secret
            c.exchange("/api/assets", **params)
        else:
            require(data.startswith(b"%PDF-"))
            params = multipart(
                "fileInput",
                "dock.pdf",
                data,
                "application/pdf",
                dict(
                    imageFormat="png",
                    singleOrMultiple="single",
                    colorType="color",
                    dpi=96,
                    pageNumbers="1",
                ),
            )
            params["headers"]["X-API-KEY"] = c.secret
            result = c.exchange(
                "/api/v1/convert/pdf/img",
                mode="bytes",
                accept="*/*",
                cap=4 * 1024**2,
                **params,
            )
            require(result.startswith(b"\x89PNG\r\n\x1a\n"))
            return result
    else:
        raise HTTPException(422, "지원하지 않는 동작입니다.")
    return {"ok": True}
