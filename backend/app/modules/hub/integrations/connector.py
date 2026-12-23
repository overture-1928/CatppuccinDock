"""Named provider reads. Endpoints and selectors are never arbitrary URLs."""

import base64, json, re, time
from uuid import UUID
from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from app.db.models import DockRecord, User
from app.db.session import SessionLocal
from app.api.dependencies import require_user
from ..workspace.wave import router
from ..automation.flows import token_hash, locked
from ..worker import event


class Notice(BaseModel):
    image: str = Field(min_length=1, max_length=260, pattern=r"^[\w./:@-]+$")
    digest: str = Field("", max_length=160, pattern=r"^[\w:-]*$")
    status: str = Field(max_length=32, pattern=r"^[\w-]+$")


@router.post("/diun")
def diun(body: Notice, request: Request):
    auth = request.headers.get("authorization", "")
    if not auth.startswith("Bearer ") or len(auth) < 25:
        raise HTTPException(401)
    with SessionLocal.begin() as db:
        target = db.scalar(
            select(DockRecord)
            .join(User)
            .where(
                DockRecord.key == "channel-hook",
                DockRecord.token_hash == token_hash(auth[7:]),
                User.active.is_(True),
            )
            .with_for_update()
        )
        if not target:
            raise HTTPException(401)
        row = locked(db, target.user_id, "wave:diun")
        history = row.data.get("history", [])
        now = time.time()
        if any(
            all(item.get(k) == v for k, v in body.model_dump().items())
            and item["at"] > now - 60
            for item in history
        ):
            return {"ok": True}
        if sum(i["at"] > now - 60 for i in history) >= 50:
            raise HTTPException(429)
        row.data = {"history": [dict(**body.model_dump(), at=now), *history[:99]]}
        row.at = now
        event(db, target.user_id, "alarm", "DIUN · " + body.image + " · " + body.status)
        return {"ok": True}


@router.get("/diun")
def history(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "wave:diun"))
        return row.data if row else {"history": []}


def require(ok):
    if not ok:
        raise HTTPException(422, "연결과 대상 항목을 확인하세요.")


def clean(v):
    return (
        str(v or "")[:180]
        if not isinstance(v, (dict, list))
        else str(v.get("display", "") if isinstance(v, dict) else "")[:180]
    )


def nocodb(c, scope):
    rows = c.get(
        "/api/v2/tables/" + scope.split("/", 1)[0] + "/records",
        headers={"xc-token": c.secret},
        query={"limit": 100},
    )
    return {
        "count": int(rows["pageInfo"]["totalRows"]),
        "items": [
            {
                k[:80]: v if type(v) in (float, int, bool) else str(v)[:300]
                for k, v in list(r.items())[:60]
                if v is not None
                and not isinstance(v, (dict, list))
                and not re.search(r"secret|passw|authorization|token|api.?key", k, re.I)
            }
            for r in rows["list"][:100]
        ],
    }


def ipam(c, scope):
    app, subnet = scope.split("/")
    base = "/api/" + app + "/subnets/" + subnet + "/"
    headers = {"token": c.secret}
    meta = c.get(base, headers=headers)["data"]
    rows = c.get(base + "addresses/", headers=headers)["data"] or []
    return {
        "cidr": meta["subnet"] + "/" + str(meta["mask"]),
        "count": len(rows),
        "items": [
            dict(
                ip=clean(x["ip"]),
                name=clean(x.get("hostname") or x.get("description") or x["ip"]),
                status="예약" if str(x.get("tag")) == "3" else "할당",
            )
            for x in rows[:1000]
        ],
    }


def summary(c, conf, opts):
    from app.modules.sources.adapters import summary as result

    if conf["platform"] == "phpipam":
        from ipaddress import IPv4Network

        data = ipam(c, conf["scope"])
        n = IPv4Network(data["cidr"]).num_addresses
        return result(
            dict(allocated=data["count"], cidr=data["cidr"], total=n),
            [r["ip"] + " · " + r["name"] for r in data["items"]],
        )
    data = nocodb(c, conf["scope"])
    metrics = dict(
        records=data["count"], columns=len({k for r in data["items"] for k in r})
    )
    if "/" in conf["scope"]:
        field = conf["scope"].split("/", 1)[1]
        nums = [r[field] for r in data["items"] if type(r.get(field)) in (float, int)]
        if nums:
            metrics.update(total=sum(nums), average=sum(nums) / len(nums))
    return result(
        metrics,
        [", ".join(list(r)[:4]) for r in data["items"][:1]],
    )


