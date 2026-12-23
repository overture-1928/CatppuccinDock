"""User-owned deletion snapshots and bounded, conflict-aware undo."""
import time
from fastapi import HTTPException
from sqlalchemy import delete, func, select
from app.dashboard.layouts import detach_tabs
from app.db.models import Bookmark, BookmarkVisit, SavedBookmark, TodayTask, Category, SharedPlacement, Tab, TrashItem, WidgetInstance, ServiceIntegration

MODELS = {'tabs': Tab, 'categories': Category, 'bookmarks': Bookmark}

def columns(row):
    return {column.name: getattr(row, column.name) for column in row.__table__.columns}

def snapshot(db, user_id, *, tab_id=None, category_id=None, bookmark_id=None, include_tasks=False):
    tabs = list(db.scalars(select(Tab).where(Tab.user_id==user_id).order_by(Tab.id))) if not category_id and not bookmark_id else []
    if tab_id:
        tabs = [row for row in tabs if row.id==tab_id]
    categories = list(db.scalars(select(Category).where(Category.user_id==user_id).order_by(Category.id))) if not bookmark_id else []
    if tab_id:
        categories = [row for row in categories if row.tab_id==tab_id]
    if category_id:
        categories = [row for row in categories if row.id==category_id]
    bookmarks = list(db.scalars(select(Bookmark).where(Bookmark.user_id==user_id).order_by(Bookmark.id)))
    if tab_id or category_id:
        ids = {row.id for row in categories}
        bookmarks = [row for row in bookmarks if row.category_id in ids]
    if bookmark_id:
        bookmarks = [row for row in bookmarks if row.id==bookmark_id]
    ids = [row.id for row in bookmarks]
    placements = list(db.scalars(select(SharedPlacement).where(SharedPlacement.bookmark_id.in_(ids)).order_by(SharedPlacement.bookmark_id)))
    # Only an account-wide backup/restore includes the dashboard.
    widgets = [] if tab_id or category_id or bookmark_id else db.scalars(
        select(WidgetInstance).where(WidgetInstance.user_id == user_id).order_by(WidgetInstance.id))
    saved = db.scalars(select(SavedBookmark).where(SavedBookmark.user_id == user_id,
        SavedBookmark.bookmark_id.in_(ids)).order_by(SavedBookmark.bookmark_id))
    personal = {'saved': [columns(row) for row in saved]}
    if include_tasks:
        tasks = db.scalars(select(TodayTask).where(TodayTask.user_id == user_id).order_by(TodayTask.id))
        personal['tasks'] = [columns(row) for row in tasks]
    return personal | {'widgets': [columns(row) for row in widgets], 'tabs': [columns(row) for row in tabs], 'categories': [columns(row) for row in categories],
            'bookmarks': [columns(row) for row in bookmarks], 'placements': [columns(row) for row in placements]}

def remember(db, user_id, kind, label, data):
    db.execute(delete(TrashItem).where(TrashItem.user_id==user_id, TrashItem.expires_at < time.time()))
    row = TrashItem(user_id=user_id, kind=kind, label=label[:160], snapshot=data, expires_at=time.time()+30*86400)
    db.add(row); db.flush()
    # Keep the last 100 operations, including hierarchy snapshots.
    old = list(db.scalars(select(TrashItem).where(TrashItem.user_id==user_id).order_by(TrashItem.created_at.desc(), TrashItem.id.desc()).offset(100)))
    for item in old: db.delete(item)
    return row.id

def erase(db, data):
    ids = [row['id'] for row in data['bookmarks']]
    if data.get('tasks'):
        db.execute(delete(TodayTask).where(TodayTask.id.in_([row['id'] for row in data['tasks']])))
    db.execute(delete(BookmarkVisit).where(BookmarkVisit.bookmark_id.in_(ids)))
    db.execute(delete(SavedBookmark).where(SavedBookmark.bookmark_id.in_(ids)))
    db.execute(delete(SharedPlacement).where(SharedPlacement.bookmark_id.in_(ids)))
    db.execute(delete(Bookmark).where(Bookmark.id.in_(ids)))
    db.execute(delete(Category).where(Category.id.in_([row['id'] for row in data['categories']])))
    if data.get('widgets'):
        db.execute(delete(WidgetInstance).where(WidgetInstance.id.in_([row['id'] for row in data['widgets']])))
    db.execute(delete(Tab).where(Tab.id.in_([row['id'] for row in data['tabs']])))

