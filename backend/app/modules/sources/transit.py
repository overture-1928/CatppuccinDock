"""Read the GTFS-RT TripUpdate subset from protobuf or its JSON representation."""

from datetime import datetime
from zoneinfo import ZoneInfo
import time
import json
from .linked import card, plain


def number(buf, i):
    n = 0
    for shift in range(0, 70, 7):
        b = buf[i]
        i += 1
        n |= (b & 127) << shift
        if b < 128:
            return n, i
    raise ValueError


def fields(buf, want):
    i = 0
    while i < len(buf):
        tag, i = number(buf, i)
        kind = tag & 7
        key = tag >> 3
        if kind == 0:
            v, i = number(buf, i)
        else:
            if kind == 2:
                n, i = number(buf, i)
            elif kind == 1:
                n = 8
            elif kind == 5:
                n = 4
            else:
                raise ValueError
            if n > len(buf) - i:
                raise ValueError
            v = buf[i : i + n]
            i += n
        if key in want:
            yield key, v


def nested(buf, key):
    return next((v for k, v in fields(buf, [key])), b"")


def string(v):
    return bytes(v).decode("utf-8")[:100] if v else ""


def trips(raw):
    if raw.lstrip().startswith(b"{"):
        data = json.loads(raw)
        for v in data["entity"]:
            upd = v.get("tripUpdate") or v.get("trip_update")
            if not upd or v.get("isDeleted"):
                continue
            info = upd["trip"]
            if info.get("scheduleRelationship", info.get("schedule_relationship")) in (
                "CANCELED",
                "DELETED",
                3,
                7,
            ):
                continue
            yield (
                info.get("routeId")
                or info.get("route_id")
                or info.get("tripId")
                or info.get("trip_id"),
                [
                    (
                        s.get("stopId") or s.get("stop_id"),
                        (s.get("arrival") or {}).get("time"),
                        (s.get("departure") or {}).get("time"),
                    )
                    for s in (
                        upd.get("stopTimeUpdate") or upd.get("stop_time_update") or []
                    )
                    if s.get("scheduleRelationship", s.get("schedule_relationship"))
                    not in ("SKIPPED", 1)
                ],
            )
        return
    for _, entity in fields(memoryview(raw), [2]):
        if nested(entity, 2):
            continue
        update = nested(entity, 3)
        trip = nested(update, 1)
        if not trip or nested(trip, 4) in (3, 7):
            continue
        name = string(nested(trip, 5) or nested(trip, 1))
        stops = []
        for _, stop in fields(update, [2]):
            if nested(stop, 5) == 1:
                continue
            stops.append(
                (
                    string(nested(stop, 4)),
                    nested(nested(stop, 2), 2),
                    nested(nested(stop, 3), 2),
                )
            )
        yield name, stops


def transit(c, scope, auth):
    stop, walk, zone = scope.split("/", 2)
    tz = ZoneInfo(zone)
    raw = c.exchange(
        "",
        auth=auth,
        mode="bytes",
        accept="application/x-protobuf, application/json",
        cap=6 * 1024**2,
    )
    now = time.time()
    rows = []
    for name, stops in trips(raw):
        for i, (sid, arrival, departure) in enumerate(stops):
            if str(sid) != stop:
                continue
            at = int(arrival or departure or 0)
            if not now <= at <= now + 86400:
                continue
            following = [
                dict(stop=plain(sid), at=int(a or d))
                for sid, a, d in stops[i + 1 :]
                if sid and int(a or d or 0) >= at
            ][:30]
            rows.append(
                dict(
                    title=plain(name),
                    at=at,
                    leave=at - int(walk) * 60,
                    stop=stop,
                    following=following,
                )
            )
    rows.sort(key=lambda r: r["at"])

    def text(key):
        return (
            datetime.fromtimestamp(rows[0][key], tz).strftime("%H:%M") if rows else "—"
        )

    return card(
        c,
        dict(
            route=rows[0]["title"] if rows else "24시간 내 정보 없음",
            at=text("at"),
            leave=text("leave"),
        ),
        rows,
    )
