"""Bounded operations on a configured service. The browser never supplies an API path."""

import hashlib
import json
import re
from datetime import datetime, timezone, timedelta
from urllib.parse import quote, urlencode, urlsplit
from fastapi import HTTPException
from app.modules.sources.network import list_files
from app.modules.sources.catalog import (
    canonical,
    feeds,
    library,
    linkwarden,
    logs,
    vikunja,
    READER,
    READ,
)


def require(ok):
    if not ok:
        raise HTTPException(422, "연결 범위와 선택한 항목을 확인하세요.")


def valid_url(value):
    u = urlsplit(value)
    require(
        u.scheme in ("http", "https")
        and u.hostname
        and not u.username
        and not u.password
        and len(value) <= 2000
        and not re.search(r"[\s\\]", value)
    )
    return value


def find(c, kind, scope, q):
    require(q.strip())
    if kind == "paperless":
        results = c.get(
            "/api/documents/",
            query={"query": q, "page_size": 50},
            auth="Token " + c.secret,
        )
        return dict(
            rows=[
                dict(
                    key=str(r["id"]), name=r["title"], path=r.get("original_file_name")
                )
                for r in results["results"]
            ],
            truncated=bool(results.get("next")),
        )
    if kind == "nextcloud":
        c.url = c.url._replace(
            path=c.url.path.rstrip("/")
            + "/remote.php/dav/files/"
            + quote(scope, safe="")
        )
        kind = "webdav"
    require(kind in ("minio", "webdav"))
    todo = [("", "", "")]
    hits = []
    more = False
    seen = set()
    for _ in range(12):
        if not todo or len(hits) >= 80:
            break
        bucket, prefix, cur = todo.pop(0)
        if (bucket, prefix, cur) in seen:
            continue
        seen.add((bucket, prefix, cur))
        res = list_files(c, kind, scope, bucket, prefix, cur)
        more = more or bool(res.get("truncated"))
        if res.get("cursor"):
            todo.append((bucket, prefix, res["cursor"]))
        for row in res["rows"]:
            key = row.get("key", "")
            if row.get("folder"):
                b = row.get("bucket", bucket)
                if not b or re.fullmatch("[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", b):
                    todo.append((b, key, ""))
            elif q.casefold() in row["name"].casefold():
                hits.append(
                    dict(
                        **row,
                        bucket=bucket,
                        path=(bucket + "/" if bucket else "") + key,
                    )
                )
    return dict(rows=hits[:80], truncated=bool(todo or more or len(hits) > 80))


def rss(c, p):
    auth = "GoogleLogin auth=" + c.secret
    if p.action == "sync":
        params = {
            "T": c.exchange(READER + "token", auth=auth, mode="bytes").decode().strip()
        }
        if p.item:
            require(p.item.startswith("tag:google.com,2005:reader/item/"))
            path = "edit-tag"
            params.update({"i": p.item, ("a" if p.flag else "r"): READ})
        else:
            path = "subscription/edit"
            params.update(
                {
                    "s": "feed/" + valid_url(p.context),
                    "ac": "subscribe",
                    "t": p.question[:180],
                }
            )
        raw = c.exchange(
            READER + path,
            auth=auth,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            body=urlencode(params).encode(),
            mode="bytes",
        )
        require(raw.strip() == b"OK")
        return {"ok": True}
    subs = feeds(c)
    if not p.item:
        return dict(rows=subs)
    require(any(r["id"] == p.item for r in subs) and re.fullmatch(r"feed/\d+", p.item))
    items = c.get(
        READER + "stream/contents/" + p.item,
        query={"output": "json", "n": 50},
        auth=auth,
    )["items"]
    rows = []
    for item in items:
        url = (item.get("alternate") or [{}])[0].get("href", "")
        if url:
            rows.append(
                dict(
                    id=item["id"],
                    title=item.get("title") or url,
                    url=url,
                    read=READ in item.get("categories", []),
                    hash=hashlib.sha256(url.encode()).hexdigest()[:24],
                )
            )
    return dict(rows=rows)


