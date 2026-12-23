import hashlib
import json
import time
from collections import defaultdict
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from app.api.dependencies import require_mutation_header, require_user
from app.api.portal import bookmark_dict, owned
from app.db.models import Bookmark, BookmarkVisit, Category, SavedBookmark, SharedPlacement, Tab, User
from app.db.session import SessionLocal
from app.schemas.bookmark_tools import BulkData, FavoriteData, FavoriteSelection, PreviewData, VisitSelection
from app.services.bookmark_metadata import preview
from app.services.bookmark_protection import protection_reasons
from app.services.icons import validate_icon
from app.services.library import allowed_link_ids, resolve_shared, shared_links_for_bookmarks
from app.services.proxy import url_key
from app.services.trash import columns, erase, remember

router = APIRouter(prefix='/api/bookmark-tools')


@router.post('/preview',dependencies=[Depends(require_mutation_header)])
def metadata(payload: PreviewData,user: User=Depends(require_user)):
    # A short per-account budget also caps public-site traffic from automatic typing previews.
    from app.db.models import Setting
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id==user.id).with_for_update())
        key = f'preview-budget:{user.id}'; row = db.get(Setting,key); now = time.time()
        value = row.value if row and row.value.get('until',0)>now else {'until':now+60,'count':0}
        if value['count']>=20: raise HTTPException(429,'잠시 후 다시 제목을 불러와 주세요. 이름을 직접 입력해 저장할 수도 있어요.')
        value = value | {'count':value['count']+1}
        if row: row.value=value
        else: db.add(Setting(key=key,value=value))
    return preview(str(payload.url))


@router.put('/{bookmark_id}/favorite',dependencies=[Depends(require_mutation_header)])
def favorite(bookmark_id:str,payload:FavoriteData,user:User=Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id==user.id).with_for_update())
        row=owned(db,Bookmark,bookmark_id,user.id); resolve_shared(db,row,user)
        row.favorite=payload.favorite
    return {'favorite':payload.favorite}


@router.post('/{bookmark_id}/visit',dependencies=[Depends(require_mutation_header)])
def visit(bookmark_id:str,user:User=Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id==user.id).with_for_update())
        bookmark=owned(db,Bookmark,bookmark_id,user.id); resolve_shared(db,bookmark,user)
        row=db.get(BookmarkVisit,bookmark_id); now=time.time()
        if row: row.visited_at=now; row.count=min(row.count+1,1000000)
        else: db.add(BookmarkVisit(bookmark_id=bookmark_id,user_id=user.id,visited_at=now))
        from app.modules.hub.workspace.desk import record_open
        record_open(db, user.id, bookmark_id, now)
    return {'ok':True}


@router.delete('/recent',dependencies=[Depends(require_mutation_header)])
def clear_recent(user: User = Depends(require_user), before: float | None = None):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id==user.id).with_for_update())
        if before is not None:
            newest = db.scalar(select(func.max(BookmarkVisit.visited_at)).where(BookmarkVisit.user_id == user.id))
            if newest is not None and newest > before:
                raise HTTPException(409, '새 방문 기록이 있습니다. 최신 목록을 확인하고 다시 선택하세요.')
        db.execute(delete(BookmarkVisit).where(BookmarkVisit.user_id==user.id))
        from app.modules.hub.workspace.desk import clear_opens
        clear_opens(db, user.id)
    return {'ok':True}


def authorized(db,user,ids=None):
    statement=select(Bookmark).where(Bookmark.user_id==user.id).order_by(Bookmark.position,Bookmark.id)
    if ids is not None: statement=statement.where(Bookmark.id.in_(ids))
    rows=list(db.scalars(statement)); shared=shared_links_for_bookmarks(db,[row.id for row in rows]); allowed=allowed_link_ids(db,user) if shared else set()
    return [row for row in rows if row.id not in shared or shared[row.id].id in allowed],shared


