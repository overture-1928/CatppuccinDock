"""Account-specific settings navigation order, constrained by the current role."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from app.api.dependencies import require_mutation_header, require_user
from app.db.models import ServiceIntegration, Setting, User
from app.db.session import SessionLocal
from app.modules.base import Section
from app.modules.registry import registry

router = APIRouter(prefix='/api/navigation')
CORE_SECTIONS = [
    Section('bookmarks', 10), Section('preferences', 20), Section('library', 30),
    Section('backup', 40), Section('trash', 50), Section('security', 60),
    Section('groups', 10, True), Section('users', 50, True), Section('shared', 70, True),
    Section('settings', 80, True), Section('backgrounds', 90, True), Section('sso', 100, True),
]


class NavigationOrder(BaseModel):
    model_config = ConfigDict(extra='forbid')
    order: list[str] = Field(min_length=1, max_length=512)


def available(user):
    sections = CORE_SECTIONS + [section for module in registry.active() for section in module.sections]
    sections.sort(key=lambda item: (item.admin_only, item.position))
    return [item.id for item in sections if not item.admin_only or user.role == 'admin']


@router.get('')
def navigation(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(Setting, f'navigation:{user.id}')
        items = available(user)
        saved = list(dict.fromkeys(key for key in row.value.get('order', []) if key in items)) if row else []
        return {'order': saved + [key for key in items if key not in saved]}


@router.get('/connections')
def connection_index(user: User = Depends(require_user)):
    """Stored status for the settings directory. Never contact providers on page load."""
    table = ServiceIntegration
    providers = [module.id for module in registry.active() if module.connections]
    with SessionLocal() as db:
        rows = db.execute(select(
            table.provider, table.id, table.config['name'].as_string(),
            table.config['enabled'].as_boolean(), table.checked_at, table.error != '',
        ).where(
            table.user_id == user.id, table.provider.in_(providers),
            table.provider.in_(available(user)),
        ).order_by(table.provider, table.id))
        return [
            {'provider': provider, 'id': key, 'name': name or provider,
             'state': 'disabled' if not enabled else 'error' if error else 'ok' if checked else 'pending'}
            for provider, key, name, enabled, checked, error in rows
        ]


@router.put('', dependencies=[Depends(require_mutation_header)])
def save(payload: NavigationOrder, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        current = db.scalar(select(User).where(User.id == user.id).with_for_update())
        if len(payload.order) != len(set(payload.order)) or set(payload.order) != set(available(current)):
            raise HTTPException(409, '설정 메뉴 구성이 변경됐습니다. 새로 불러온 뒤 순서를 변경하세요.')
        key = f'navigation:{user.id}'
        row = db.get(Setting, key)
        if row: row.value = {'order': payload.order}
        else: db.add(Setting(key=key, value={'order': payload.order}))
    return {'ok': True}


@router.delete('', dependencies=[Depends(require_mutation_header)])
def reset(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        db.execute(delete(Setting).where(Setting.key == f'navigation:{user.id}'))
    return {'ok': True}
