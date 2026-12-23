"""Selective bookmark recovery. The browser never receives the stored snapshots."""
import time
from collections import defaultdict
from typing import Literal
from urllib.parse import urlsplit

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select

from app.db.models import Bookmark, Category, SavedBookmark, SharedLink, SharedPlacement, Tab, TrashItem
from app.services.library import allowed_link_ids
from app.services.trash import columns, restore_snapshot

DELETIONS = ('tab', 'category', 'bookmarks', 'bookmark')
KINDS = (*DELETIONS, 'bookmark-edit', 'read-later')


class LinkChoice(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, str_max_length=36, str_min_length=1)
    entry: str
    id: str


class LinkRecovery(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    mode: Literal['deleted', 'moved', 'read']
    picks: list[LinkChoice] = Field(min_length=1, max_length=100)
    category_id: str | None = Field(None, min_length=1, max_length=36)


def history(db, user, keys=None):
    stmt = select(TrashItem).where(TrashItem.user_id == user.id, TrashItem.kind.in_(KINDS),
                                  TrashItem.expires_at > time.time())
    if keys is not None:
        stmt = stmt.where(TrashItem.id.in_(keys)).with_for_update()
    return list(db.scalars(stmt.order_by(TrashItem.created_at.desc(), TrashItem.id.desc())))


def destinations(db, user):
    return {key: f'{tab} / {name}' for key, name, tab in db.execute(
        select(Category.id, Category.name, Tab.name).join(Tab, Tab.id == Category.tab_id)
        .where(Tab.user_id == user.id, Category.user_id == user.id)
        .order_by(Tab.position, Tab.id, Category.position, Category.id))}


def move_pairs(data):
    # Never detach a rename, alias edit or annotation from its original undo.
    if data.get('annotation') or len(data['before']) != len(data['after']):
        return []
    pairs = []
    for before, after in zip(data['before'], data['after']):
        if before == after:
            continue
        if before['category_id'] == after['category_id'] or {
            **before, 'category_id': after['category_id'], 'position': after['position']
        } != after:
            return []
        pairs.append((before, after))
    return pairs


def host(url):
    try:
        return urlsplit(url).hostname or ''
    except ValueError:
        return ''


def describe(db, user, entries, targets):
    if not entries:
        return
    relevant = set()
    sources = set()
    for entry in entries:
        data = entry.snapshot
        if entry.kind == 'read-later':
            relevant.update(r['bookmark_id'] for r in data['saved'])
        elif entry.kind == 'bookmark-edit':
            relevant.update(r['id'] for r in data['before'])
        else:
            relevant.update(r['id'] for r in data['bookmarks'])
            sources.update(r['link_id'] for r in data.get('placements', []))
    # Bound the IN clause even when restoring from a large deleted hierarchy.
    live, later = {}, set()
    query = (select(Bookmark, SharedPlacement.link_id, SavedBookmark.bookmark_id)
             .outerjoin(SharedPlacement, SharedPlacement.bookmark_id == Bookmark.id)
             .outerjoin(SavedBookmark, (SavedBookmark.bookmark_id == Bookmark.id) &
                        (SavedBookmark.user_id == user.id))
             .where(Bookmark.user_id == user.id))
    ids = list(relevant)
    for offset in range(0, len(ids), 800):
        for bookmark, link, saved_id in db.execute(query.where(Bookmark.id.in_(ids[offset:offset + 800]))):
            live[bookmark.id] = columns(bookmark), link
            if link:
                sources.add(link)
            if saved_id:
                later.add(saved_id)
    shared = {}
    if sources:
        allowed = list(sources.intersection(allowed_link_ids(db, user)))
        for offset in range(0, len(allowed), 800):
            shared.update(db.execute(select(SharedLink.id, SharedLink.url).where(
                SharedLink.id.in_(allowed[offset:offset + 800]), SharedLink.published.is_(True))).all())
    tab_names = dict(db.execute(select(Tab.id, Tab.name).where(Tab.user_id == user.id)).all())
    for entry in entries:
        data = entry.snapshot
        mode = 'deleted' if entry.kind in DELETIONS else 'read' if entry.kind == 'read-later' else 'moved'
        placements = {r['bookmark_id']: r['link_id'] for r in data.get('placements', [])}
        saved = {r['bookmark_id'] for r in data.get('saved', [])}
        tabs = tab_names | {r['id']: r['name'] for r in data.get('tabs', [])}
        old = {r['id']: ' / '.join(filter(None, [tabs.get(r['tab_id']), r['name']]))
               for r in data.get('categories', [])}
        if mode == 'deleted':
            pairs = ((r, None) for r in sorted(data['bookmarks'], key=lambda b: (b['category_id'], b['position'], b['id'])))
        elif mode == 'moved':
            pairs = move_pairs(data)
        else:
            pairs = ((live[r['bookmark_id']][0], None) for r in data['saved']
                     if r['user_id'] == user.id and r['bookmark_id'] in live)
        for before, after in pairs:
            key = before['id']
            current, link_id = live.get(key, (None, None))
            if before['user_id'] != user.id or (mode == 'moved' and current is None):
                continue
            if mode == 'deleted':
                link_id = placements.get(key)
            if link_id is not None and link_id not in shared:
                continue
            category = before['category_id']
            blocked = ''
            if mode == 'deleted' and current:
                blocked = 'exists'
            elif mode == 'read' and key in later:
                blocked = 'saved'
            elif mode == 'moved' and current != after:
                blocked = 'changed'
            elif mode == 'moved' and category not in targets:
                blocked = 'parent'
            yield {'entry': entry.id, 'kind': entry.kind, 'mode': mode, 'id': key,
                   'created': entry.created_at, 'expires': entry.expires_at, 'name': before['name'],
                   'site': host(shared.get(link_id, before['url'])), 'managed': link_id is not None,
                   'favorite': before.get('favorite', False), 'saved': key in saved,
                   'location': targets.get(category) or old.get(category, ''),
                   'current': targets.get(after['category_id'], '') if after else '',
                   'original': category in targets, 'blocked': blocked}


def partition(data, mode, keys):
    """Split all references together, leaving hierarchy and expiry on the original entry."""
    picked, rest = {}, dict(data)
    if mode == 'deleted':
        picked.update(tabs=[], categories=[])
        parts = {'bookmarks': 'id', 'saved': 'bookmark_id', 'placements': 'bookmark_id'}
    elif mode == 'read':
        parts = {'saved': 'bookmark_id'}
    else:
        parts = {'before': 'id', 'after': 'id'}
    for part, field in parts.items():
        rows = data.get(part, [])
        picked[part] = [row for row in rows if row[field] in keys]
        rest[part] = [row for row in rows if row[field] not in keys]
    return picked, rest


def apply_selection(db, user, payload):
    groups = defaultdict(set)
    for pick in payload.picks:
        groups[pick.entry].add(pick.id)
    if len({p.id for p in payload.picks}) != len(payload.picks):
        raise HTTPException(422, '같은 북마크를 두 번 선택할 수 없습니다.')
    entries = history(db, user, list(groups))
    targets = destinations(db, user)
    destination = payload.category_id
    if destination is not None and (payload.mode != 'deleted' or destination not in targets):
        raise HTTPException(409, '복원할 카테고리를 다시 확인하세요.')
    available = {(r['entry'], r['id']) for r in describe(db, user, entries, targets)
                 if r['mode'] == payload.mode and not r['blocked'] and (r['original'] or destination)}
    if not all((p.entry, p.id) in available for p in payload.picks):
        raise HTTPException(409, '목록이 바뀌었거나 복원할 수 없는 링크가 있습니다. 다시 불러오세요.')
    if destination:
        last = db.scalar(select(func.max(Bookmark.position)).where(
            Bookmark.user_id == user.id, Bookmark.category_id == destination))
        start = (last + 1) if last is not None else 0
        positions = {p.id: min(10000, start + i) for i, p in enumerate(payload.picks)}
    for entry in entries:
        picked, rest = partition(entry.snapshot, payload.mode, groups[entry.id])
        if destination:
            picked['bookmarks'] = [dict(r, category_id=destination, position=positions[r['id']])
                                   for r in picked['bookmarks']]
        restore_snapshot(db, entry.kind, picked, user)
        remaining = len(rest.get('bookmarks', []))
        if payload.mode == 'read':
            remaining = len(rest['saved'])
        elif payload.mode == 'moved':
            pairs = move_pairs(rest)
            remaining = len(pairs)
            rest['before'] = [before for before, _ in pairs]
            rest['after'] = [after for _, after in pairs]
        if remaining or entry.kind in ('tab', 'category'):
            entry.snapshot = rest
            if entry.kind == 'bookmarks':
                entry.label = f'북마크 {remaining}개 삭제'
            elif entry.kind == 'read-later':
                entry.label = f'나중에 보기 {remaining}개 읽음 처리'
            elif entry.kind == 'bookmark-edit':
                entry.label = f'북마크 {remaining}개 이동'
        else:
            db.delete(entry)
    return {'ok': True, 'count': len(payload.picks), 'first_id': payload.picks[0].id}
