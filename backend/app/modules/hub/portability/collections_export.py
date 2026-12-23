"""User-selected records for a read-only travel copy or offline ZIP. No external fetches."""

import csv
import io
import json
import re
import time
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from html import escape

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import Field
from sqlalchemy import select

from app.api.dependencies import require_user, require_mutation_header
from app.core.security import cipher
from app.db.models import (
    AppDocument,
    Bookmark,
    DockHub,
    DockRecord,
    User,
    ServiceIntegration,
)
from app.db.session import SessionLocal
from app.modules.personal.records import MODELS
from ..schemas import Strict, Key, Name
from ..content.forge import file_meta

router = APIRouter(
    prefix="/api/hub/collection", dependencies=[Depends(require_mutation_header)]
)


class Choice(Strict):
    apps: list[Key] = Field(default_factory=list, max_length=32)
    custom: list[Key] = Field(default_factory=list, max_length=40)
    projects: list[Name] = Field(default_factory=list, max_length=30)
    files: bool = False


def serialize(value):
    return json.dumps(value, ensure_ascii=False, indent=2)


def text(value):
    return value if isinstance(value, str) else serialize(value)


def table(rows, keys):
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, quoting=csv.QUOTE_ALL)

    def safe(x):
        s = text(x)
        return "'" + s if re.match(r"^[\s\ufeff]*[-=+@]", s) else s

    writer.writerow([safe(v) for v in keys])
    for r in rows:
        writer.writerow([safe(r.get(k, "")) for k in keys])
    return "\ufeff" + buf.getvalue()


def calendar(rows):
    def field(s):
        return re.sub(
            r"[\x00-\x1f]+",
            lambda m: "\\n" if "\n" in m[0] else " ",
            re.sub(r"([\\,;])", r"\\\1", s),
        )

    def fold(s):
        line = bytearray()
        for c in s:
            data = c.encode()
            if len(line) + len(data) > 75:
                yield line.decode()
                line = bytearray(b" ")
            line.extend(data)
        yield line.decode()

    def local(d, t):
        return d.replace("-", "") + "T" + t.replace(":", "") + "00"

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "PRODID:-//CatppuccinDock//Archive//KO", "VERSION:2.0"]
    for r in rows:
        common = [
            "BEGIN:VEVENT",
            "UID:" + r["id"] + "@catppuccindock",
            "DTSTAMP:" + stamp,
        ]

        def event(day, v):
            return [
                "DTSTART:" + local(day, v["time"]),
                f"DURATION:PT{v['minutes']}M",
                "SUMMARY:" + field(v["title"]),
                "LOCATION:" + field(v.get("place", "")),
            ]

        lines.extend(common + event(r["day"], r))
        if r["repeat"] == "매주":
            lines.append("RRULE:FREQ=WEEKLY")
        elif r["repeat"] == "매월":
            day = int(r["day"][-2:])
            # Clamp dates such as the 31st to the last available day.
            lines.append(f"RRULE:FREQ=MONTHLY;BYMONTHDAY={day},-1;BYSETPOS=1")
        changes = r.get("exceptions", {})
        for d, entry in changes.items():
            if not entry:
                lines.append("EXDATE:" + local(d, r["time"]))
        lines.append("END:VEVENT")
        for d, entry in changes.items():
            if entry:
                lines.extend(
                    common
                    + ["RECURRENCE-ID:" + local(d, r["time"])]
                    + event(d, entry)
                    + ["END:VEVENT"]
                )
    return "\r\n".join(s for line in [*lines, "END:VCALENDAR", ""] for s in fold(line))


