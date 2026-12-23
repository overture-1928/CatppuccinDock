"""Alias groups contain only personal bookmark IDs belonging to the current owner."""
from sqlalchemy import select

from app.db.models import Bookmark, DockHub, DockRecord
from app.services.library import shared_links_for_bookmarks


def alias_rows(db, user_id, ids):
    hub = db.get(DockHub, user_id)
    aliases = hub.settings.get('aliases', {}) if hub else {}
    groups = {aliases[key] for key in ids if key in aliases}
    if not groups:
        return []
    members = [key for key, value in aliases.items() if value in groups]
    rows = list(db.scalars(select(Bookmark).where(Bookmark.user_id == user_id, Bookmark.id.in_(members))))
    shared = shared_links_for_bookmarks(db, members)
    return [r for r in rows if r.id not in shared]


def individual(db, user_id):
    row=db.get(DockRecord,(user_id,'desk'))
    return set(row.data.get('utility',{}).get('local_aliases',[])) if row else set()


def synchronize(source, others, local=()):
    for other in others:
        for key in ('url', 'name', 'icon', 'icon_color'):
            if key == 'url' or (source.id not in local and other.id not in local):
                setattr(other, key, getattr(source, key))


def sync_restored(db, user_id, restored):
    hub = db.get(DockHub, user_id)
    if not hub or not hub.settings.get('aliases'):
        return
    groups = hub.settings['aliases']
    rows = alias_rows(db, user_id, restored)
    current = {groups[r.id]: r for r in rows if r.id not in restored}
    for row in rows:
        source = current.get(groups[row.id])
        if source and row.id in restored:
            synchronize(source, [row], individual(db, user_id))