def trace(c, k, auth, scope, key):
    require(not key or re.fullmatch(r"[a-fA-F0-9]{1,32}", key))
    if k == "jaeger":
        rows = c.get(
            "/api/traces",
            auth=auth,
            query={"service": scope, "limit": 20, "lookback": "1h"},
        )["data"]
        if not key:
            return dict(
                items=[
                    dict(id=r["traceID"], name=r["spans"][0]["operationName"])
                    for r in rows
                    if r.get("spans")
                ]
            )
        row = next((r for r in rows if r["traceID"] == key), None)
        require(row)
        spans = [
            dict(
                name=s["operationName"],
                service=row.get("processes", {})
                .get(s.get("processID"), {})
                .get("serviceName", scope),
                start=int(s["startTime"]) / 1000,
                duration=int(s["duration"]) / 1000,
            )
            for s in row["spans"]
        ]
    else:
        if not key:
            rows = c.get("/api/search", query={"limit": 30}, auth=auth)["traces"]
            return dict(
                items=[
                    dict(
                        id=r["traceID"],
                        name=r.get("rootTraceName")
                        or r.get("rootServiceName")
                        or r["traceID"],
                    )
                    for r in rows
                ]
            )
        raw = c.get("/api/traces/" + key, auth=auth)
        spans = []
        for group in raw.get("batches", raw.get("resourceSpans", [])):
            service = next(
                (
                    r["value"].get("stringValue")
                    for r in group.get("resource", {}).get("attributes", [])
                    if r["key"] == "service.name"
                ),
                "—",
            )
            for scope_group in group.get(
                "scopeSpans", group.get("instrumentationLibrarySpans", [])
            ):
                for s in scope_group.get("spans", []):
                    start = int(s["startTimeUnixNano"])
                    spans.append(
                        dict(
                            name=s["name"],
                            service=service,
                            start=start / 1e6,
                            duration=(int(s["endTimeUnixNano"]) - start) / 1e6,
                        )
                    )
    offset = min((s["start"] for s in spans), default=0)
    for s in spans:
        s["start"] -= offset
    return dict(
        items=sorted(
            sorted(spans, key=lambda s: -s["duration"])[:250], key=lambda s: s["start"]
        )
    )