def collect(db, uid, choice):
    def data(key):
        row = db.get(DockRecord, (uid, key))
        return row.data if row else {}

    def own(c):
        return db.scalars(select(c).where(c.user_id == uid))

    hub = db.get(DockHub, uid)
    projects = {
        p["name"]: p
        for p in (hub.settings if hub else {}).get("extra", {}).get("projects", [])
    }
    apps = {d.app: d.records for d in own(AppDocument) if d.app in MODELS}
    custom = {a["id"]: a for a in data("forge").get("apps", [])}
    if (
        set(choice.projects) - projects.keys()
        or set(choice.custom) - custom.keys()
        or set(choice.apps) - MODELS.keys()
    ):
        raise HTTPException(422, "선택 항목을 다시 확인하세요.")
    rows = {app + ":" + r["id"]: r for app, records in apps.items() for r in records}
    aliases = {
        title: "wiki:" + r["id"]
        for r in apps.get("wiki", [])
        for title in [r["title"], *r.get("aliases", [])]
    }
    links = {
        "link:" + l.id: dict(id=l.id, title=l.name, url=l.url) for l in own(Bookmark)
    }
    services = {
        "service:" + s.id: dict(id=s.id, title=s.provider)
        for s in own(ServiceIntegration)
    }
    rows.update(links)
    rows.update(services)
    selected = {}
    edges = []
    warnings = []
    sections = {}

    def group(id, title, refs):
        found = []
        for ref in dict.fromkeys(refs):
            if ref in rows:
                selected[ref] = rows[ref]
                found.append(ref)
            else:
                warnings.append(title + " · 찾을 수 없음 " + ref)
            edges.append([id, ref])
        sections[id] = dict(name=title, refs=found)

    for app in dict.fromkeys(choice.apps):
        group("app:" + app, app, [app + ":" + r["id"] for r in apps.get(app, [])])
    for key in dict.fromkeys(choice.custom):
        app = custom[key]
        prefix = "custom:" + key
        rows[prefix] = {"id": key, "title": app["name"], "fields": app["fields"]}
        for item in app["rows"]:
            ref = prefix + ":" + item["id"]
            rows[ref] = item
        group(
            "table:" + key,
            app["name"],
            [prefix, *[prefix + ":" + item["id"] for item in app["rows"]]],
        )
    for name in dict.fromkeys(choice.projects):
        p = projects[name]
        prefix = "project:" + name
        rows[prefix] = dict(title=name, body=p["description"])
        group(
            prefix,
            name,
            [
                prefix,
                *p["items"],
                *["link:" + v for v in p["links"]],
                *["service:" + v for v in p["services"]],
                *[
                    "kanban:" + v["id"]
                    for v in apps.get("kanban", [])
                    if v["project"] == name
                ],
            ],
        )
    for ref, row in selected.items():
        if ref.startswith("wiki:"):
            for match in set(re.findall(r"\[\[([^]\n]{1,200})\]\]", row["body"])):
                target = aliases.get(match)
                if target not in selected:
                    warnings.append(
                        row["title"]
                        + " · "
                        + match
                        + (" 미선택" if target else " 연결 끊김")
                    )
                if target:
                    edges.append([ref, target])
    attachments = {}
    files = {f["id"]: f for f in file_meta(db, uid) if not f.get("isolated")}
    for item in data("attachments").get("groups", {}).values():
        for place, pin in item["places"].items():
            if place not in selected:
                continue
            key = pin or item["versions"][-1]
            edges.append([place, "file:" + key])
            if key not in files:
                warnings.append(item["name"] + " · 첨부 원본 없음")
            else:
                attachments[key] = dict(files[key], label=item["name"])
    if not sections:
        raise HTTPException(422, "프로젝트나 앱을 먼저 선택하세요.")
    return dict(
        rows=selected,
        relations=edges,
        sections=sections,
        warnings=warnings,
        attachments=attachments,
        at=int(time.time()),
    )


