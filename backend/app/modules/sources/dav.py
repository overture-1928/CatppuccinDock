"""Manual two-way sync of simple, single VEVENT resources. Never delete remote events."""

import hashlib
import re
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote, urlsplit
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.api.dependencies import require_mutation_header, require_user
from app.core.security import cipher
from app.db.models import AppDocument, DockRecord, User, new_id
from app.db.session import SessionLocal
from app.integrations.readings import slots
from app.integrations.store import IntegrationStore
from app.integrations.transport import Client, ServiceError
from app.modules.personal.workspace import validate

from .additional import basic

router = APIRouter(prefix="/api/integrations/caldav")
REPORT = b'<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter></c:calendar-query>'


def parse_event(raw, zone):
    lines = re.sub(r"\r?\n[ \t]", "", raw).splitlines()
    if lines.count("BEGIN:VEVENT") != 1 or "BEGIN:VALARM" in lines:
        raise ValueError()
    fields = {}
    for line in lines[lines.index("BEGIN:VEVENT") + 1 : lines.index("END:VEVENT")]:
        key, _, value = line.partition(":")
        name = key.split(";")[0]
        if name in (
            "RRULE",
            "EXDATE",
            "RDATE",
            "RECURRENCE-ID",
            "ATTENDEE",
            "ORGANIZER",
            "DURATION",
        ):
            raise ValueError()
        if name in ("DTSTART", "DTEND"):
            when = datetime.strptime(value.removesuffix("Z"), "%Y%m%dT%H%M%S")
            tz = re.search(r"TZID=([^;]+)", key)
            origin = (
                timezone.utc if value.endswith("Z") else ZoneInfo(tz[1]) if tz else zone
            )
            fields[name] = when.replace(tzinfo=origin).astimezone(zone)
        else:
            fields[name] = re.sub(
                r"\\(.)", lambda m: " " if m[1] in "nN" else m[1], value
            )
    start = fields["DTSTART"]
    return dict(
        title=fields["SUMMARY"],
        day=start.date().isoformat(),
        time=start.strftime("%H:%M"),
        minutes=max(1, int((fields["DTEND"] - start).total_seconds() / 60)),
        repeat="한 번",
        place=fields.get("LOCATION", ""),
    )


def read_calendar(client, scope, zone=timezone.utc):
    response = client.exchange(
        "/",
        method="REPORT",
        auth=basic(scope, client.secret),
        mode="xml",
        accept="application/xml",
        body=REPORT,
        headers={"Depth": "1", "Content-Type": "application/xml"},
    )
    rows = {}
    skipped = 0
    for part in response.findall("{DAV:}response"):
        try:
            path = unquote(urlsplit(part.findtext("{DAV:}href", "")).path)
            folder, _, name = path.rpartition("/")
            if folder != unquote(client.url.path).rstrip("/") or not re.fullmatch(
                r"[\w.@+-]+\.ics", name, re.ASCII
            ):
                raise ValueError()
            tag = part.findtext(".//{DAV:}getetag", "")
            raw = part.findtext(".//{urn:ietf:params:xml:ns:caldav}calendar-data", "")
            fields = parse_event(raw, zone)
            validate("calendar", [dict(fields, id="valid")])
            rows[name] = dict(fields, etag=tag, raw=raw)
        except (ValueError, KeyError, HTTPException, OverflowError):
            skipped += 1
    return rows, skipped


def serialize(row, zone, raw=""):
    def esc(value):
        return (
            value.replace("\\", "\\\\")
            .replace("\r", "")
            .replace("\n", r"\n")
            .replace(",", "\\,")
            .replace(";", "\\;")
        )

    start = (
        datetime.fromisoformat(row["day"] + "T" + row["time"])
        .replace(tzinfo=zone)
        .astimezone(timezone.utc)
    )
    stamp = "%Y%m%dT%H%M%SZ"
    lines = (
        raw.splitlines()
        if raw
        else [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//CatppuccinDock//KO",
            "BEGIN:VEVENT",
            "UID:" + row["id"] + "@catppuccindock",
            "END:VEVENT",
            "END:VCALENDAR",
        ]
    )
    i, j = lines.index("BEGIN:VEVENT") + 1, lines.index("END:VEVENT")
    changes = [
        "DTSTAMP:" + datetime.now(timezone.utc).strftime(stamp),
        "DTSTART:" + start.strftime(stamp),
        "DTEND:" + (start + timedelta(minutes=row["minutes"])).strftime(stamp),
        "SUMMARY:" + esc(row["title"]),
        "LOCATION:" + esc(row["place"]),
    ]
    keep = [
        l
        for l in re.sub(r"\n[ \t]", "", "\n".join(lines[i:j])).splitlines()
        if not re.match(r"^(DTSTAMP|DTSTART|DTEND|SUMMARY|LOCATION)[:;]", l)
    ]
    return ("\r\n".join([*lines[:i], *keep, *changes, *lines[j:]]) + "\r\n").encode()