def restore_tasks(db, user, tasks):
    count = db.scalar(select(func.count()).select_from(TodayTask).where(TodayTask.user_id == user.id))
    if count + len(tasks) > 200:
        raise HTTPException(409, '할 일을 복원하면 200개를 넘습니다. 목록을 먼저 정리해 주세요.')
    for task in tasks:
        if task['user_id'] != user.id or db.get(TodayTask, task['id']):
            raise HTTPException(409, '할 일을 복원할 수 없습니다.')
        db.add(TodayTask(**task))


def restore_reading(db, user, saved):
    from app.services.library import allowed_link_ids

    keys = [row['bookmark_id'] for row in saved if row['user_id'] == user.id]
    rows = db.execute(select(Bookmark.id, SharedPlacement.link_id)
                      .outerjoin(SharedPlacement, SharedPlacement.bookmark_id == Bookmark.id)
                      .where(Bookmark.user_id == user.id, Bookmark.id.in_(keys))).all()
    allowed = allowed_link_ids(db, user) if any(link for _, link in rows) else set()
    if len(rows) != len(saved) or any(link and link not in allowed for _, link in rows):
        raise HTTPException(409, '삭제됐거나 접근할 수 없는 북마크가 있어 복원하지 않았습니다.')
    # Re-saving a bookmark after reading it is deliberate. Keep its newer position.
    existing = set(db.scalars(select(SavedBookmark.bookmark_id).where(SavedBookmark.bookmark_id.in_(keys))))
    db.add_all(SavedBookmark(**row) for row in saved if row['bookmark_id'] not in existing)


def restore(db, item, user):
    restore_snapshot(db, item.kind, item.snapshot, user)
    db.delete(item)