def execute(c, kind, conf, p):
    from ..infrastructure.remote import binary

    scope = conf.get("scope", "")
    auth = "Bearer " + c.secret if c.secret else None
    if p.action == "find":
        return find(c, kind, scope, p.question)
    if p.action == "discover" and kind == "kubernetes":
        path = "/api/v1/" + ("namespaces/" + scope + "/" if scope else "") + "services"
        data = c.get(path, auth=auth, query={"limit": 200})
        rows = []
        for x in data["items"]:
            meta = x["metadata"]
            host = meta["name"] + "." + meta["namespace"] + ".svc.cluster.local"
            for port in x["spec"].get("ports", []):
                if port.get("protocol", "TCP") != "TCP":
                    continue
                n = int(port["port"])
                rows.append(
                    dict(
                        id=meta["uid"] + str(n),
                        name=meta["name"],
                        url=("https" if n in (443, 8443) else "http")
                        + "://"
                        + host
                        + ":"
                        + str(n),
                        state=meta["namespace"],
                    )
                )
        return dict(rows=rows, truncated=bool(data.get("metadata", {}).get("continue")))
    if kind == "alertmanager" and p.action in ("browse", "silence"):
        alerts = c.get("/api/v2/alerts", auth=auth)
        if p.action == "browse":
            return dict(
                rows=[
                    dict(
                        id=a["fingerprint"],
                        name=a["labels"].get("alertname"),
                        state=a["status"]["state"],
                        labels=a["labels"],
                    )
                    for a in alerts[:100]
                ]
            )
        labels = next((a["labels"] for a in alerts if a["fingerprint"] == p.item), {})
        require(labels)
        now = datetime.now(timezone.utc)
        data = dict(
            matchers=[
                dict(name=k, value=v, isRegex=False, isEqual=True)
                for k, v in labels.items()
            ],
            startsAt=now.isoformat(),
            endsAt=(now + timedelta(minutes=p.minutes)).isoformat(),
            comment="Acknowledged in CatppuccinDock",
            createdBy="CatppuccinDock",
        )
        result = c.exchange(
            "/api/v2/silences",
            auth=auth,
            body=json.dumps(data).encode(),
            headers={"Content-Type": "application/json"},
        )
        return dict(id=result["silenceID"])
    require(
        p.action in ("sync", "browse")
        or (kind == "audiobookshelf" and p.action == "listen")
    )
    if kind == "opensearch" and p.action == "browse":
        rows, total = logs(c, scope, p.question)
        return dict(rows=rows, total=total)
    if kind == "audiobookshelf":
        if not p.item:
            require(p.action == "browse")
            rows, total = library(c, scope, p.question)
            return dict(rows=rows, total=total)
        path = "/api/items/" + canonical(p.item)
        item = c.get(path, auth=auth, query={"expanded": 1})
        require(item["libraryId"] == scope)
        tracks = item["media"].get("audioFiles") or item["media"].get("tracks", [])
        rows = [
            dict(
                id=str(t["ino"]),
                title=t.get("title")
                or t.get("metadata", {}).get("filename")
                or "오디오",
            )
            for t in tracks
            if t.get("ino")
        ]
        if p.action == "listen":
            require(any(t["id"] == p.cursor for t in rows))
            audio = next(t for t in tracks if str(t.get("ino")) == p.cursor)
            mime = audio.get("mimeType") or (audio.get("metadata") or {}).get(
                "mimeType"
            )
            if mime not in (
                "audio/mp4",
                "audio/mpeg",
                "audio/ogg",
                "audio/flac",
                "audio/wav",
                "audio/aac",
                "audio/webm",
            ):
                filename = (audio.get("metadata") or {}).get("filename", "")
                mime = {
                    "m4b": "audio/mp4",
                    "m4a": "audio/mp4",
                    "ogg": "audio/ogg",
                    "flac": "audio/flac",
                    "wav": "audio/wav",
                    "opus": "audio/ogg",
                }.get(filename.split(".")[-1].lower(), "audio/mpeg")
            return binary(
                c.exchange(
                    path + "/file/" + canonical(p.cursor),
                    auth=auth,
                    mode="bytes",
                    accept="audio/*",
                    cap=64 * 1024 * 1024,
                ),
                mime,
            )
        return dict(rows=rows)
    if kind == "freshrss":
        return rss(c, p)
    require(kind in ("linkwarden", "vikunja"))
    task = kind == "vikunja"
    rows = (vikunja if task else linkwarden)(c, scope)
    if p.action == "browse":
        return dict(rows=rows)
    require(0 < len(p.question.strip()) <= 250)
    if p.item:
        require(any(x["id"] == p.item for x in rows))
    headers = {"Content-Type": "application/json"}
    if task:
        path = "/api/v1/projects/" + scope + "/tasks"
        body = {}
        if p.item:
            path = "/api/v1/tasks/" + canonical(p.item)
            body = c.get(path, auth=auth)
            require(str(body["project_id"]) == scope)
        body.update(title=p.question, done=p.flag)
        method = "POST" if p.item else "PUT"
    else:
        path = "/api/v1/links"
        body = {}
        if p.item:
            path += "/" + canonical(p.item)
            current = c.get(path, auth=auth)["response"]
            require(
                str(current.get("collectionId") or current["collection"]["id"]) == scope
            )
            body = {
                k: current[k]
                for k in ("tags", "description", "pinnedBy")
                if k in current
            }
        body.update(
            name=p.question,
            url=valid_url(p.context),
            type="url",
            collection={"id": int(scope)},
        )
        method = "PUT" if p.item else "POST"
    c.exchange(
        path,
        method=method,
        auth=auth,
        headers=headers,
        body=json.dumps(body).encode(),
        mode="empty",
    )
    return {"ok": True}
