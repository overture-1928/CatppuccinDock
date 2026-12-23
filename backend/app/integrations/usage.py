"""Per-connection observations, bounded and scoped to the current version."""

import re
import time
import math
from fastapi import HTTPException
from app.db.models import DockRecord, WidgetInstance
from sqlalchemy import select

SENSITIVE = re.compile(
    r"key|auth|pass|secret|token|cookie|credential|session|email|signature|bearer|jwt|private",
    re.I,
)
UNIT = re.compile(
    r"(?:%|[kKmMgGT]?i?[bB](?:/s)?|[kmµu]?s|[kM]?Wh?|°[CF]|Hz|rpm|mm|cm|m|ratio|percent|bytes|seconds|milliseconds|count|requests)\Z"
)


def describe(data, secret=""):
    out = {}
    remaining = 512

    def visit(x, path, unit=""):
        nonlocal remaining
        remaining -= 1
        if remaining <= 0 or len(path) > 160 or len(out) >= 96 or path.count(".") >= 15:
            return
        if isinstance(x, (dict, list)):
            if isinstance(x, dict):
                u = x.get("unit")
                unit = u if isinstance(u, str) and UNIT.fullmatch(u) else ""
            pairs = x.items() if isinstance(x, dict) else enumerate(x[:3])
            for raw, v in pairs:
                if remaining <= 0 or len(out) >= 96:
                    break
                k = str(raw)
                if (
                    not re.fullmatch(r"[\w-]{1,32}", k)
                    or SENSITIVE.search(k)
                    or (secret and secret in k)
                    or re.search(r"[0-9a-f]{16,}", k, re.I)
                ):
                    continue
                visit(v, path + "." + k if path else k, unit)
            return
        if not path or x is None:
            return
        suffix = path.split("_")[-1]
        if not unit and "_" in path and UNIT.fullmatch(suffix):
            unit = suffix
        kind = (
            "boolean"
            if type(x) is bool
            else "number"
            if type(x) in (float, int)
            else "text"
        )
        out[path] = {"type": kind, "unit": unit if kind == "number" else ""}

    visit(data, "")
    return out


def observe_headers(c, r):
    def number(*names):
        for key in names:
            v = r.getheader(key)
            if isinstance(v, str) and re.fullmatch(r"[0-9]{1,12}", v.strip()):
                return int(v)

    left = number("X-RateLimit-Remaining", "RateLimit-Remaining")
    cap = number("X-RateLimit-Limit", "RateLimit-Limit")
    now = time.time()
    if left is not None:
        reset = number("X-RateLimit-Reset", "RateLimit-Reset")
        if reset is not None and reset < 86401:
            reset += now
        c.quota = dict(
            left=left,
            cap=cap,
            until=reset if reset and now < reset <= now + 604800 else now + 60,
        )
    wait = number("Retry-After")
    if wait and r.status in (429, 503):
        c.resume = now + min(86400, wait)


def record(db, row):
    return db.get(DockRecord, (row.user_id, "usage:" + row.id))


def load(db, row):
    r = record(db, row)
    return r.data if r and r.data.get("rev") == row.revision else {}


def matches(w, row):
    return w.integration_id == row.id or (
        w.widget_type == "custom.canvas"
        and any(
            b.get("server") == row.id and b.get("kind") == row.provider
            for b in w.config.get("blocks", [])
        )
    )


def limit(db, row, widget, now):
    data = load(db, row)
    q = data.get("quota", {})
    priority = data.get("priority", [])
    until = data.get("resume", 0)
    if priority and q.get("until", 0) > now and 0 < q["left"] <= data.get("reserve", 0):
        priority = [
            w.id
            for w in db.scalars(
                select(WidgetInstance).where(
                    WidgetInstance.user_id == row.user_id,
                    WidgetInstance.enabled.is_(True),
                    WidgetInstance.id.in_(priority),
                )
            )
            if matches(w, row)
        ]
    if q.get("until", 0) > now and (
        q["left"] <= 0
        or (q["left"] <= data.get("reserve", 0) and priority and widget not in priority)
    ):
        until = max(until, q["until"])
    if until > now:
        raise HTTPException(
            429,
            "서비스 호출 한도입니다. 재시도 시각과 우선 카드를 확인하세요.",
            headers={
                "X-Dock-Issue": "rate",
                "Retry-After": str(math.ceil(until - now)),
            },
        )


def persist(db, row, data):
    r = record(db, row)
    if not r:
        r = DockRecord(user_id=row.user_id, key="usage:" + row.id)
        db.add(r)
    r.data = {**data, "rev": row.revision}


def observe(db, row, client, output, error, widget):
    now = row.checked_at
    data = load(db, row).copy()
    buckets = {k: v for k, v in data.get("calls", {}).items() if int(k) > now - 3600}
    k = str(int(now // 60) * 60)
    counts = buckets.get(k, [0, 0, 0])
    buckets[k] = [
        counts[0] + 1,
        counts[1] + int(error),
        counts[2] + (client.requests if client else 0),
    ]
    data.update(calls=buckets)
    if client:
        if client.quota:
            data["quota"] = client.quota
        if client.resume:
            data["resume"] = client.resume
        raw = getattr(client, "shape", None)
        if raw is not None or (
            isinstance(output, dict) and isinstance(output.get("metrics"), dict)
        ):
            shape = (
                raw if raw is not None else describe(output["metrics"], client.secret)
            )
            if "baseline" not in data and shape:
                data["baseline"] = shape
            data["shape"] = shape
    persist(db, row, data)