def inspect(c, k, conf, p):
    scope = conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None
    if k in ("tempo", "jaeger"):
        return trace(c, k, auth, scope, p.item)
    if k == "github":
        require(re.fullmatch(r"[a-zA-Z0-9_-]{1,60}\.ya?ml", p.item))
        raw = c.get(
            "/repos/" + scope + "/contents/" + p.item,
            auth=auth,
            headers={"User-Agent": "CatppuccinDock"},
        )
        require(
            raw["type"] == "file"
            and raw["encoding"] == "base64"
            and raw["size"] <= 128000
        )
        return dict(source=base64.b64decode(raw["content"]).decode(), sha=raw["sha"])
    if k == "netbox":
        routes = {
            "장비": "dcim/devices",
            "랙": "dcim/racks",
            "케이블": "dcim/cables",
            "IP": "ipam/ip-addresses",
        }
        require(p.item in routes)
        result = c.get(
            "/api/" + routes[p.item] + "/",
            auth=auth if c.secret.startswith("nbt_") else "Token " + c.secret,
            query={"limit": 100},
        )

        def ends(r, key):
            return ", ".join(
                clean(v.get("object")) for v in r.get(key, []) if isinstance(v, dict)
            )

        return dict(
            count=result["count"],
            items=[
                dict(
                    name=clean(v.get("display") or v["id"]),
                    site=clean(v.get("site")),
                    rack=clean(v.get("rack")),
                    state=clean(v.get("status")),
                    left=ends(v, "a_terminations"),
                    right=ends(v, "b_terminations"),
                )
                for v in result["results"][:100]
            ],
        )
    if k == "librenms":
        cols = "ifName,ifInOctets_rate,ifOutOctets_rate,device_id,ifOperStatus"
        rows = c.get(
            "/api/v0/ports", headers={"X-Auth-Token": c.secret}, query={"columns": cols}
        )["ports"]
        return dict(
            items=[
                dict(
                    name=r.get("ifName"),
                    device=r.get("device_id"),
                    state=r.get("ifOperStatus"),
                    rx=float(r.get("ifInOctets_rate") or 0) * 8e-6,
                    tx=float(r.get("ifOutOctets_rate") or 0) * 8e-6,
                )
                for r in rows[:1000]
            ]
        )
    if k == "phpipam":
        return ipam(c, scope)
    if k == "nocodb":
        return nocodb(c, scope)
    if k == "scrutiny":
        from app.modules.sources.extensions import inspect as get_disks

        return dict(items=get_disks(c, dict(conf, platform=k), {})["disks"])
    if k == "renovate":
        rows = c.get(
            "/repos/" + scope + "/pulls",
            auth=auth,
            query={"state": "open", "per_page": 100},
            headers={"User-Agent": "CatppuccinDock"},
        )
        return dict(
            items=[
                dict(
                    name=clean(v["title"]),
                    id=v["number"],
                    url=v["html_url"],
                    branch=clean(v["head"]["ref"]),
                    base=clean(v["base"]["ref"]),
                    at=v.get("updated_at"),
                )
                for v in rows
                if "renovate" in str((v.get("user") or {}).get("login")).lower()
            ]
        )
    if k == "audiobookshelf":
        from app.modules.sources.catalog import library

        allowed = {x["id"] for x in library(c, scope)[0]}
        rows = c.get(
            "/api/me/listening-sessions", query={"itemsPerPage": 100}, auth=auth
        )
        return dict(
            items=[
                dict(
                    name=clean(
                        v.get("displayTitle")
                        or (v.get("mediaMetadata") or {}).get("title")
                        or v.get("libraryItemId")
                    ),
                    at=v.get("startedAt"),
                    seconds=v.get("timeListening", 0),
                )
                for v in rows.get("sessions", rows.get("results", []))
                if str(v.get("libraryId")) == scope or v.get("libraryItemId") in allowed
            ]
        )
    if k == "karakeep":
        rows = c.get("/api/v1/bookmarks", auth=auth, query={"limit": 50})
        return dict(
            items=[
                dict(
                    id=v["id"],
                    name=clean(
                        v.get("title")
                        or v["content"].get("title")
                        or v["content"]["url"]
                    ),
                    url=v["content"]["url"],
                    tags=[clean(t.get("name")) for t in v.get("tags", [])],
                )
                for v in rows["bookmarks"]
                if not v.get("archived") and v.get("content", {}).get("type") == "link"
            ]
        )
    if k == "immich":
        headers = {"x-api-key": c.secret, "Content-Type": "application/json"}
        albums = c.get("/api/albums", headers=headers)
        if p.item:
            album = c.get("/api/albums/" + str(UUID(p.item)), headers=headers)
            assets = album["assets"]
        else:
            assets = c.exchange(
                "/api/search/metadata",
                headers=headers,
                body=b'{"type":"IMAGE","order":"desc","size":80}',
            )["assets"]["items"]
        return dict(
            albums=[dict(id=a["id"], name=clean(a["albumName"])) for a in albums[:200]],
            items=[
                dict(
                    id=r["id"],
                    name=clean(r["originalFileName"]),
                    day=r.get("localDateTime", "")[:10],
                    city=clean((r.get("exifInfo") or {}).get("city")),
                    hash=clean(r.get("checksum")),
                )
                for r in assets[:100]
                if r.get("type") == "IMAGE"
            ],
        )
    require(False)


def album(c, p):
    ids = [str(UUID(k)) for k in p.context.split(",")]
    require(1 <= len(ids) <= 80 and p.question in ("add", "remove"))
    result = c.exchange(
        "/api/albums/" + str(UUID(p.item)) + "/assets",
        method="PUT" if p.question == "add" else "DELETE",
        body=json.dumps({"ids": ids}).encode(),
        headers={"x-api-key": c.secret, "Content-Type": "application/json"},
    )
    return dict(done=sum(bool(r.get("success")) for r in result), total=len(ids))
