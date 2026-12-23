"""Bounded daily size samples and recent successful job heartbeats."""

from app.db.models import DockRecord
from app.db.session import SessionLocal
from app.api.dependencies import require_user
from app.db.models import User
from fastapi import Depends, HTTPException
from ..schemas import Key
from ..teams.limits import source

KINDS = {"healthchecks", "clickhouse", "garage"}


def record(db, connection, payload):
    kind = connection.provider
    if kind=="changedetection":
        from ..automation.linkup import notify_changes
        notify_changes(db,connection,payload.get("changes",{}))
        return
    if kind not in KINDS:
        return
    uid = connection.user_id
    name = "samples:" + connection.id
    row = db.get(DockRecord, (uid, name))
    if not row:
        row = DockRecord(user_id=uid, key=name, data={}, secret="")
        db.add(row)
    old = (
        row.data.get("values", {})
        if row.data.get("revision") == connection.revision
        else {}
    )
    now = int(connection.checked_at)
    new = {}
    fastest = None
    for v in payload["records"]:
        if "id" not in v:
            continue
        key = v["id"]
        history = old.get(key, [])
        if kind == "healthchecks":
            if (
                v["last"]
                and v["state"] == "up"
                and (not history or history[-1] != v["last"])
            ):
                history = [*history, v["last"]]
            new[key] = history[-32:]
            continue
        points = [p for p in history if now - p[0] < 86400 * 90]
        prior = next((r for r in reversed(points) if now - r[0] >= 3600), None)
        if not prior and points and now - points[0][0] >= 60:
            prior = points[0]
        if prior:
            rate = (v["size"] - prior[1]) * 3600 / (now - prior[0]) / 2**20
            v.update(rate=rate, baseline=prior[0])
            if rate > 0 and (fastest is None or rate > fastest[0]):
                fastest = (rate, v["title"])
        # Preserve first observation of day and latest, up to 90 days.
        if len(points) > 1 and points[-2][0] // 86400 == now // 86400:
            points.pop()
        new[key] = [
            *points,
            [now, v["size"], v.get("raw"), v.get("packed"), v.get("queries")],
        ]
    row.data = dict(revision=connection.revision, values=new)
    if kind == "clickhouse":
        if fastest:
            payload["metrics"].update(table=fastest[1], growth=fastest[0])
        elif any("rate" in v for v in payload["records"]):
            payload["metrics"].update(table="증가 없음", growth=0)


def samples(key: Key, item: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        connection = source(db, user.id, key)
        if connection.provider not in KINDS or not connection.config["enabled"]:
            raise HTTPException(404)
        row = db.get(DockRecord, (user.id, "samples:" + key))
        if not row or row.data["revision"] != connection.revision:
            return []
        return row.data["values"].get(item, [])
