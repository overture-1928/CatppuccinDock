"""Authentication, role and mutation-header dependencies for API routes."""
from fastapi import Depends, HTTPException, Request

from app.db.models import User
from app.services.auth import current_user


def require_mutation_header(request: Request):
    if request.headers.get('x-catppuccindock') != '1':
        raise HTTPException(403, '허용되지 않은 요청입니다.')


def account_context(user: User) -> str:
    # This is an optimistic concurrency check, never a credential or authority.
    return f'{user.id}.{user.role}'


def check_account_context(request: Request, user: User):
    expected = request.headers.get('x-dock-context')
    if expected is not None and expected != account_context(user):
        raise HTTPException(409, '계정 또는 권한이 변경되었습니다.', headers={'X-Dock-Issue': 'account-changed'})


def require_user(request: Request):
    user = current_user(request)
    if user is None:
        raise HTTPException(401, '로그인이 필요합니다.')
    request.state.audit_actor = user.id
    check_account_context(request, user)
    request.state.dock_uid = user.id
    return user


def require_admin(user: User = Depends(require_user)):
    if user.role != 'admin':
        raise HTTPException(403, '관리자 권한이 필요합니다.')
    return user
