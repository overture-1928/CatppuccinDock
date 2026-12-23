import time
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from app.api.dependencies import require_mutation_header, require_user
from app.db.models import TrashItem, User
from app.db.session import SessionLocal
from app.services.trash import restore
from app.services.trash_links import LinkRecovery, apply_selection, describe, destinations, history

router = APIRouter(prefix='/api/trash', dependencies=[Depends(require_user)])

@router.get('')
def items(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return [{key: getattr(row, key) for key in ('id','kind','label','created_at','expires_at')} for row in db.scalars(
            select(TrashItem).where(TrashItem.user_id==user.id, TrashItem.expires_at > time.time()).order_by(TrashItem.created_at.desc(), TrashItem.id.desc()))]

@router.get('/links')
def link_history(user: User = Depends(require_user)):
    with SessionLocal() as db:
        targets = destinations(db, user)
        return {'targets': [{'id': key, 'name': name} for key, name in targets.items()],
                'rows': list(describe(db, user, history(db, user), targets))}


@router.post('/links/restore', dependencies=[Depends(require_mutation_header)])
def recover_links(payload: LinkRecovery, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        return apply_selection(db, user, payload)


def owned(db, item_id, user_id):
    row = db.scalar(select(TrashItem).where(TrashItem.id==item_id, TrashItem.user_id==user_id, TrashItem.expires_at > time.time()).with_for_update())
    if not row: raise HTTPException(404, '휴지통 항목을 찾을 수 없습니다.')
    return row

@router.post('/{item_id}/restore', dependencies=[Depends(require_mutation_header)])
def restore_item(item_id: str, user: User = Depends(require_user), reversible: bool = False):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id==user.id).with_for_update())
        row = owned(db,item_id,user.id)
        restore(db,row,user)
        if reversible and row.kind in ("order","bookmark-edit"):
            from app.services.trash import remember
            data = dict(row.snapshot)
            if change := data.get("annotation"):
                data["annotation"] = {"before": change["after"], "after": change["before"]}
            db.flush()
            return {"ok":True,"inverse":remember(db,user.id,row.kind,row.label,
                {**data,"before":data["after"],"after":data["before"]})}
    return {'ok': True}

@router.delete('/{item_id}', dependencies=[Depends(require_mutation_header)])
def purge(item_id: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id==user.id).with_for_update())
        db.delete(owned(db, item_id, user.id))
    return {'ok': True}
