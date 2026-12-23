"""Read-only detail feeds. No request paths, credentials or raw payloads in cards."""

import json
from urllib.parse import quote
from fastapi import HTTPException
from pydantic import Field
from app.db.models import ServiceIntegration
from app.modules.base import Widget, Options
from app.modules.sources.catalog import logs, basic
from app.modules.sources.adapters import get, collector
from ..schemas import Key


def inspect_service(c, k, conf, p):
    scope = conf.get("scope", "")
    term = p.question.strip()[:160]
    rows = []

    def add(*parts):
        rows.append(" · ".join(str(v)[:400] for v in parts if v is not None)[:600])

    if k == "argocd":
        deployments = []
        for item in get(c, "/api/v1/applications")["items"][:100]:
            s = item.get("status", {})
            name = item["metadata"]["name"]
            add(
                name,
                s.get("sync", {}).get("status"),
                s.get("health", {}).get("status"),
                s.get("sync", {}).get("revision"),
            )
            for r in (s.get("history") or [])[-5:]:
                add(name, r.get("deployedAt"), r.get("revision"))
                if r.get("deployedAt"):
                    deployments.append(dict(
                        app=str(name)[:253], at=str(r["deployedAt"])[:64],
                        revision=str(r.get("revision") or "")[:160],
                    ))
    elif k == "flux":
        for group, kind in (
            ("kustomize/v1", "kustomizations"),
            ("helm/v2", "helmreleases"),
            ("source/v1", "gitrepositories"),
        ):
            g, v = group.split("/")
            try:
                items = get(
                    c, f"/apis/{g}.toolkit.fluxcd.io/{v}/namespaces/{scope}/{kind}"
                )["items"]
            except Exception:
                if kind == "kustomizations":
                    raise
                add(kind, "조회 불가")
                continue
            for r in items[:100]:
                s = r.get("status", {})
                ready = next(
                    (v for v in s.get("conditions", []) if v.get("type") == "Ready"), {}
                )
                add(
                    kind,
                    r["metadata"]["name"],
                    ready.get("status", "미확인"),
                    ready.get("reason"),
                    s.get("lastAppliedRevision")
                    or (s.get("artifact") or {}).get("revision"),
                )
    elif k == "harbor":
        user, proj = scope.split("/")
        path = "/api/v2.0/projects/" + proj + "/repositories"
        auth = basic(user, c.secret)
        if p.item:
            if not p.item.startswith(proj + "/") or any(
                t in ("", ".", "..") for t in p.item.split("/")
            ):
                raise HTTPException(422, "저장소를 확인하세요.")
            repo = quote(quote(p.item.split("/", 1)[1], safe=""), safe="")
            for a in c.get(
                path + "/" + repo + "/artifacts",
                auth=auth,
                query={"page_size": 100, "with_tag": "true"},
            ):
                add(
                    a["digest"],
                    ", ".join(t["name"] for t in a.get("tags") or []),
                    a.get("size"),
                    "bytes",
                    a.get("push_time"),
                )
        else:
            for r in c.get(path, auth=auth, query={"page_size": 100}):
                add(r["name"], r["artifact_count"], "images", r.get("update_time"))
    elif k == "tailscale":
        path = "/api/v2/tailnet/" + quote(scope, safe="") + "/devices"
        for r in c.get(path, auth=basic(c.secret, ""))["devices"][:200]:
            add(
                r["name"],
                r.get("os"),
                "승인" if r.get("authorized") else "미승인",
                r.get("lastSeen"),
                ", ".join(r.get("addresses", [])),
                ", ".join(r.get("enabledRoutes", [])),
            )
    elif k == "cloudflare":
        path = "/client/v4/accounts/" + scope.split("/")[0]
        for t in get(c, path + "/cfd_tunnel", {"is_deleted": "false", "per_page": 100})[
            "result"
        ]:
            add(t["name"], t["status"], len(t.get("connections") or []), "connections")
        for a in get(c, path + "/access/apps", {"per_page": 100})["result"]:
            add(a["name"], a.get("domain"), a.get("session_duration"))
            for v in a.get("policies") or []:
                add(a["name"], v.get("name"), v.get("decision"), v.get("precedence"))
    elif k == "otelcollector":
        r = collector(c, conf, {})
        rows = [f"{key} · {v:g}" for key, v in r["metrics"].items()] + r["details"]
    elif k == "victorialogs":
        raw = c.exchange(
            "/select/logsql/query",
            query={
                "query": json.dumps(term, ensure_ascii=False) if term else "*",
                "start": f"-{p.minutes}m",
                "limit": 60,
            },
            auth="Bearer " + c.secret if c.secret else None,
            mode="bytes",
            accept="application/stream+json",
            cap=512000,
        )
        for line in raw.splitlines()[:60]:
            r = json.loads(line)
            add(r.get("_time"), r.get("level"), r.get("_msg"))
    elif k == "opensearch":
        user, index = scope.split("/")
        records, n = logs(c, scope, term)
        add(n, "일치")
        if not term:
            stats = c.get(
                "/" + quote(index, safe="*") + "/_stats/docs,store",
                auth=basic(user, c.secret),
            )
            for idx, v in list(stats["indices"].items())[:100]:
                add(
                    idx,
                    v["total"]["docs"]["count"],
                    "docs",
                    v["total"]["store"]["size_in_bytes"],
                    "bytes",
                )
        for r in records:
            add(r.get("@timestamp"), r.get("level"), r.get("message"))
    else:
        raise HTTPException(422, "지원하지 않는 연동입니다.")
    if term and k not in ("opensearch", "victorialogs"):
        rows = [r for r in rows if term.casefold() in r.casefold()]
    if k == "argocd" and not term:
        return {"rows": rows[:200], "deployments": deployments}
    return {"rows": rows[:200]}


class Feed(Options):
    server: Key
    question: str = Field("", max_length=160)
    minutes: int = Field(60, ge=1, le=1440)
    item: str = Field("", max_length=200)


def bind(db, user, config, choices, restoring):
    s = db.get(ServiceIntegration, config["server"])
    if (
        not s
        or s.user_id != user.id
        or s.provider
        not in (
            "argocd",
            "flux",
            "harbor",
            "tailscale",
            "cloudflare",
            "otelcollector",
            "opensearch",
            "victorialogs",
        )
    ):
        if not restoring:
            raise HTTPException(422, "연결을 확인하세요.")
        config["server"] = "missing"


widget = Widget("hub.inventory", "인프라와 로그", Feed, bind=bind, size=(6, 5))
