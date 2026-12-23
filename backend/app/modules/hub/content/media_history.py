"""Retention applies only to playback positions saved by the dock."""

from typing import Literal
from app.db.models import DockRecord

MediaKind = Literal["video", "audio", "book", "podcast", "youtube"]
KEY = "orbit-positions"


def visible(items, prefs, now):
    days = prefs.get("retention", {}).get("media", 0)
    if days <= 0:
        return items
    return [item for item in items if item.get("at", 0) >= now - days * 86400]


def prune(db, uid, prefs, now):
    if prefs.get("retention", {}).get("media", 0) <= 0:
        return
    row = db.get(DockRecord, (uid, KEY), with_for_update=True)
    if row:
        saved = row.data.get("items", [])
        kept = visible(saved, prefs, now)
        if len(kept) != len(saved):
            row.data = {"items": kept}
