"""Narrow provider actions with the same pinned transport as normal readings."""

import json, re, time
from fastapi import HTTPException
from app.integrations.transport import ServiceError


def check(ok):
    if not ok:
        raise HTTPException(422, "지원되는 연결과 대상을 확인하세요.")


def clean(c, value):
    text = str(value)[:40000]
    if c.secret:
        text = text.replace(c.secret, "•••")
    return re.sub(
        r"(?i)(bearer\s+|(?:secret|token|password|authorization|api[_-]?key)[\"']?\s*[:=]\s*[\"']?)[^\s,\"']+",
        r"\1•••",
        text,
    )


def mcp(c, p=None, write=False):
    headers = {"Content-Type": "application/json"}
    seq = 0

    def call(method, params=None, notice=False):
        nonlocal seq
        seq += 1
        body = dict(jsonrpc="2.0", method=method, params=params or {})
        if not notice:
            body["id"] = seq
        with c.response(
            "",
            headers=headers,
            auth="Bearer " + c.secret,
            accept="application/json, text/event-stream",
            body=json.dumps(body).encode(),
        ) as r:
            if r.status not in (200, 202, 204):
                raise ServiceError("MCP 요청 상태와 인증 정보를 확인하세요.")
            if notice:
                return
            sid = r.getheader("Mcp-Session-Id")
            if sid and re.fullmatch(r"[!-~]{1,256}", sid):
                headers["Mcp-Session-Id"] = sid
            if "event-stream" in r.getheader("Content-Type", ""):
                size = 0
                while size < 512000 and time.monotonic() < c.deadline:
                    line = r.readline(512001 - size)
                    if not line:
                        break
                    size += len(line)
                    if not line.startswith(b"data:") or not line[5:].strip():
                        continue
                    reply = json.loads(line[5:])
                    if reply.get("id") == seq and "result" in reply:
                        return reply["result"]
            else:
                raw = r.read(512001)
                if len(raw) <= 512000:
                    reply = json.loads(raw)
                    if reply.get("id") == seq and "result" in reply:
                        return reply["result"]
        raise ServiceError("MCP 응답을 해석할 수 없습니다.")

    version = "2025-06-18"
    meta = call(
        "initialize",
        dict(
            protocolVersion=version,
            capabilities={},
            clientInfo=dict(name="CatppuccinDock", version="1"),
        ),
    )
    version = meta["protocolVersion"]
    if not re.fullmatch(r"\d{4}-\d\d-\d\d", version):
        raise ServiceError()
    headers["MCP-Protocol-Version"] = version
    call("notifications/initialized", notice=True)
    caps = meta["capabilities"]
    tools = call("tools/list").get("tools", [])[:100] if "tools" in caps else []
    resources = (
        call("resources/list").get("resources", [])[:100] if "resources" in caps else []
    )
    if write:
        check(p.item in [t["name"] for t in tools])
        args = json.loads(p.context or "{}")
        check(isinstance(args, dict))
        result = call("tools/call", dict(name=p.item, arguments=args))
        return dict(
            text=clean(
                c,
                "\n".join(v.get("text", "") for v in result.get("content", []))
                or json.dumps(result.get("structuredContent"), ensure_ascii=False),
            ),
            error=bool(result.get("isError")),
        )
    if p and p.item:
        check(p.item in [r["uri"] for r in resources])
        result = call("resources/read", dict(uri=p.item))
        return dict(
            text=clean(c, "\n".join(v.get("text", "") for v in result["contents"]))
        )
    return dict(
        tools=[
            dict(
                name=t["name"],
                detail=clean(c, t.get("description", ""))[:350],
                schema=clean(
                    c, json.dumps(t.get("inputSchema", {}), ensure_ascii=False)
                )[:4000],
            )
            for t in tools
        ],
        resources=[dict(name=r["name"], uri=r["uri"]) for r in resources],
    )


def metadata(c, scope):
    mount, path = scope.split("/", 1)
    header = {"X-Vault-Token": c.secret}
    meta = c.get(f"/v1/{mount}/metadata/{path}", headers=header)["data"]
    token = c.get("/v1/auth/token/lookup-self", headers=header)["data"]
    versions = meta.get("versions", {})
    return dict(
        name=scope,
        version=int(meta["current_version"]),
        ttl=int(token.get("ttl") or 0),
        expiry=token.get("expire_time"),
        renewable=bool(token.get("renewable")),
        updated=meta["updated_time"],
        items=[
            dict(
                name=str(i),
                detail=v.get("created_time"),
                removed=bool(v.get("deletion_time") or v.get("destroyed")),
            )
            for i, v in sorted(versions.items(), key=lambda a: -int(a[0]))[:40]
        ],
    )


def summary(c, conf, options):
    from app.modules.sources.adapters import summary

    if conf["platform"] == "mcp":
        data = mcp(c)
        return summary(
            dict(tools=len(data["tools"]), resources=len(data["resources"])),
            [t["name"] for t in data["tools"]],
        )
    a = metadata(c, conf["scope"])
    return summary(dict(version=a["version"], ttl=a["ttl"]), [a["name"], a["updated"]])


