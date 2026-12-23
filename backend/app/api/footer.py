from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from app.api.dependencies import require_user, require_mutation_header
from app.db.models import FooterMetric, Setting, User
from app.db.session import SessionLocal
from app.schemas.footer import FooterLayout
from app.modules.registry import registry
from app.services.footer import FIXED_CONTROLS, OPTIONAL_ITEMS, allowed_items, layout

router = APIRouter(prefix='/api')

@router.get('/footer')
def footer(user: User = Depends(require_user)):
    with SessionLocal() as db:
        widgets = []
        result = layout(db, user, registry.disabled)
        if 'monitoring' in registry.disabled:
            return result | {'metrics': []}
        for row in db.scalars(select(FooterMetric).order_by(FooterMetric.id)):
            if not row.config['enabled'] or (row.config['audience'] != 'all' and user.role != 'admin'): continue
            # Never send base URLs, queries, datasource IDs or credentials to members.
            widgets.append({key: row.config[key] for key in ('name','display','unit','metric','provider','interval')} | {'id': row.id, 'checked_at': row.checked_at, 'result': row.result})
        return result | {'metrics': widgets}

@router.put('/footer/order', dependencies=[Depends(require_mutation_header)])
def own_order(payload: FooterLayout, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        allowed = set(allowed_items(db, user))
        order = set(payload.order)
        if order.difference(OPTIONAL_ITEMS) != allowed or not set(payload.hidden).issubset(order):
            raise HTTPException(409, '하단바 구성이 변경됐습니다. 새로 불러온 뒤 순서를 변경하세요.')
        if FIXED_CONTROLS.intersection(payload.hidden):
            raise HTTPException(422, '설정, 로그아웃과 편집 버튼은 개인 하단바에서 삭제할 수 없습니다.')
        key = f'footer:{user.id}'
        row = db.get(Setting, key)
        # Older clients only send the order. Never turn an order-only write into a restore.
        hidden = payload.hidden
        if row and 'hidden' not in payload.model_fields_set:
            hidden = [item for item in row.value.get('hidden', []) if item in order]
        value = {'order': payload.order, 'hidden': hidden}
        if row:
            row.value = value
        else:
            db.add(Setting(key=key, value=value))
    return {'ok': True}

@router.delete('/footer/order', dependencies=[Depends(require_mutation_header)])
def reset_order(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        db.execute(delete(Setting).where(Setting.key == f'footer:{user.id}'))
    return {'ok': True}