def archive(db, uid, data, include_files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=3) as z:
        rows = data["rows"]
        nums = {id: i for i, id in enumerate(rows)}
        page = [
            '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'"><title>자료집</title><style>body{margin:5vw auto;max-width:54rem;padding:1rem;background:#181825;color:#cdd6f4;font:16px/1.6 system-ui} a{color:#cba6f7} pre{white-space:pre-wrap;overflow-wrap:anywhere}article{border-top:1px solid #45475a;padding:1rem 0}</style><body><h1 id="top">프로젝트 자료집</h1>'
        ]
        for section in data["sections"].values():
            page.append("<h2>" + escape(section["name"]) + "</h2><ul>")
            for ref in section["refs"]:
                page.append(
                    f'<li><a href="#r{nums[ref]}">'
                    + escape(rows[ref].get("title", ref))
                    + "</a></li>"
                )
            page.append("</ul>")
        page.extend("<p>" + escape(w) + "</p>" for w in data["warnings"])
        if not include_files and data["attachments"]:
            page.append("<p>첨부 원본은 제외했습니다.</p>")
        relations = defaultdict(list)
        for a, b in data["relations"]:
            relations[a].append(b)
        for key, f in data["attachments"].items():
            if include_files:
                record = db.get(DockRecord, (uid, "file:" + key))
                payload = cipher().decrypt(record.secret.encode())
                if len(payload) != f["size"]:
                    raise HTTPException(409, "첨부 크기를 확인하세요.")
                f["path"] = f"files/{key}.bin"
                z.writestr(f["path"], payload, compress_type=zipfile.ZIP_STORED)
        tables = defaultdict(list)
        for ref, row in rows.items():
            app, id = ref.split(":", 1)
            if app == "wiki":
                z.writestr(f"wiki/{id}.md", "# " + row["title"] + "\n\n" + row["body"])
            if app == "custom" and ":" in id:
                tables["custom-" + id.split(":")[0]].append(
                    dict(
                        record_id=row["id"],
                        **{"field_" + k: v for k, v in row["values"].items()},
                    )
                )
            if app in MODELS:
                tables[app].append(row)
            title = escape(row.get("title", ref))
            page.append(
                f'<article id="r{nums[ref]}"><a href="#top">목차로</a><h2>{title}</h2><small>'
                + escape(ref)
                + "</small>"
            )
            for name, value in row.items():
                if name in ("title", "id", "versions") or not value and value != 0:
                    continue
                page.append(
                    "<b> · "
                    + escape(name)
                    + "</b><pre>"
                    + escape(text(value))
                    + "</pre>"
                )
            for target in relations[ref]:
                if target in rows:
                    page.append(
                        f'<p><a href="#r{nums[target]}">'
                        + escape(rows[target].get("title", target))
                        + "</a></p>"
                    )
                if (
                    include_files
                    and target.startswith("file:")
                    and (f := data["attachments"].get(target[5:]))
                ):
                    page.append(
                        '<p><a href="'
                        + f["path"]
                        + '" download="'
                        + escape(re.split(r"[\\/]", f["name"])[-1])
                        + '">첨부 · '
                        + escape(f["label"])
                        + "</a></p>"
                    )
            page.append("</article>")
        for key, records in tables.items():
            columns = list(dict.fromkeys(k for row in records for k in row))
            z.writestr("tables/" + key + ".csv", table(records, columns))
        if tables.get("calendar"):
            z.writestr("calendar.ics", calendar(tables["calendar"]))
        z.writestr(
            "relations.csv",
            table(
                [dict(source=a, target=b) for a, b in data["relations"]],
                ["source", "target"],
            ),
        )
        z.writestr("manifest.json", serialize(data))
        z.writestr("index.html", "\n".join(page) + "</body></html>")
    return buf.getvalue()


@router.post("/inspect")
def inspect(choice: Choice, user: User = Depends(require_user)):
    with SessionLocal() as db:
        data = collect(db, user.id, choice)
        return dict(
            data,
            bytes=len(serialize(data).encode())
            + (
                sum(f["size"] for f in data["attachments"].values())
                if choice.files
                else 0
            ),
        )


@router.post("/export")
def export(choice: Choice, user: User = Depends(require_user)):
    with SessionLocal() as db:
        data = collect(db, user.id, choice)
        return Response(
            archive(db, user.id, data, choice.files),
            media_type="application/zip",
            headers={
                "Cache-Control": "private, no-store",
                "Content-Disposition": 'attachment; filename="dock-archive.zip"',
            },
        )
