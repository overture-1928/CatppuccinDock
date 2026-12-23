"""Read-only projections for service cards. Raw API responses stay with the adapter."""

from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin
import json
import math
import re
from app.integrations.transport import ServiceError


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.data = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.skip += 1

    def handle_endtag(self, tag):
        if tag in {"script", "style"}:
            self.skip = max(0, self.skip - 1)

    def handle_data(self, data):
        if not self.skip:
            self.data.append(data.strip())


def plain(s, limit=180):
    p = Text()
    p.feed(str(s or "")[: min(500000, limit * 20)])
    return " ".join(" ".join(p.data).split())[:limit]


def safe_url(value):
    try:
        v = str(value or "")
        u = urlsplit(v)
        if (
            u.scheme in ("http", "https")
            and u.hostname
            and not u.username
            and not u.password
            and not re.search(r"[\s\\]", v)
        ):
            return v if len(v) <= 2048 else ""
    except ValueError:
        pass
    return ""


def project(c, d):
    raw = json.dumps(d, ensure_ascii=False, allow_nan=False)
    if c.secret and len(c.secret) >= 4 and c.secret in raw:
        raise ServiceError("응답에 인증 정보가 포함되어 있습니다.")
    return d


def card(c, metrics, items, **extra):
    rows = []
    size = 0
    for item in items:
        size += len(json.dumps(item))
        if size > 75000 or len(rows) >= 80:
            break
        rows.append(item)
    return project(c, dict(metrics=metrics, details=[], records=rows, **extra))


def tag(e, name):
    return next((x.text or "" for x in e if x.tag.rsplit("}", 1)[-1] == name), "")


def library(root):
    for e in root.iter():
        if e.tag.rsplit("}", 1)[-1] == "entry":
            yield dict(
                id=tag(e, "id")[:100],
                title=plain(tag(e, "title")),
                date=(tag(e, "issued") or tag(e, "updated") or tag(e, "published"))[
                    :10
                ],
                name=tag(e, "name")[:100],
                author=next(
                    (plain(n.text) for n in e.findall("{*}author/{*}name")), ""
                ),
            )


def linked_summary(c, conf, options):
    k = conf["platform"]
    scope = conf.get("scope", "")
    from . import documents
    from . import operations,daily,media_links
    if k in media_links.KINDS:
        return media_links.summary(c,conf)
    if k in daily.KINDS:
        return daily.summary(c,conf)
    if k in operations.KINDS:
        return operations.summary(c,conf)
    if k in documents.KINDS:
        return documents.summary(c,conf)
    if k == "readeck":
        items = c.get(
            "/api/bookmarks",
            auth="Bearer " + c.secret,
            query={"limit": 80, "is_archived": "false"},
        )
        rows = []
        for v in items:
            progress = int(v.get("read_progress") or 0)
            if (
                v.get("is_archived")
                or progress >= 100
                or not re.fullmatch(r"[\w-]{1,48}", str(v["id"]))
            ):
                continue
            minutes = math.ceil(
                (v.get("reading_time") or 0) * (1 - max(0, progress) / 100)
            )
            rows.append(
                dict(
                    id=v["id"],
                    title=plain(v.get("title") or v.get("url")),
                    url=safe_url(v.get("url")),
                    minutes=minutes,
                    progress=progress,
                )
            )
        return card(
            c, dict(unread=len(rows), minutes=sum(v["minutes"] for v in rows)), rows
        )
    if k == "kiwix":
        catalog = c.exchange(
            "/catalog/v2/entries",
            query={"count": 80},
            mode="xml",
            accept="application/atom+xml",
        )
        rows = list(library(catalog))
        return card(
            c,
            dict(
                books=len(rows), date=max((b["date"] for b in rows), default="") or "—"
            ),
            rows,
        )
    if k == "miniflux":
        result = c.get(
            "/v1/entries",
            headers={"X-Auth-Token": c.secret},
            query={
                "status": "unread",
                "direction": "desc",
                "order": "published_at",
                "limit": 50,
            },
        )
        rows = [
            dict(
                id=str(r["id"]),
                title=plain(r["title"]),
                text=plain(r.get("content"), 850),
                source=plain(r.get("feed", {}).get("title")),
                topic=plain(r.get("feed", {}).get("category", {}).get("title")),
                date=str(r.get("published_at", ""))[:19],
                url=safe_url(r.get("url")),
            )
            for r in result["entries"]
        ]
        return card(
            c,
            dict(
                unread=result.get("total", len(rows)),
                sources=len({v["source"] for v in rows}),
            ),
            rows,
        )
    if k == "zotero":
        kind, uid, *collection = scope.split("/")
        path = f"/{kind}/{uid}" + (
            "/collections/" + collection[0] if collection else ""
        )
        items = c.get(
            path + "/items",
            headers={"Zotero-API-Key": c.secret, "Zotero-API-Version": "3"},
            query={
                "sort": "dateAdded",
                "direction": "desc",
                "limit": 80,
                "include": "data,citation",
            },
        )
        rows = []
        for item in items:
            v = item["data"]
            if v["itemType"] == "attachment":
                continue
            citation = plain(item.get("citation"), 500)
            rows.append(
                dict(
                    id=item["key"],
                    note=v["itemType"] == "note",
                    title=plain(v.get("title") or v.get("note") or v["itemType"]),
                    text=plain(v.get("note") or v.get("abstractNote"), 400),
                    date=plain(v.get("date")),
                    citation=citation,
                    doi=plain(v.get("DOI")),
                    url=safe_url(
                        item.get("links", {}).get("alternate", {}).get("href")
                        or v.get("url")
                    ),
                )
            )
        n = sum(v["note"] for v in rows)
        return card(c, dict(items=len(rows) - n, notes=n), rows)
    raise ServiceError("지원하지 않는 자료입니다.")


def read_more(c, provider, conf, action, key, term):
    from . import documents
    if provider=="healthchecks" and action=="pings":
        from .operations import logs
        return logs(c,key)
    from . import media_links
    if provider in media_links.KINDS or provider=="jellyfin":
        return media_links.detail(c,provider,action,key,term)
    if provider in documents.KINDS:
        return documents.detail(c,provider,conf,action,key,term)
    if provider == "readeck" and key:
        path = "/api/bookmarks/" + key
        auth = "Bearer " + c.secret
        if action == "article":
            raw = c.exchange(
                path + "/article", auth=auth, mode="bytes", accept="text/html"
            )
            return {"text": plain(raw.decode("utf-8", "replace"), 60000)}
        if action == "quotes":
            rows = c.get(path + "/annotations", auth=auth)
            return {"quotes": [plain(r.get("text"), 1500) for r in rows[:40]]}
    if provider == "kiwix" and action == "search" and term:
        params = {"pattern": term, "format": "xml", "pageLength": 24}
        if key:
            params["books.name"] = key
        root = c.exchange(
            "/search", query=params, mode="xml", accept="application/rss+xml"
        )
        rows = []
        for entry in root.iter():
            if entry.tag.rsplit("}", 1)[-1] not in {"item", "entry"}:
                continue
            url = safe_url(
                urljoin(str(conf["base_url"]).rstrip("/") + "/", tag(entry, "link"))
            )
            if urlsplit(url).netloc != urlsplit(str(conf["base_url"])).netloc:
                continue
            rows.append(
                dict(
                    title=plain(tag(entry, "title")),
                    url=url,
                    text=plain(tag(entry, "description") or tag(entry, "summary"), 500),
                )
            )
        return {"records": rows[:24]}
    raise ServiceError("자료와 작업을 확인하세요.")
