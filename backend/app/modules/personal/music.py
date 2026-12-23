"""Account-scoped YouTube search. Playback stays inside the official embed."""
import html
import re
import time

import httpx
from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import require_mutation_header, require_user
from app.core.payload import read_payload
from app.core.security import cipher
from app.db.models import Setting, User
from app.db.session import SessionLocal
from .today import lock_account
from .recordings import Lookup, lookup as lookup_recordings

router = APIRouter(prefix='/api/music')
write = [Depends(require_mutation_header)]


@router.post('/metadata', dependencies=write)
def metadata(value: Lookup, user: User = Depends(require_user)):
    return lookup_recordings(value)


@router.get('/youtube')
def status(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return {'connected': db.get(Setting, f'youtube:{user.id}') is not None}


def configure(user, key):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        name = f'youtube:{user.id}'
        row = db.get(Setting, name)
        if key is None:
            if row:
                db.delete(row)
        else:
            token = cipher().encrypt(key.encode()).decode()
            if row:
                row.value = {**row.value, 'token': token}
            else:
                db.add(Setting(key=name, value={'token': token}))
    return {'connected': key is not None}


@router.put('/youtube', dependencies=write)
async def connect(request: Request, user: User = Depends(require_user)):
    payload = await read_payload(request, 1024)
    key = payload.get('key') if isinstance(payload, dict) else None
    if not isinstance(key, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{20,120}', key):
        raise HTTPException(422, 'YouTube Data API 키 형식을 확인하세요.')
    return await run_in_threadpool(configure, user, key)


@router.delete('/youtube', dependencies=write)
def disconnect(user: User = Depends(require_user)):
    return configure(user, None)


def api_key(user):
    with SessionLocal.begin() as db:
        lock_account(db, user)
        row = db.get(Setting, f'youtube:{user.id}')
        if not row:
            raise HTTPException(409, 'YouTube 검색 키를 등록하세요.')
        try:
            key = cipher().decrypt(row.value['token'].encode()).decode()
        except InvalidToken:
            raise HTTPException(409, 'YouTube 검색 키를 다시 등록하세요.') from None
        now = time.time()
        recent = [t for t in row.value.get('times', []) if now - t < 60]
        if len(recent) >= 15:
            raise HTTPException(429, '검색 요청이 많습니다. 잠시 후 다시 시도하세요.')
        row.value = {**row.value, 'times': recent + [now]}
    return key


def search(user, query):
    key=api_key(user)

    try:
        result = httpx.get('https://www.googleapis.com/youtube/v3/search',
                           headers={'X-Goog-Api-Key': key},
                           params={'part': 'snippet', 'type': 'video', 'videoCategoryId': '10',
                                   'videoEmbeddable': 'true', 'videoSyndicated': 'true',
                                   'maxResults': 20, 'q': query, 'relevanceLanguage': 'ko',
                                   'fields': 'items(id/videoId,snippet(title,channelTitle))'},
                           timeout=8, follow_redirects=False)
        if result.status_code in (400, 401, 403, 429):
            raise HTTPException(422, 'YouTube Data API v3 활성화 여부와 키 제한, 남은 할당량을 확인하세요.')
        result.raise_for_status()
        tracks = []
        for row in result.json()['items']:
            video = row['id']['videoId']
            snippet = row['snippet']
            if re.fullmatch(r'[a-zA-Z0-9_-]{11}', video):
                tracks.append({'id': video, 'title': html.unescape(snippet['title'])[:180],
                               'artist': html.unescape(snippet['channelTitle'])[:100]})
        return tracks
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, 'YouTube 검색에 연결할 수 없습니다. 잠시 후 다시 시도하세요.') from None


@router.post('/search', dependencies=write)
async def lookup(request: Request, user: User = Depends(require_user)):
    payload = await read_payload(request, 2048)
    query = payload.get('query') if isinstance(payload, dict) else None
    if not isinstance(query, str) or not 1 <= len(query.strip()) <= 120 or not query.isprintable():
        raise HTTPException(422, '검색어를 1~120자로 입력하세요.')
    return await run_in_threadpool(search, user, query.strip())

def durations(user, ids):
    try:
        response = httpx.get("https://www.googleapis.com/youtube/v3/videos",
            headers={"X-Goog-Api-Key": api_key(user)}, timeout=6, follow_redirects=False,
            params={"id": ",".join(ids), "part": "contentDetails", "fields": "items(id,contentDetails/duration)"})
        response.raise_for_status()
        result = {}
        for row in response.json()["items"]:
            match = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", row["contentDetails"]["duration"])
            if match and row["id"] in ids:
                result[row["id"]] = sum(int(n or 0) * k for n, k in zip(match.groups(), (3600, 60, 1)))
        return result
    except (httpx.HTTPError, ValueError, TypeError, KeyError):
        raise HTTPException(502, "재생 시간을 확인하지 못했습니다.") from None


@router.post("/durations", dependencies=write)
async def video_durations(request: Request, user: User = Depends(require_user)):
    data = await read_payload(request, 2048)
    ids = data.get("ids") if isinstance(data, dict) else None
    if not isinstance(ids, list) or not 1 <= len(ids) <= 50 or not all(
        isinstance(i, str) and re.fullmatch(r"[a-zA-Z0-9_-]{11}", i) for i in ids
    ):
        raise HTTPException(422, "영상 목록을 확인하세요.")
    return await run_in_threadpool(durations, user, list(dict.fromkeys(ids)))


@router.post("/playlist", dependencies=write)
async def playlist(request:Request,user:User=Depends(require_user)):
    payload=await read_payload(request,1024)
    value=payload.get("id") if isinstance(payload,dict) else None
    if not isinstance(value,str) or not re.fullmatch("[a-zA-Z0-9_-]{10,100}",value):
        raise HTTPException(422,"재생목록 ID를 확인하세요.")
    return await run_in_threadpool(playlist_tracks,user,value)

def playlist_tracks(user,value):
    token=api_key(user)
    tracks={}
    params={"part":"snippet,status","playlistId":value,"maxResults":50,"fields":"nextPageToken,items(status/privacyStatus,snippet(resourceId/videoId,title,videoOwnerChannelTitle))"}
    try:
        with httpx.Client(timeout=5,follow_redirects=False,trust_env=False) as client:
            for _ in range(4):
                res=client.get("https://www.googleapis.com/youtube/v3/playlistItems",headers={"X-Goog-Api-Key":token},params=params)
                res.raise_for_status()
                result=res.json()
                for row in result["items"]:
                    if row.get("status",{}).get("privacyStatus")=="private":continue
                    item=row["snippet"]
                    key=item["resourceId"].get("videoId","")
                    if re.fullmatch(r"[A-Za-z0-9_-]{11}",key) and item.get("title") and item["title"] not in ("Deleted video","Private video"):
                        tracks[key]=dict(id=key,title=html.unescape(item["title"])[:180],artist=html.unescape(item.get("videoOwnerChannelTitle",""))[:100])
                if not result.get("nextPageToken"):break
                params["pageToken"]=result["nextPageToken"]
        return dict(tracks=list(tracks.values())[:200],more=bool(result.get("nextPageToken")))
    except (httpx.HTTPError,ValueError,KeyError,TypeError,AttributeError):
        raise HTTPException(502,"YouTube 공개 재생목록 주소와 API 할당량을 확인하세요.") from None
