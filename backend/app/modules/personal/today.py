"""Account-wide tasks and bookmarks set aside for later."""
from hashlib import sha256
import json
import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select

from app.api.dependencies import require_mutation_header, require_user
from app.db.models import Bookmark, SavedBookmark, SharedPlacement, TodayTask, User
from app.db.session import SessionLocal
from app.schemas.today import TaskFields, TaskImport
from app.modules.hub.teams.planning import Estimate, save_estimate
from app.services.trash import columns, remember
from app.services.library import allowed_link_ids, resolve_shared

router = APIRouter(prefix='/api/today')
write = [Depends(require_mutation_header)]


class TaskEntry(TaskFields):
    estimate: Estimate | None = None
    plan_revision: str = Field("",max_length=64)


class Completion(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    done: bool


class ReadingSelection(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, str_max_length=128)
    revision: str = Field(pattern='^[0-9a-f]{64}$')
    ids: list[str] = Field(min_length=1, max_length=100)


class ReadingBatch(ReadingSelection):
    ids: list[str] = Field(min_length=1, max_length=500)


def reading_queue(db, user):
    # A shared bookmark can remain in the database after a grant was revoked.
    saved = db.execute(select(SavedBookmark.bookmark_id, SharedPlacement.link_id, SavedBookmark.saved_at)
                       .join(Bookmark, Bookmark.id == SavedBookmark.bookmark_id)
                       .outerjoin(SharedPlacement, SharedPlacement.bookmark_id == Bookmark.id)
                       .where(SavedBookmark.user_id == user.id, Bookmark.user_id == user.id)
                       .order_by(SavedBookmark.saved_at.desc(), SavedBookmark.bookmark_id)).all()
    allowed = allowed_link_ids(db, user) if any(link for _, link, _ in saved) else set()
    visible = [(key, timestamp) for key, link, timestamp in saved if link is None or link in allowed]
    revision = sha256(json.dumps(visible, separators=(',', ':')).encode()).hexdigest()
    return {'saved': [key for key, _ in visible], 'later_revision': revision, 'later_saved_at': dict(visible)}


def snapshot(db, user, *, reading_version=False):
    db.flush()
    tasks = db.scalars(select(TodayTask).where(TodayTask.user_id == user.id)
                       .order_by(TodayTask.created_at.desc(), TodayTask.id))
    reading = reading_queue(db, user)
    if not reading_version:
        del reading['later_revision'], reading['later_saved_at']
    return {
        'tasks': [{'id': task.id, 'name': task.name, 'done': task.done, 'due': task.due, 'important': task.important} for task in tasks],
        **reading,
    }


def lock_account(db, user):
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())


@router.get('')
def today(user: User = Depends(require_user), reading_version: bool = False):
    with SessionLocal() as db:
        return snapshot(db, user, reading_version=reading_version)


