"""Persist the bookmark pane independently of tabs and the dashboard grid."""
import time

from fastapi import HTTPException
from sqlalchemy import select

from app.db.models import BookmarkLayout, DeviceGrid, DockRecord, WidgetInstance, new_id
from app.modules.registry import registry
from .schemas import MAX_NEW_WIDGETS
from .service import rows_for, snapshot, validate


def selected_grid(db,user,device):
    if device not in ('','desktop','tablet','mobile'):
        raise HTTPException(422,'기기 종류를 확인하세요.')
    return db.get(DeviceGrid,(user.id,device)) if device else db.get(BookmarkLayout,user.id)


def read_grid(db, user, device=''):
    row=selected_grid(db,user,device)
    if device and not row:
        base = read_grid(db, user)
        return dict(base, revision='', base_revision=base['revision'])
    if row is None:
        return {'revision': '', 'tiles': []}
    # Deleted widget instances (including after a backup restore) are no longer available.
    ids = db.scalars(select(WidgetInstance.id).where(WidgetInstance.user_id == user.id))
    owned = {'widget-' + key for key in ids}
    return {'revision': row.revision, 'tiles': [
        tile for tile in row.tiles if not tile['i'].startswith('widget-') or tile['i'] in owned
    ]}


def remember_grid(db, user, device, tiles):
    if 'hub' in registry.disabled:
        return
    key = 'grid-' + (device or 'default')
    history = db.get(DockRecord, (user.id, key))
    if not history:
        history = DockRecord(user_id=user.id, key=key, data={})
        db.add(history)
    items = history.data.get('items', [])
    if not items or items[0]['tiles'] != tiles:
        history.data = {'items': [{'at': time.time(), 'tiles': tiles}, *items][:15]}


def write_grid(db, user, payload, device=''):
    row=selected_grid(db,user,device)
    if (row.revision if row else '') != payload.revision:
        raise HTTPException(409, '다른 화면에서 배치가 변경되어 최신 배치를 불러왔습니다. 다시 시도하세요.')
    # The caller holds the owner's lock across the comparison and write.
    # With no device override the effective version is the common grid.
    inherited = None
    if device and (row is None or payload.follow_common):
        inherited = read_grid(db, user)
        if payload.base_revision is not None and payload.base_revision != inherited['revision']:
            raise HTTPException(409, '공통 배치가 변경되었습니다. 최신 내용을 확인하세요.')
    if payload.follow_common:
        if not device or not row or payload.create or payload.tiles or payload.base_revision is None:
            raise HTTPException(422, '공통 배치를 적용할 기기와 버전을 확인하세요.')
        remember_grid(db, user, device, row.tiles)
        db.delete(row)
        return dict(inherited, revision='', base_revision=inherited['revision'], dashboard=None)
    tiles = [tile.model_dump() for tile in payload.tiles]
    ids = {tile['i'] for tile in tiles}
    if ('new-widget' in ids) != (payload.create is not None):
        raise HTTPException(422, '새 위젯을 배치할 위치를 확인하세요.')
    existing = rows_for(db, user.id)
    allowed = {'widget-' + widget.id for widget in existing}
    shortcut = registry.widgets.get('personal.app')
    if shortcut:
        apps = shortcut.options.model_json_schema()['properties']['target_app']['enum']
        if not registry.allowed('personal.app', user):
            previous = {tile['i'] for tile in row.tiles} if row else set()
            apps = previous.intersection(apps)
        allowed.update(apps)
    if ids - allowed - {'new-widget'}:
        raise HTTPException(422, '배치할 수 없는 앱이나 위젯입니다. 목록을 새로고침하세요.')

    # New service cards and their placement must succeed or roll back together.
    dashboard = None
    if payload.create is not None:
        if len(existing) >= MAX_NEW_WIDGETS:
            raise HTTPException(422, '위젯 탭에 48개까지 저장할 수 있습니다. 내 위젯에서 선택해 주세요.')
        values = validate(db, user, payload.create)
        grid = values['layout']
        grid.update(x=0, y=max((w.layout['y'] + w.layout['h'] for w in existing), default=0))
        if grid['y'] > 120000:
            raise HTTPException(422, '위젯 탭에 배치할 공간을 확인하세요.')
        created = WidgetInstance(user_id=user.id, **values)
        db.add(created)
        db.flush()
        for tile in tiles:
            if tile['i'] == 'new-widget':
                tile['i'] = 'widget-' + created.id
        dashboard = snapshot(rows_for(db, user.id))
    if row is None:
        row = DeviceGrid(user_id=user.id,device=device) if device else BookmarkLayout(user_id=user.id)
        db.add(row)
    previous = row.tiles if row.tiles is not None else inherited and inherited['tiles']
    if previous is not None and previous != tiles:
        remember_grid(db, user, device, previous)
    row.tiles = tiles
    row.revision = new_id()
    return {'revision': row.revision, 'tiles': row.tiles, 'dashboard': dashboard}
