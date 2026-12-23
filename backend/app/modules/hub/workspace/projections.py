"""Apply account and room preferences after remote cache lookup."""

from fastapi import HTTPException
from app.db.models import DockRecord
from app.db.session import SessionLocal


def augment(uid, key, provider, payload):
    with SessionLocal() as db:
        prefs = db.get(DockRecord, (uid, "lens:" + key))
        if not prefs or not prefs.data:
            return payload
        p = prefs.data
        metrics = dict(payload["metrics"])
        records = payload.get("records", [])
        if provider == "homebox" and "parts" in p:
            stock = {v["id"]: v["quantity"] for v in records}
            metrics.update(
                shortage=sum(stock.get(it["id"], 0) < it["need"] for it in p["parts"])
            )
            records = [dict(bom=p), *records]
        if provider == "octoprint" and "jobs" in p:
            records = [dict(jobs=p["jobs"]), *records]
        if provider == "booklore" and "room" in p:
            from ..personal.catalogue import load_club

            try:
                _, state = load_club(db, uid, p["owner"], p["room"])
            except HTTPException:
                return payload
            if state["history"]:
                target = state["history"][0]
                metrics.update(
                    book=target["title"], target=f"{target['start']}–{target['end']}쪽"
                )
            records = [dict(binding=p), *records]
        if provider == "grist" and "column" in p:
            col = p["column"]
            if col:
                n = sum(v["values"].get(col) == p["value"] for v in records)
                metrics.update(match=n, filter=f"{col} = {p['value']}")
            records = [dict(lens=p), *records]
        return {**payload, "metrics": metrics, "records": records}
