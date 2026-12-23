"""Authenticated, revision-checked app data and read-only feed subscriptions."""
import json
import time
from hashlib import sha256
from http.client import HTTPException as TransportError
from urllib.parse import urljoin, urlsplit
from xml.etree.ElementTree import ParseError

from defusedxml.ElementTree import fromstring
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import ValidationError
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import require_mutation_header, require_user
from app.core.payload import read_payload
from app.db.models import AppDocument, Setting, User, new_id
from app.db.session import SessionLocal
from app.services.bookmark_metadata import public_document, slots
from .records import FORMATS
from .today import lock_account

router = APIRouter(prefix='/api/workspace')
MAX_BYTES = 1024 * 1024
write = [Depends(require_mutation_header)]


def known(app):
    if app not in FORMATS:
        raise HTTPException(404, '앱을 찾지 못했습니다.')


def document(row):
    if not row:
        return {'revision': '', 'records': []}
    return {'revision': row.revision, 'records': row.records}


@router.get('')
def summary(user: User = Depends(require_user)):
    with SessionLocal() as db:
        rows = db.execute(select(AppDocument.app, AppDocument.count, AppDocument.updated_at)
                          .where(AppDocument.user_id == user.id))
        return {key: {'count': count, 'updated': updated} for key, count, updated in rows}


@router.get('/{app}')
def read(app: str, user: User = Depends(require_user)):
    known(app)
    with SessionLocal() as db:
        return document(db.get(AppDocument, (user.id, app)))


def validate(app, records):
    if not isinstance(records, list) or len(records) > 1000:
        raise HTTPException(422, '앱 하나에 항목 1,000개까지 저장할 수 있어요.')
    try:
        items = FORMATS[app].validate_python(records)
        if len({item.id for item in items}) != len(items):
            raise ValueError()
        if app == 'time' and sum(bool(item.start) for item in items) > 1:
            raise ValueError()
        if app in ('journal', 'wiki'):
            keys = [item.day if app == 'journal' else item.title for item in items]
            if app == "wiki":
                keys.extend(alias for item in items for alias in item.aliases)
            if len(set(keys)) != len(keys):
                raise HTTPException(422, '같은 날짜의 일기 또는 같은 제목의 문서가 있습니다.')
        data = [item.model_dump() for item in items]
        raw = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
        if b'\\u0000' in raw:
            raise ValueError()
        if len(raw) > MAX_BYTES - 256:
            raise HTTPException(413, '앱별 저장 한도 1 MiB를 초과했습니다.')
        return data
    except (ValueError, ValidationError) as exc:
        raise HTTPException(422, '항목 형식과 날짜, 숫자 범위, 글자 수를 확인하세요.') from exc


def save(user, app, payload):
    if not isinstance(payload, dict) or set(payload) != {'revision', 'records'}:
        raise HTTPException(422, '앱 문서 형식을 확인하세요.')
    records = validate(app, payload['records'])
    with SessionLocal.begin() as db:
        lock_account(db, user)
        row = db.get(AppDocument, (user.id, app))
        if (row.revision if row else '') != payload['revision']:
            raise HTTPException(409, '다른 창에서 변경했습니다. 현재 입력을 보관하고 최신 내용을 불러오세요.')
        if app == "kanban":
            from app.modules.hub.teams.planning import check_limits
            check_limits(db, user, row.records if row else [], records)
        if not row:
            row = AppDocument(user_id=user.id, app=app)
            db.add(row)
        elif row.records != records:
            from app.modules.hub.workspace.studio import version
            version(db,user.id,"app",app,row.records)
        row.records = records
        row.revision = new_id()
        row.count = len(records)
        row.updated_at = time.time()
        return document(row)


@router.put('/{app}', dependencies=write)
async def replace(app: str, request: Request, user: User = Depends(require_user)):
    known(app)
    payload = await read_payload(request, MAX_BYTES)
    return await run_in_threadpool(save, user, app, payload)


def articles(body, base):
    root = fromstring(body, forbid_dtd=True)
    if root.tag.rsplit('}', 1)[-1] not in ('feed', 'rss', 'RDF'):
        raise ValueError()
    results = {}
    for entry in root.iter():
        if entry.tag.rsplit('}', 1)[-1] not in ('entry', 'item'):
            continue
        fields = {}
        for child in entry:
            key = child.tag.rsplit('}', 1)[-1]
            if key == 'link' and child.get('rel', 'alternate') == 'alternate':
                fields['link'] = child.get('href') or child.text or ''
            elif key in ('title', 'pubDate', 'published', 'updated', 'date'):
                fields[key] = ''.join(child.itertext()).strip()[:250]
        link = fields.get('link', '').strip()
        if not link:
            continue
        url = urljoin(base, link)
        parts = urlsplit(url)
        if parts.scheme not in ('https', 'http') or not parts.hostname or parts.username is not None or len(url) > 2048:
            continue
        key = sha256(url.encode()).hexdigest()[:24]
        stamp = next((fields[k] for k in ('published', 'pubDate', 'updated', 'date') if fields.get(k)), '')
        results[key] = {'id': key, 'title': fields.get('title') or url, 'url': url, 'date': stamp}
        if len(results) == 60:
            break
    return list(results.values())


@router.post('/feeds/{key}/refresh', dependencies=write)
def refresh(key: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        row = db.get(AppDocument, (user.id, 'feeds'))
        feed = next((item for item in row.records if item['id'] == key), None) if row else None
        if not feed:
            raise HTTPException(404, '구독을 찾지 못했습니다.')
        now = time.time()
        budget = db.get(Setting, f'feed-budget:{user.id}')
        if not budget:
            budget = Setting(key=f'feed-budget:{user.id}', value={})
            db.add(budget)
        recent = [t for t in budget.value.get('times', []) if now - t < 60]
        if len(recent) >= 15:
            raise HTTPException(429, '잠시 후 다시 시도하세요.')
        budget.value = {'times': recent + [now]}
    if not slots.acquire(blocking=False):
        raise HTTPException(429, '조회 중입니다. 잠시 후 다시 시도하세요.')
    try:
        result = articles(*public_document(feed['url'], feed=True))
        from app.modules.registry import registry
        if 'hub' not in registry.disabled:
            from app.modules.hub.automation.flows import locked
            with SessionLocal.begin() as db:
                recent = locked(db, user.id, "rss")
                current = db.get(AppDocument,(user.id,'feeds'))
                ids = {v["id"] for v in current.records} if current else set()
                if key in ids:
                    from app.modules.hub.workspace.plus import ingest
                    ingest(db,user.id,"RSS",[v["title"] for v in result])
                    old = sorted(recent.data.items(),key=lambda x:-x[1]["at"])
                    recent.data = {key:dict(at=now,url=feed['url'],items=result[:60]),
                        **dict([(k,v) for k,v in old if k!=key and k in ids][:24])}
        return result
    except (ParseError, OSError, ValueError, LookupError, TransportError) as error:
        raise HTTPException(422, '공개 RSS 또는 Atom 주소와 피드 크기(1 MiB 이하)를 확인하세요.') from error
    finally:
        slots.release()