def dashboard(c, k, conf, p):
    from .endpoints import public_url

    scope = conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None

    def get(path, **query):
        return c.get(path, auth=auth, query=query)

    if k == "mcp":
        return mcp(c, p)
    if k == "openbao":
        return metadata(c, scope)
    if k == "jsonapi":
        from ..workspace.studio import field_paths
        from itertools import islice

        doc = get("")
        safe = {}
        for item in islice(field_paths(doc), 300):
            path = item["name"]
            if item["state"] not in ("float", "int", "bool") or len(path) > 150:
                continue
            v = doc
            for key in path.split("."):
                v = v[int(key)] if isinstance(v, list) else v[key]
            if type(v) in (float, bool, int) and abs(v) <= 1e18:
                safe[path] = v
        paths = json.loads(p.context) if p.context else list(safe)
        check(isinstance(paths, list) and len(paths) <= 300)
        return dict(
            items=[
                dict(name=path, value=safe.get(path))
                for path in paths
                if isinstance(path, str)
            ]
        )
    if k == "pdm":
        groups = c.get(
            "/api2/json/resources/list", auth=f"PDMAPIToken={scope}:{c.secret}"
        )["data"]
        rows = []
        for g in groups:
            for r in g.get("resources", [g]):
                rows.append(
                    dict(
                        name=r.get("name") or r.get("id"),
                        cluster=g.get("remote") or r.get("remote") or g.get("name", ""),
                        kind=r.get("type"),
                        node=r.get("node"),
                        state=r.get("status"),
                        cpu=r.get("cpu"),
                        memory=r.get("mem", r.get("memory")),
                        capacity=r.get("maxmem"),
                    )
                )
        return dict(items=rows[:1500])
    if k == "grafana":
        uid, _, selected = scope.partition("/")
        d = get("/api/dashboards/uid/" + uid)["dashboard"]
        stack = list(d.get("panels", []))
        items = []
        while stack:
            panel = stack.pop()
            stack.extend(panel.get("panels") or [])
            if selected and str(panel.get("id")) != selected:
                continue
            for target in panel.get("targets", []):
                expr = target.get("expr")
                if (
                    expr
                    and not target.get("hide")
                    and len(expr) <= 1024
                    and (not c.secret or c.secret not in expr)
                ):
                    items.append(
                        dict(
                            name=panel.get("title", "") + " " + target.get("refId", ""),
                            expr=expr,
                        )
                    )
        return dict(name=d.get("title"), items=items[:100])
    if k == "authentik":
        data = get("/api/v3/core/applications/", page_size=100)
        return dict(
            items=[
                dict(
                    name=r["name"],
                    url=public_url(
                        r.get("meta_launch_url") or r.get("launch_url") or ""
                    ),
                    detail=r.get("group", ""),
                )
                for r in data["results"]
            ]
        )
    if k == "keycloak":
        base = "/admin/realms/" + scope
        stats = {r["clientId"]: r for r in get(base + "/client-session-stats")}
        clients = get(base + "/clients", max=150)
        return dict(
            items=[
                dict(
                    name=v["clientId"],
                    url=public_url(v.get("baseUrl") or v.get("rootUrl") or ""),
                    detail="활성 "
                    + str(stats.get(v["clientId"], {}).get("active", 0))
                    + " · 오프라인 "
                    + str(stats.get(v["clientId"], {}).get("offline", 0)),
                )
                for v in clients
                if v.get("enabled")
            ]
        )
    if k == "kubernetes":
        ns, _, name = p.item.partition("/")
        check(
            (not scope or ns == scope)
            and re.fullmatch("[a-z0-9-]+", ns)
            and re.fullmatch("[a-z0-9][a-z0-9.-]*", name)
        )
        base = "/api/v1/namespaces/" + ns
        path = base + "/pods/" + name
        pod = get(path)
        rows = pod["spec"]["containers"]
        if p.cursor:
            check(p.cursor in [r["name"] for r in rows])
            raw = c.exchange(
                path + "/log",
                auth=auth,
                query=dict(container=p.cursor, tailLines=100, limitBytes=32000),
                mode="bytes",
                accept="text/plain",
            )
            return dict(text=clean(c, raw.decode(errors="replace")))
        events = get(
            base + "/events",
            fieldSelector="involvedObject.uid=" + pod["metadata"]["uid"],
            limit=60,
        )
        return dict(
            name=name,
            items=[dict(name=v["name"], image=v["image"]) for v in rows],
            events=[clean(c, v.get("message", ""))[:500] for v in events["items"]],
        )
    raise HTTPException(422, "지원하지 않는 연결입니다.")


def operate(c, k, p):
    if k == "mcp":
        return mcp(c, p, True)
    check(
        k == "homeassistant"
        and re.fullmatch(r"(?i)(?:[0-9a-f]{2}:){5}[0-9a-f]{2}", p.item)
    )
    c.exchange(
        "/api/services/wake_on_lan/send_magic_packet",
        headers={"Content-Type": "application/json"},
        auth="Bearer " + c.secret,
        body=json.dumps({"mac": p.item}).encode(),
    )
    return {"ok": True}