@router.post('/tasks', dependencies=write)
def create_task(payload: TaskEntry, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        if db.scalar(select(func.count()).select_from(TodayTask).where(TodayTask.user_id == user.id)) >= 200:
            raise HTTPException(422, '할 일은 200개까지 보관할 수 있어요. 완료한 항목을 정리해 주세요.')
        task = TodayTask(user_id=user.id, **payload.model_dump(exclude={"estimate","plan_revision"}))
        db.add(task)
        if payload.estimate:
            db.flush()
            save_estimate(db,user,task,payload.estimate,payload.plan_revision)
        return snapshot(db, user)


@router.post('/tasks/import', dependencies=write)
def import_tasks(payload: TaskImport, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        existing = db.scalars(select(TodayTask).where(TodayTask.user_id == user.id)).all()
        known = {(task.due, task.name.strip()) for task in existing}
        rows = []
        for task in payload.tasks:
            key = task.due, task.name
            if key in known:
                continue
            known.add(key)
            rows.append(TodayTask(user_id=user.id, **task.model_dump()))
        if len(existing) + len(rows) > 200:
            raise HTTPException(422, '할 일은 200개까지 보관할 수 있어요. 가져올 항목 수를 줄여 주세요.')
        if not rows:
            raise HTTPException(409, '모든 항목이 이미 저장돼 있습니다. 날짜와 제목을 확인하세요.')
        db.add_all(rows)
        db.flush()
        undo = remember(db, user.id, 'task-import', f'할 일 {len(rows)}개 가져오기',
                        {'tasks': [columns(row) for row in rows]})
        return snapshot(db, user) | {'undo_id': undo, 'imported': len(rows)}


def owned_task(db, user, task_id):
    lock_account(db, user)
    task = db.scalar(select(TodayTask).where(TodayTask.id == task_id, TodayTask.user_id == user.id))
    if not task:
        raise HTTPException(404, '할 일을 찾을 수 없습니다.')
    return task


@router.put('/tasks/{task_id}', dependencies=write)
def update_task(task_id: str, payload: Completion | TaskEntry, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        task = owned_task(db, user, task_id)
        if isinstance(payload, Completion):
            from app.modules.hub.workspace.desk import task_changed
            task_changed(db, user, task, payload.done)
        if isinstance(payload,TaskEntry) and "estimate" in payload.model_fields_set:
            save_estimate(db,user,task,payload.estimate,payload.plan_revision)
        for key, value in payload.model_dump(exclude={"estimate","plan_revision"}).items():
            setattr(task, key, value)
        return snapshot(db, user)


def discard(db, user, rows):
    if not rows:
        return snapshot(db, user)
    label = rows[0].name if len(rows) == 1 else f'완료한 할 일 {len(rows)}개 삭제'
    from app.modules.hub.workspace.desk import remove_tasks
    prior = remove_tasks(db,user,rows)
    undo = remember(db, user.id, 'tasks', label, {'tasks': [columns(row) for row in rows], 'plans':prior})
    for row in rows:
        db.delete(row)
    return snapshot(db, user) | {'undo_id': undo}


@router.delete('/tasks', dependencies=write)
def clear_completed(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        rows = db.scalars(select(TodayTask).where(TodayTask.user_id == user.id, TodayTask.done.is_(True))).all()
        return discard(db, user, rows)


@router.delete('/tasks/{task_id}', dependencies=write)
def delete_task(task_id: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        return discard(db, user, [owned_task(db, user, task_id)])


@router.post('/later/save', dependencies=write)
def save_many(payload: ReadingBatch, user: User = Depends(require_user)):
    if len(set(payload.ids)) != len(payload.ids):
        raise HTTPException(422, '같은 북마크를 두 번 선택할 수 없습니다.')
    with SessionLocal.begin() as db:
        lock_account(db, user)
        current = reading_queue(db, user)
        if payload.revision != current['later_revision']:
            raise HTTPException(409, '나중에 보기 목록이 바뀌었습니다. 최신 목록을 확인하고 다시 선택하세요.')
        new = [key for key in payload.ids if key not in current['later_saved_at']]
        if new:
            rows = db.execute(select(Bookmark.id, SharedPlacement.link_id)
                              .outerjoin(SharedPlacement, SharedPlacement.bookmark_id == Bookmark.id)
                              .where(Bookmark.user_id == user.id, Bookmark.id.in_(new))
                              .with_for_update(of=Bookmark)).all()
            shared = {link for _, link in rows if link is not None}
            if len(rows) != len(new) or (shared and not shared.issubset(allowed_link_ids(db, user))):
                raise HTTPException(409, '사용할 수 없는 북마크가 있습니다. 목록을 다시 확인하세요.')
            # Preserve selection order in the newest-first queue, even for a single batch.
            now = time.time()
            db.add_all(SavedBookmark(user_id=user.id, bookmark_id=key, saved_at=now - i / 1_000_000)
                       for i, key in enumerate(new))
        return snapshot(db, user, reading_version=True)


@router.post('/later/read', dependencies=write)
def mark_read(payload: ReadingSelection, user: User = Depends(require_user)):
    ids = set(payload.ids)
    if len(ids) != len(payload.ids):
        raise HTTPException(422, '같은 북마크를 두 번 선택할 수 없습니다.')
    with SessionLocal.begin() as db:
        lock_account(db, user)
        current = reading_queue(db, user)
        if payload.revision != current['later_revision'] or not ids.issubset(current['saved']):
            raise HTTPException(409, '나중에 보기 목록이 바뀌었습니다. 최신 목록을 확인하고 다시 선택하세요.')
        rows = db.scalars(select(SavedBookmark).where(
            SavedBookmark.user_id == user.id, SavedBookmark.bookmark_id.in_(ids)).with_for_update()).all()
        if len(rows) != len(ids):
            raise HTTPException(409, '나중에 보기 목록을 다시 확인하세요.')
        undo = remember(db, user.id, 'read-later', f'나중에 보기 {len(rows)}개 읽음 처리',
                        {'saved': [columns(row) for row in rows]})
        for row in rows:
            db.delete(row)
        return snapshot(db, user, reading_version=True) | {'read_undo_id': undo, 'read_count': len(rows)}


@router.put('/later/{bookmark_id}', dependencies=write)
def save_bookmark(bookmark_id: str, user: User = Depends(require_user), reading_version: bool = False):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        bookmark = db.scalar(select(Bookmark).where(Bookmark.id == bookmark_id, Bookmark.user_id == user.id))
        if not bookmark:
            raise HTTPException(404, '북마크를 찾을 수 없습니다.')
        resolve_shared(db, bookmark, user)
        if not db.get(SavedBookmark, bookmark_id):
            db.add(SavedBookmark(user_id=user.id, bookmark_id=bookmark_id))
        return snapshot(db, user, reading_version=reading_version)


@router.delete('/later/{bookmark_id}', dependencies=write)
def forget_bookmark(bookmark_id: str, user: User = Depends(require_user), reading_version: bool = False):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        db.execute(delete(SavedBookmark).where(SavedBookmark.user_id == user.id, SavedBookmark.bookmark_id == bookmark_id))
        return snapshot(db, user, reading_version=reading_version)
