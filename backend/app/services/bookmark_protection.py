"""Shared metadata for bulk cleanup and undo. Never return the contents of personal notes."""
from sqlalchemy import select

from app.db.models import DockHub, DockRecord, SavedBookmark


def protection_reasons(db, user, rows, shared):
    saved = set(db.scalars(select(SavedBookmark.bookmark_id).where(SavedBookmark.user_id == user.id)))
    hub = db.get(DockHub, user.id)
    settings = hub.settings if hub else {}
    extra = settings.get('extra', {})
    companion = db.get(DockRecord, (user.id, "wave:companion"))
    spaces = {space['id'] for space in companion.data.get('spaces', [])
              if space.get('note') or space.get('widgets') or space.get('tasks')} if companion else set()
    reasons = {}
    for row in rows:
        flags = {
            'favorite': row.favorite, 'managed': row.id in shared, 'saved': row.id in saved,
            'alias': row.id in settings.get('aliases', {}),
            'note': bool(extra.get('notes', {}).get(row.id)),
            'tags': bool(extra.get('tags', {}).get(row.id)),
            'workspace': row.id in spaces,
            'bound': row.id in settings.get('routes', {}) or bool(extra.get('bindings', {}).get(row.id)),
        }
        reasons[row.id] = [name for name, active in flags.items() if active]
    return reasons