@router.put('/favorites', dependencies=[Depends(require_mutation_header)])
def set_favorites(payload: FavoriteSelection, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        rows, _ = authorized(db, user, payload.ids)
        # The caller sends just the links that should flip. An undo uses the
        # same precondition, so it cannot overwrite a more recent change.
        if len(rows) != len(payload.ids) or any(row.favorite == payload.favorite for row in rows):
            raise HTTPException(409, '즐겨찾기 또는 북마크가 변경됐습니다. 새로 불러온 뒤 다시 선택하세요.')
        for row in rows:
            row.favorite = payload.favorite
    return {'changed': len(rows), 'favorite': payload.favorite}


def visit_history(db, user):
    # Apply the same sharing rules as /portal. Keep URLs and titles out of the response.
    bookmarks, _ = authorized(db, user)
    visible = {row.id for row in bookmarks}
    visits = db.scalars(select(BookmarkVisit).where(BookmarkVisit.user_id == user.id)
                        .order_by(BookmarkVisit.visited_at.desc(), BookmarkVisit.bookmark_id))
    return [{'id': row.bookmark_id, 'at': row.visited_at, 'count': row.count}
            for row in visits if row.bookmark_id in visible]


@router.get('/recent')
def recent(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return {'as_of': time.time(), 'items': visit_history(db, user)}


@router.post('/recent/remove', dependencies=[Depends(require_mutation_header)])
def forget_visits(payload: VisitSelection, user: User = Depends(require_user)):
    from app.modules.hub.workspace.desk import clear_opens
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        rows = visit_history(db, user)
        # Never erase a concurrent visit, even when the selection spans several pages.
        current = {row['id']: row['at'] for row in rows if row['id'] in payload.visits}
        if current != payload.visits:
            raise HTTPException(409, '선택한 기록이 변경됐습니다. 최신 목록을 확인하고 다시 선택하세요.')
        db.execute(delete(BookmarkVisit).where(BookmarkVisit.user_id == user.id,
                                              BookmarkVisit.bookmark_id.in_(current.keys())))
        clear_opens(db, user.id, current)
        return {'items': [row for row in rows if row['id'] not in current]}


def duplicate_report(db, user):
    rows, shared = authorized(db, user)
    grouped = defaultdict(list)
    for row in rows:
        grouped[url_key(shared[row.id].url if row.id in shared else row.url)].append(row)
    if not any(len(items) > 1 for items in grouped.values()):
        return []

    locations = {key: f'{tab} / {category}' for key, tab, category in db.execute(
        select(Category.id, Tab.name, Category.name).join(Tab, Category.tab_id == Tab.id)
        .where(Category.user_id == user.id, Tab.user_id == user.id)
    )}
    visits = {v.bookmark_id: v for v in db.scalars(
        select(BookmarkVisit).where(BookmarkVisit.user_id == user.id)
    )}
    reasons = protection_reasons(db, user, rows, shared)
    report = []
    for url, items in grouped.items():
        if len(items) < 2:
            continue
        entries = []
        for row in sorted(items, key=lambda r: (not r.favorite, r.position, r.id)):
            visit = visits.get(row.id)
            entries.append({
                **bookmark_dict(row, shared.get(row.id)),
                'location': locations.get(row.category_id, ''),
                'visits': visit.count if visit else 0,
                'last_visit': visit.visited_at if visit else None,
                'protected_by': reasons[row.id],
            })
        # Compare only this group on submit. Edits to unrelated links do not invalidate the review.
        revision = hashlib.sha256(json.dumps(entries, sort_keys=True).encode()).hexdigest()
        report.append({'url': url, 'bookmarks': entries, 'revision': revision})
    return report


@router.get('/duplicates')
def duplicates(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return duplicate_report(db, user)


def check_duplicate_selection(db, user, expected, ids):
    matched = set()
    for group in duplicate_report(db, user):
        entries = group['bookmarks']
        if not any(entry['id'] in expected for entry in entries):
            continue
        selected = [entry for entry in entries if entry['id'] in ids]
        if any(entry['id'] not in expected for entry in selected):
            raise HTTPException(422, '같은 주소에서 선택한 북마크를 모두 비교해 주세요.')
        if len(selected) == len(entries) or any(
            entry['protected_by'] or expected[entry['id']] != group['revision'] for entry in selected
        ):
            raise HTTPException(409, '남길 항목이나 중복 주소가 변경됐습니다. 다시 비교해 주세요.')
        matched.update(entry['id'] for entry in selected)
    if matched != set(expected):
        raise HTTPException(409, '중복 그룹이 변경됐습니다. 다시 비교해 주세요.')


@router.post('/bulk',dependencies=[Depends(require_mutation_header)])
def bulk(payload:BulkData,user:User=Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id==user.id).with_for_update())
        if payload.expected_duplicates is not None:
            check_duplicate_selection(db, user, payload.expected_duplicates, set(payload.ids))
        if payload.action=='icon': validate_icon(payload.icon, db=db, user=user)
        rows,shared=authorized(db,user,payload.ids)
        if {row.id for row in rows}!=set(payload.ids): raise HTTPException(409,'목록이나 공개 링크 권한이 변경됐어요. 다시 불러온 뒤 선택해 주세요.')
        if payload.expected_categories is not None and (
            payload.action != "move" or {r.id:r.category_id for r in rows} != payload.expected_categories
        ):
            raise HTTPException(409, "분류 후 위치가 바뀌었습니다. 목록을 다시 확인하세요.")
        if payload.action == 'icon':
            from app.services.aliases import alias_rows, individual
            local = individual(db, user.id)
            rows.extend(r for r in alias_rows(db, user.id, [i for i in payload.ids if i not in local]) if r.id not in payload.ids and r.id not in local)
        from app.modules.hub.portability.bundles import capture,record
        original=capture(db,user.id,True)
        before=[columns(row) for row in rows]
        if payload.action=='delete':
            placements=list(db.scalars(select(SharedPlacement).where(SharedPlacement.bookmark_id.in_(payload.ids))))
            saved=db.scalars(select(SavedBookmark).where(SavedBookmark.user_id==user.id,
                SavedBookmark.bookmark_id.in_(payload.ids)))
            data={'tabs':[],'categories':[],'bookmarks':before,'placements':[columns(row) for row in placements],
                  'saved':[columns(row) for row in saved]}
            undo_id=remember(db,user.id,'bookmarks',f'북마크 {len(rows)}개 삭제',data); erase(db,data)
        else:
            if payload.action=='move':
                owned(db,Category,payload.category_id,user.id)
                position=db.scalar(select(func.max(Bookmark.position)).where(Bookmark.user_id==user.id,Bookmark.category_id==payload.category_id))
                position=(position if position is not None else -1)+1
                for row in rows:
                    if row.category_id!=payload.category_id: row.category_id=payload.category_id; row.position=min(position,10000); position+=1
            else:
                for row in rows: row.icon=payload.icon; row.icon_color=payload.icon_color
            db.flush()
            undo_id=remember(db,user.id,'bookmark-edit',f'북마크 {len(rows)}개 편집',{'before':before,'after':[columns(row) for row in rows]})
        record(db,user.id,original,"북마크 일괄 변경",True)
    return {'changed':len(rows),'undo_id':undo_id}