def digest(row):
    return hashlib.sha256(
        repr([row[k] for k in ("title", "day", "time", "minutes", "place")]).encode()
    ).hexdigest()


def reconcile(c, scope, zone, local, prior, selected):
    remote, skipped = read_calendar(c, scope, zone)
    mapping = dict(prior)
    rows = {r["id"]: r for r in local}
    pulled = pushed = conflicts = 0
    pending = []
    for name, item in remote.items():
        tag = item.pop("etag")
        raw = item.pop("raw")
        old = mapping.get(name, {})
        key = old.get("id") or new_id()
        if not old and name.startswith("dock-") and name[5:-4] in selected:
            key = name[5:-4]
        current = rows.get(key)
        state = digest(item)
        if (old and not current) or (current and current["repeat"] != "한 번"):
            conflicts += 1
            continue
        if (
            not current
            or digest(current) == old.get("hash")
            or digest(current) == state
        ):
            if not current or digest(current) != state:
                rows[key] = dict(item, id=key)
                pulled += 1
            mapping[name] = {"id": key, "hash": state}
        elif state == old.get("hash") and re.fullmatch(r'"[ -~]{1,180}"', tag):
            pending.append((name, current, {"If-Match": tag}, raw))
        else:
            conflicts += 1
    bound = {v["id"] for v in mapping.values()}
    conflicts += len(set(mapping) - set(remote))
    for row in local:
        if (
            row["id"] in selected - bound
            and row["repeat"] == "한 번"
            and "dock-" + row["id"] + ".ics" not in remote
        ):
            pending.append(
                ("dock-" + row["id"] + ".ics", row, {"If-None-Match": "*"}, "")
            )
    records = validate("calendar", list(rows.values()))
    for name, row, headers, raw in pending[:12]:
        try:
            c.exchange(
                "/" + name,
                auth=basic(scope, c.secret),
                headers={**headers, "Content-Type": "text/calendar; charset=utf-8"},
                body=serialize(row, zone, raw),
                method="PUT",
                mode="empty",
            )
            mapping[name] = {"id": row["id"], "hash": digest(row)}
            pushed += 1
        except (ServiceError, OSError):
            conflicts += 1
    return (
        records,
        mapping,
        dict(
            pulled=pulled,
            pushed=pushed,
            skipped=skipped,
            conflicts=conflicts,
            pending=max(0, len(pending) - 12),
        ),
    )


@router.post("/{key}/sync", dependencies=[Depends(require_mutation_header)])
def sync(key: str, payload: dict, user: User = Depends(require_user)):
    from app.modules.registry import registry

    if "personal" in registry.disabled:
        raise HTTPException(404, "캘린더가 꺼져 있습니다.")
    ids = payload.get("ids", [])
    if (
        not isinstance(ids, list)
        or len(ids) > 1000
        or not all(isinstance(k, str) for k in ids)
    ):
        raise HTTPException(422, "동기화 대상을 확인하세요.")
    try:
        zone = ZoneInfo(str(payload.get("zone", "Asia/Seoul")))
    except (KeyError, ValueError):
        raise HTTPException(422, "시간대를 확인하세요.") from None
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "잠시 후 다시 시도하세요.")
    try:
        with SessionLocal.begin() as db:
            db.scalar(select(User.id).where(User.id == user.id).with_for_update())
            src = IntegrationStore("caldav").owned(db, key, user, lock=True)
            if not src.config["enabled"]:
                raise HTTPException(409, "중지된 연결입니다.")
            ref = "dav-" + key
            row = db.get(DockRecord, (user.id, ref))
            app = db.get(AppDocument, (user.id, "calendar"))
            if (app.revision if app else "") != payload.get("revision"):
                raise HTTPException(409, "일정이 변경됐습니다. 새로고침하세요.")
            source = src.config["base_url"] + "|" + src.config["scope"]
            old = row.data["map"] if row and row.data["source"] == source else {}
            c = Client(
                src.config, cipher().decrypt(src.token_encrypted.encode()).decode()
            )
            records, state, report = reconcile(
                c, src.config["scope"], zone, app.records if app else [], old, set(ids)
            )
            if not app:
                app = AppDocument(user_id=user.id, app="calendar")
                db.add(app)
            app.records, app.count, app.revision = records, len(records), new_id()
            app.updated_at = time.time()
            db.merge(
                DockRecord(
                    user_id=user.id, key=ref, data={"map": state, "source": source}
                )
            )
            return report
    except (ServiceError, OSError, ValueError):
        raise HTTPException(
            502, "캘린더 주소와 DAV 읽기·쓰기 권한을 확인하세요."
        ) from None
    finally:
        slots.release()
