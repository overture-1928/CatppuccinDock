"""Shared owner checks, secret storage, and per-reading leases for read-only modules."""
import hashlib
import http.client
import json
import math
import secrets
import time
from threading import BoundedSemaphore
from urllib.parse import urlsplit

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, ValidationError, field_validator
from sqlalchemy import func, select

from app.api.dependencies import require_mutation_header, require_user
from app.core.security import cipher
from app.db.models import User, WidgetInstance
from app.db.session import SessionLocal
from app.modules.base import Module, Section
from .diagnostics import failure_info
from . import usage
from .store import IntegrationStore
from .transport import Client, ServiceError

slots = BoundedSemaphore(8)


def number(value):
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError('invalid metric')
    return value


class Connection(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    name: str = Field(min_length=1, max_length=80, pattern=r'^[^\x00-\x1f]+$')
    base_url: HttpUrl = Field(max_length=2048)
    allow_private: bool = False
    enabled: bool = True
    token: str | None = Field(None, min_length=1, max_length=1024)

    @field_validator('base_url')
    @classmethod
    def address(cls, value):
        if (value.username is not None or value.password is not None or value.query is not None
                or value.fragment is not None or '@' in urlsplit(str(value)).netloc or value.port == 0):
            raise ValueError('invalid server address')
        return value

    @field_validator('name', 'token')
    @classmethod
    def not_empty(cls, value):
        if value is not None and (not value.strip() or not value.isprintable()):
            raise ValueError('invalid field')
        return value

    def authenticated(self):
        return True


def public(row):
    data = dict(id=row.id, config=row.config, has_token=bool(row.token_encrypted),
                checked_at=row.checked_at, error=row.error)
    if row.error:
        recent = next((v for v in row.result.values() if v.get('error') == row.error
                       and v.get('at') == row.checked_at), {})
        data['diagnosis'] = {
            'kind': recent.get('kind', 'service'),
            'retry_in': max(0, math.ceil(recent.get('until', 0) - time.time())),
            'last_good': (recent.get('last') or {}).get('at'),
        }
    return data


def read(store, user, key, widget_id, collect, parameters, *, options=None, last_good=False, window=None, canvas_id=None):
    def present(payload):
        if store.provider in ("booklore","grist","homebox","octoprint"):
            from app.modules.hub.workspace.projections import augment
            return augment(user.id,key,store.provider,payload)
        return payload
    # Both a validated draft and a saved widget use the same owner checks, leases and fixed paths.
    with SessionLocal.begin() as db:
        row = store.owned(db, key, user, lock=True)
        if not row.config['enabled']:
            raise HTTPException(409, '꺼져 있는 연결입니다.')
        options = options or {}
        if widget_id:
            widget = db.scalar(select(WidgetInstance).where(
                WidgetInstance.id == widget_id, WidgetInstance.user_id == user.id,
                WidgetInstance.integration_id == key, WidgetInstance.enabled.is_(True)))
            if not widget or not widget.widget_type.startswith(store.provider + '.'):
                raise HTTPException(404, '연결된 위젯을 찾지 못했어요.')
            if parameters:
                options = parameters(widget.config)
                if store.provider == "prometheus" and window is not None:
                    if window not in ("1h","6h","24h","7d"):
                        raise HTTPException(422, "조회 범위를 확인하세요.")
                    options = {**options, "window": window}
        digest = hashlib.sha256(json.dumps(options, sort_keys=True).encode()).hexdigest()
        now = time.time()
        previous = row.result.get(digest, {})
        last = previous.get('last')
        if 'data' in previous and previous.get('at'):
            last = {'at': previous['at'], 'data': previous['data']}
        if last and now - last['at'] > 86400:
            last = None
        def failure(entry):
            message = entry['error']
            kind = entry.get('kind', 'service')
            wait = max(0, math.ceil(entry['until'] - time.time()))
            if last_good and last and widget_id:
                return dict(present(last['data']), _last_good=last['at'], _warning=message, _issue=kind, _retry_in=wait)
            raise HTTPException(502, message, headers={'X-Dock-Issue': kind, 'Retry-After': str(wait)})

        cache = {k: v for k, v in row.result.items() if v.get('until', 0) > now}
        if digest in cache:
            entry = cache[digest]
            if 'data' in entry:
                return present(entry['data'])
            if 'error' in entry:
                return failure(entry)
            raise HTTPException(409, '이 지표를 조회하고 있어요. 잠시 후 다시 시도하세요.')
        from app.modules.registry import registry
        if "hub" not in registry.disabled:
            usage.limit(db,row,widget_id or canvas_id,now)
        if len(cache) >= 48:
            raise HTTPException(429, '동시 조회 한도에 도달했어요.')
        revision, config, encrypted = row.revision, row.config, row.token_encrypted
        lease = secrets.token_hex(12)
        # Bound past readings independently of in-flight leases and rate limits.
        history = sorted(((k, v) for k, v in row.result.items() if k not in cache and k != digest
                          and v.get('at', 0) > now - 86400), key=lambda pair: pair[1]['at'], reverse=True)
        maintenance = {'_maintenance': row.result['_maintenance']} if '_maintenance' in row.result else {}
        row.result = {**maintenance, **dict(history[:7]), **cache, digest: {'lease': lease, 'until': now + 30, 'last': last}}

    started=time.monotonic()
    error, data, kind = '', None, ''
    client = None
    acquired = slots.acquire(blocking=False)
    try:
        if not acquired:
            raise ServiceError('서비스 조회가 많습니다. 잠시 후 다시 시도하세요.')
        secret = cipher().decrypt(encrypted.encode()).decode() if encrypted else ''
        client = Client(config,secret)
        if store.provider in ('ollama','openwebui','openai','claude','gemini'):
            from app.modules.hub.content.assistant import restrict,prefs
            with SessionLocal() as db:
                try: restrict(client,store.provider,prefs(db,user.id))
                except HTTPException as exc: raise ServiceError(exc.detail) from None
        data = collect(client, config, options)
        if len(json.dumps(data, allow_nan=False)) > 98304:
            raise ServiceError('조회 결과가 너무 큽니다. 범위를 줄여 주세요.')
    except (ServiceError, OSError, InvalidToken, http.client.HTTPException, KeyError, IndexError,
            ValueError, TypeError, AttributeError, OverflowError, RecursionError) as cause:
        kind, error = failure_info(cause)
    finally:
        if acquired:
            slots.release()

    with SessionLocal.begin() as db:
        row = store.owned(db, key, user, lock=True)
        if row.revision != revision or row.result.get(digest, {}).get('lease') != lease:
            raise HTTPException(409, '연결이 변경됐습니다. 다시 조회하세요.')
        from app.modules.hub.worker import connection_event, event
        maintenance = connection_event(db, row, error)
        cache = {k: v for k, v in row.result.items() if k != '_maintenance'}
        if not error and store.provider == 'argocd':
            from app.modules.registry import registry
            deployments = data.pop('_deployments', {})
            before = previous.get('deployments', {})
            if 'hub' not in registry.disabled and before:
                count = sum(bool(stamp and stamp != before.get(name)) for name, stamp in deployments.items())
                if count:
                    event(db, user.id, 'activity', f"{config['name']} · 배포 완료 {count}건")
        else:
            deployments = previous.get('deployments', {})
        row.checked_at, row.error = time.time(), error
        from app.modules.registry import registry
        if 'hub' not in registry.disabled:
            from app.modules.hub.portability.lab import sample
            if not error:
                from app.modules.hub.infrastructure.observations import record
                record(db,row,data)
            sample(db,row,widget_id,time.monotonic()-started,error)
            usage.observe(db,row,client,data,bool(error),widget_id)
        if not error and isinstance(data,dict) and ("metrics" in data or "_inventory" in data):
            from app.modules.hub.content.library import observe
            if store.provider == 'prometheus' and isinstance(data.get("metrics"), list):
                values = {f'query_{i+1}': r['values'][-1] for i,r in enumerate(data['metrics']) if r.get('values')}
                observe(db,row,{"metrics":values},row.checked_at)
            else:
                observe(db,row,data,row.checked_at)
        entry = {'error': error, 'last': last, 'kind': kind} if error else {'data': data}
        entry.update(at=row.checked_at, deployments=deployments, until=row.checked_at + 8)
        row.result = {**maintenance, **cache, digest: entry}
    if error:
        return failure(entry)
    return present(data)


def service(provider, name, settings, collect, widgets, *, identity=(), parameters=None, position=75):
    store = IntegrationStore(provider)
    router = APIRouter(prefix='/api/integrations/' + provider, tags=[name])
    writes = [Depends(require_mutation_header)]

    @router.get('')
    def listing(user: User = Depends(require_user)):
        with SessionLocal() as db:
            return {'integrations': [public(row) for row in db.scalars(store.query(user.id))]}

    def save(payload, user, key=None):
        try:
            model = settings.model_validate(payload)
        except ValidationError:
            raise HTTPException(422, '이름, 서버 주소와 인증 입력값을 확인하세요.') from None
        if not model.authenticated() and model.token:
            raise HTTPException(422, '인증 없는 연결에는 비밀값을 저장할 수 없어요.')
        with SessionLocal.begin() as db:
            db.scalar(select(User.id).where(User.id == user.id).with_for_update())
            row = store.owned(db, key, user, lock=True) if key else None
            if not row and db.scalar(select(func.count()).select_from(store.query(user.id).subquery())) >= 8:
                raise HTTPException(409, '서비스별로 연결을 8개까지 등록할 수 있어요.')
            return public(store.save(db, user, row, model, identity=('base_url', *identity),
                                     anonymous=not model.authenticated()))

    @router.post('', dependencies=writes)
    def create(payload: dict, user: User = Depends(require_user)):
        return save(payload, user)

    @router.put('/{key}', dependencies=writes)
    def update(key: str, payload: dict, user: User = Depends(require_user)):
        return save(payload, user, key)

    @router.delete('/{key}', dependencies=writes)
    def remove(key: str, user: User = Depends(require_user)):
        with SessionLocal.begin() as db:
            db.scalar(select(User.id).where(User.id == user.id).with_for_update())
            store.remove(db, user, store.owned(db, key, user, lock=True))
        return {'ok': True}

    @router.post('/{key}/refresh', dependencies=writes)
    def refresh(key: str, widget_id: str | None = None, user: User = Depends(require_user), last_good: bool = False, window: str | None = None, canvas_id: str | None = None):
        return read(store, user, key, widget_id, collect, parameters, last_good=last_good, window=window, canvas_id=canvas_id)

    return Module(provider, name, routers=(router,), widgets=widgets, settings=settings,
                  connections=store.choices, sections=(Section(provider, position),))