def restore_snapshot(db, kind, data, user):
    if kind == 'tasks':
        restore_tasks(db, user, data['tasks'])
        if data.get('plans'):
            from app.modules.hub.workspace.desk import restore_plans
            restore_plans(db, user, data['plans'])
    elif kind == 'read-later':
        restore_reading(db, user, data['saved'])
    elif kind == 'bookmark-import':
        from .browser_bookmarks import undo_selection
        undo_selection(db, user, data)
    elif kind == 'task-import':
        from app.modules.hub.workspace.desk import remove_tasks
        imported = []
        for values in data['tasks']:
            row = db.get(TodayTask, values['id'])
            if not row or row.user_id != user.id or columns(row) != values:
                raise HTTPException(409, '가져온 뒤 변경된 할 일이 있어 취소하지 않았습니다. 목록에서 확인하세요.')
            imported.append(row)
        if remove_tasks(db, user, imported):
            raise HTTPException(409, '반복 규칙이나 선행 작업에 사용 중인 항목이 있어 취소하지 않았습니다.')
        for row in imported:
            db.delete(row)
    elif kind == 'bookmark-edit':
        for before,after in zip(data['before'],data['after']):
            row=db.get(Bookmark,before['id'])
            if not row or row.user_id!=user.id or columns(row)!=after: raise HTTPException(409,'편집 후 변경된 항목이 있어 되돌릴 수 없습니다.')
            parent=db.get(Category,before['category_id'])
            if not parent or parent.user_id!=user.id: raise HTTPException(409,'이전 카테고리를 먼저 복원해 주세요.')
            for key,value in before.items(): setattr(row,key,value)
        if change := data.get('annotation'):
            from app.schemas.portal import AnnotationChange
            from app.services.bookmark_annotations import update_annotation

            inverse = AnnotationChange(before=change['after'], after=change['before'])
            update_annotation(db, user.id, data['before'][0]['id'], inverse)
    elif kind == 'order':
        model = MODELS[data['kind']]
        query = select(model).where(model.user_id==user.id)
        if model is Category: query = query.where(Category.tab_id==data['parent_id'])
        if model is Bookmark: query = query.where(Bookmark.category_id==data['parent_id'])
        rows = list(db.scalars(query.order_by(model.position, model.id)))
        if [row.id for row in rows] != data['after']:
            raise HTTPException(409, '목록이 변경되어 이 순서 변경을 되돌릴 수 없습니다.')
        by_id = {row.id: row for row in rows}
        for index, row_id in enumerate(data['before']): by_id[row_id].position = index
    else:
        if kind == 'replace':
            if 'previous_desk' in data:
                from app.modules.hub.portability.portable import undo
                undo(db,user.id,data)
            if data.get('previous_preferences') is not None:
                from app.db.models import PersonalPreference
                personal=db.get(PersonalPreference,user.id)
                if (personal.values if personal else {}) != data['expected_preferences']: raise HTTPException(409,'개인 설정이 변경되어 되돌릴 수 없습니다.')
                if personal: personal.values=data['previous_preferences']
                else: db.add(PersonalPreference(user_id=user.id,values=data['previous_preferences']))
            if data.get('previous_settings') is not None:
                from app.db.models import Setting
                if user.role != 'admin': raise HTTPException(403, '공통 설정은 관리자만 되돌릴 수 있습니다.')
                setting = db.scalar(select(Setting).where(Setting.key=='portal').with_for_update())
                if setting.value != data['expected_settings']: raise HTTPException(409, '공통 설정이 변경되어 되돌릴 수 없습니다.')
                setting.value = data['previous_settings']
            # Older snapshots precede the favorite column; its old value was false.
            for part in (data['expected'],data['previous']):
                part.setdefault('saved', [])
                part['widgets'] = sorted(detach_tabs(part.get('widgets', []), part['tabs']), key=lambda w: w['id'])
                for values in part['bookmarks']: values.setdefault('favorite',False)
            current = snapshot(db, user.id, include_tasks='tasks' in data['expected'])
            if current != data['expected']:
                raise HTTPException(409, '복원 후 편집한 내용이 있어 덮어쓰기를 취소할 수 없습니다.')
            erase(db, current)
            data = data['previous']
        for key, model in MODELS.items():
            for values in data[key]:
                if values['user_id'] != user.id or db.get(model, values['id']):
                    raise HTTPException(409, '동일 항목이 이미 존재합니다. 현재 목록을 확인해 주세요.')
                if model is Tab and values.get('background_id'):
                    from app.db.models import BackgroundImage
                    image = db.get(BackgroundImage, values['background_id'])
                    if not image or image.user_id != user.id:
                        raise HTTPException(409, '배경 GIF가 삭제되어 복원할 수 없습니다.')
                if model is Category:
                    parent = db.get(Tab, values['tab_id'])
                    if not parent or parent.user_id != user.id:
                        raise HTTPException(409, '상위 탭을 먼저 복원해 주세요.')
                if model is Bookmark:
                    parent = db.get(Category, values['category_id'])
                    if not parent or parent.user_id != user.id:
                        raise HTTPException(409, '상위 카테고리를 먼저 복원해 주세요.')
                db.add(model(**values))
            db.flush()
        widgets = data.get('widgets', [])
        tab_ids = {tab['id'] for tab in data['tabs']}
        if any(w['user_id'] != user.id or (w.get('tab_id') and w['tab_id'] not in tab_ids) for w in widgets):
            raise HTTPException(409, '위젯의 소유자를 확인하세요.')
        bottom = 0
        if widgets and kind != 'replace':
            layouts = db.scalars(select(WidgetInstance.layout).where(WidgetInstance.user_id == user.id))
            bottom = max((layout['y'] + layout['h'] for layout in layouts), default=0)
        for values in detach_tabs(widgets, data['tabs'], bottom):
            connection = db.get(ServiceIntegration, values['integration_id']) if values['integration_id'] else None
            if not connection or connection.user_id != user.id:
                values['integration_id'] = None
            db.add(WidgetInstance(**values))
        from app.db.models import SharedLink
        for placement in data['placements']:
            if db.get(SharedLink, placement['link_id']): db.add(SharedPlacement(**placement))
            else:
                # Never turn an unavailable managed bookmark into a personal one.
                row = db.get(Bookmark, placement['bookmark_id'])
                if row: db.delete(row)
        db.flush()
        restored_ids = {row['id'] for row in data['bookmarks']}
        if restored_ids:
            from app.services.aliases import sync_restored
            sync_restored(db, user.id, restored_ids)
        for row in data.get('saved', []):
            if row['user_id'] == user.id and row['bookmark_id'] in restored_ids and db.get(Bookmark, row['bookmark_id']):
                db.add(SavedBookmark(**row))
        if data.get('tasks'):
            restore_tasks(db, user, data['tasks'])


def references_image(data, image_id):
    if 'previous' in data: return references_image(data['previous'], image_id)
    return any(row.get('background_id') == image_id for row in data.get('tabs', []))
