from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.api.dependencies import require_mutation_header, require_user
from app.db.models import Tab, User
from app.db.session import SessionLocal
from .bookmarks import read_grid, write_grid
from .schemas import BookmarkGrid, BookmarkResult, BookmarkWrite, Dashboard, RestoreWidget
from .service import catalog, replace, restore_widget, rows_for, snapshot

router = APIRouter(prefix='/api/dashboard')


def check_legacy_tab(db, user, tab_id):
    # The old routes remain usable only for a bookmark tab this user owns.
    if tab_id is not None and not db.scalar(select(Tab.id).where(Tab.id == tab_id, Tab.user_id == user.id)):
        raise HTTPException(404, '탭을 찾을 수 없습니다.')


@router.get('/catalog')
def widget_catalog(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return catalog(db, user)


@router.get('/layout', response_model=Dashboard)
@router.get('/tabs/{tab_id}', response_model=Dashboard, deprecated=True)
def layout(tab_id: str | None = None, user: User = Depends(require_user)):
    with SessionLocal() as db:
        check_legacy_tab(db, user, tab_id)
        return snapshot(rows_for(db, user.id))


@router.put('/layout', dependencies=[Depends(require_mutation_header)], response_model=Dashboard)
@router.put('/tabs/{tab_id}', dependencies=[Depends(require_mutation_header)], response_model=Dashboard, deprecated=True)
def update_layout(payload: Dashboard, tab_id: str | None = None, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        check_legacy_tab(db, user, tab_id)
        return replace(db, user, payload)


@router.post('/layout/restore', dependencies=[Depends(require_mutation_header)], response_model=Dashboard)
def restore_deleted_widget(payload: RestoreWidget, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        return restore_widget(db, user, payload)


@router.get('/bookmarks', response_model=BookmarkGrid)
def bookmarks(user: User = Depends(require_user), device: str = ""):
    with SessionLocal() as db:
        return read_grid(db, user, device)


@router.put('/bookmarks', dependencies=[Depends(require_mutation_header)], response_model=BookmarkResult)
def update_bookmarks(payload: BookmarkWrite, user: User = Depends(require_user), device: str = ""):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        return write_grid(db, user, payload, device)
