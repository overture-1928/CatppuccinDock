"""Only selected document content leaves these bounded adapters."""

import base64
from datetime import datetime, timezone
import re
from .additional import basic
from .linked import card, library, plain, safe_url
from app.integrations.transport import ServiceError

KINDS = {"stirlingpdf", "booklore", "hedgedoc", "joplin", "grist", "documenso"}


def day(ms):
    return (
        datetime.fromtimestamp(int(ms) / 1000, timezone.utc).date().isoformat()
        if ms
        else "—"
    )


def summary(c, conf):
    k = conf["platform"]
    scope = conf.get("scope", "")
    base = conf["base_url"].rstrip("/")
    auth = "Bearer " + c.secret
    if k == "stirlingpdf":
        data = c.get(
            "/api/v1/info/status", headers={"X-API-KEY": c.secret} if c.secret else {}
        )
        return card(c, dict(status=plain(data.get("status") or "응답 정상")), [])
    if k == "joplin":
        data = c.get(
            f"/folders/{scope}/notes",
            query=dict(
                token=c.secret,
                fields="id,title,updated_time",
                order_by="updated_time",
                order_dir="DESC",
                limit=50,
            ),
        )
        rows = [
            dict(id=v["id"], title=plain(v["title"]), date=day(v["updated_time"]))
            for v in data["items"]
        ]
        return card(
            c, dict(notes=len(rows), latest=rows[0]["date"] if rows else "—"), rows
        )
    if k == "booklore":
        data = c.exchange(
            "/api/v1/opds/recent",
            auth=basic(scope, c.secret),
            mode="xml",
            accept="application/atom+xml",
        )
        rows = list(library(data))[:80]
        return card(c, dict(books=len(rows), book="모임 선택", target="—"), rows)
    if k == "hedgedoc":
        items = c.get(f"/{scope}/revision")["revision"]
        rows = [
            dict(
                id=str(v["time"]),
                date=day(v["time"]),
                size=int(v["length"]),
                url=safe_url(base + "/" + scope),
            )
            for v in sorted(items, key=lambda x: int(x["time"]), reverse=True)[:70]
        ]
        return card(
            c,
            dict(versions=len(items), latest=rows[0]["date"] if rows else "—"),
            rows or [dict(url=safe_url(base + "/" + scope))],
        )
    if k == "grist":
        doc, table = scope.split("/")
        data = c.get(
            f"/api/docs/{doc}/tables/{table}/records", query=dict(limit=80), auth=auth
        )
        rows = []
        for row in data["records"][:80]:
            fields = {
                a: str(v)[:160]
                for a, v in row["fields"].items()
                if isinstance(v, (int, float, str))
                and re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]{0,79}", a)
                and not re.search(
                    "passw|secret|token|api_?key|private|credential|__proto__|constructor",
                    a,
                    re.I,
                )
            }
            rows.append(dict(id=str(row["id"]), values=fields))
        out = card(c, dict(count=0, match=0, filter="전체"), rows)
        out["metrics"]["count"] = out["metrics"]["match"] = len(out["records"])
        return out
    if k == "documenso":
        data = c.get(
            "/api/v2/envelope",
            query=dict(type="DOCUMENT", status="PENDING", perPage=50),
            auth=auth,
        )
        rows = []
        # Never project a recipient, e-mail, signing link or token.
        for v in data["data"]:
            if v.get("status") != "PENDING":
                continue
            people = [
                r for r in v["recipients"] if r.get("role") not in ("CC", "VIEWER")
            ]
            signed = sum(r["signingStatus"] == "SIGNED" for r in people)
            due = min(
                [
                    str(r["expiresAt"])[:10]
                    for r in people
                    if r.get("expiresAt") and r["signingStatus"] != "SIGNED"
                ],
                default="",
            )
            rows.append(
                dict(
                    title=plain(v["title"]),
                    sent=sum(r.get("sendStatus") == "SENT" for r in people),
                    read=sum(r.get("readStatus") == "OPENED" for r in people),
                    signed=signed,
                    total=len(people),
                    due=due,
                    url=safe_url(base),
                )
            )
        return card(
            c,
            dict(
                pending=int(data.get("count", len(rows))),
                due=min([r["due"] for r in rows if r["due"]], default="—"),
            ),
            rows,
        )


def detail(c, k, conf, action, key, term):
    scope = conf["scope"]
    if k == "hedgedoc" and action == "snapshot" and re.fullmatch("[0-9]{1,16}", key):
        row = c.get(f"/{scope}/revision/{key}")
        if len(row["content"]) > 48000:
            raise ValueError
        return dict(text=row["content"], date=day(key), title=scope + " · " + day(key))
    if k == "joplin" and re.fullmatch("[0-9a-fA-F]{32}", key):
        note = c.get(
            "/notes/" + key,
            query=dict(token=c.secret, fields="id,title,parent_id,body"),
        )
        if note["parent_id"] != scope or note["id"] != key:
            raise ValueError
        resources = c.get(
            "/notes/" + key + "/resources",
            query=dict(token=c.secret, fields="id,title,mime", limit=80),
        )["items"]
        photos = [
            dict(id=r["id"], title=plain(r.get("title") or r["id"]), mime=r["mime"])
            for r in resources
            if r["mime"] in {"image/jpeg", "image/png", "image/webp"}
            and re.fullmatch("[0-9a-fA-F]{32}", r["id"])
        ]
        if action == "note":
            return dict(
                text=note["body"][:48000],
                clipped=len(note["body"]) > 48000,
                title=plain(note["title"]),
                photos=photos,
            )
        if action == "photo" and any(r["id"] == term for r in photos):
            raw = c.exchange(
                "/resources/" + term + "/file",
                query=dict(token=c.secret),
                mode="bytes",
                accept="image/*",
                cap=8 * 1024**2,
            )
            if not raw.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")) and not (
                raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"
            ):
                raise ValueError
            return dict(data=base64.b64encode(raw).decode())
    raise ServiceError()
