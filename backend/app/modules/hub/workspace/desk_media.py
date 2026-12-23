"""Read only the signed-in user's registered connections."""

import re
import ssl
import time
from contextlib import ExitStack
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask
from pydantic import Field

from app.api.dependencies import require_mutation_header, require_user
from app.core.security import cipher
from app.db.models import ServiceIntegration, User
from app.db.session import SessionLocal
from app.integrations.transport import Client
from ..schemas import Key, Strict

router = APIRouter(prefix="/api/hub/desk")
write = [Depends(require_mutation_header)]


def connection(uid, key, music=False):
    from app.modules.registry import registry

    with SessionLocal() as db:
        row = db.get(ServiceIntegration, key)
        if (
            not row
            or row.user_id != uid
            or not row.config.get("enabled")
            or row.provider in registry.disabled
        ):
            raise HTTPException(404, "연결을 확인하세요.")
        if music and row.provider != "jellyfin":
            raise HTTPException(404, "Jellyfin 연결을 확인하세요.")
        if not row.config.get("base_url"):
            raise HTTPException(422, "이 연결에는 서버 주소가 없습니다.")
        secret = (
            cipher().decrypt(row.token_encrypted.encode()).decode() if music else ""
        )
        return Client(
            {**row.config, "allow_private": row.config.get("allow_private", False)},
            secret,
        )


@router.post("/certificate/{server}", dependencies=write)
def certificate(server: Key, user: User = Depends(require_user)):
    try:
        client = connection(user.id, server)
        cert = client.certificate()
        expiry = ssl.cert_time_to_seconds(cert["notAfter"])
        issuer = dict(pair for group in cert.get("issuer", ()) for pair in group).get(
            "commonName", ""
        )
        return dict(
            host=client.url.hostname,
            issuer=issuer,
            expires=expiry,
            days=int((expiry - time.time()) // 86400),
        )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            502, "등록된 HTTPS 주소와 인증서 신뢰 상태를 확인하세요."
        ) from None


class Search(Strict):
    query: str = Field(min_length=1, max_length=100)


def authorization(client):
    return (
        'MediaBrowser Client="CatppuccinDock", Device="Server", DeviceId="dock", Version="1", Token="'
        + client.secret
        + '"'
    )


@router.post("/audio/{server}", dependencies=write)
def search(server: Key, p: Search, user: User = Depends(require_user)):
    try:
        client = connection(user.id, server, True)
        data = client.get(
            "/Items",
            auth=authorization(client),
            query={
                "SearchTerm": p.query,
                "Recursive": "true",
                "IncludeItemTypes": "Audio",
                "Limit": 40,
            },
        )
        return [
            dict(
                id="jf:" + server + ":" + v["Id"],
                title=str(v.get("Name") or "오디오")[:240],
                artist=", ".join(v.get("Artists") or ["Jellyfin"])[:160],
                genre="Jellyfin",
            )
            for v in data["Items"][:40]
            if v.get("Type") == "Audio"
            and re.fullmatch("[a-fA-F0-9-]{1,40}", v.get("Id", ""))
        ]
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            502, "Jellyfin 음악 보관함과 읽기 권한을 확인하세요."
        ) from None


class VideoQuery(Strict):
    query: str = Field("", max_length=100)


@router.post("/video/{server}", dependencies=write)
def movies(server: Key, p: VideoQuery, user: User = Depends(require_user)):
    try:
        c = connection(user.id, server, True)
        query = {"Limit": 30}
        if p.query:
            query.update(
                SearchTerm=p.query,
                Recursive="true",
                IncludeItemTypes="Movie,Episode,Video",
            )
        data = c.get(
            "/Items" if p.query else "/UserItems/Resume",
            auth=authorization(c),
            query=query,
        )
        return [
            dict(
                id="jf:" + server + ":" + item["Id"],
                kind="audio" if item.get("Type") == "Audio" else "video",
                title=str(item.get("Name") or "Jellyfin")[:240],
                position=int(
                    (item.get("UserData") or {}).get("PlaybackPositionTicks") or 0
                )
                // 10000000,
                length=int(item.get("RunTimeTicks") or 0) // 10000000,
            )
            for item in data["Items"][:30]
            if item.get("Type") in ("Movie", "Episode", "Video", "Audio", "MusicVideo")
            and re.fullmatch(r"[a-fA-F0-9-]{1,40}", item.get("Id", ""))
        ]
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            502, "Jellyfin 사용자 토큰과 재생 권한을 확인하세요."
        ) from None


@router.get("/video/{server}/{item}")
def video(server: Key, item: Key, request: Request, user: User = Depends(require_user)):
    return media_stream(server, item, request, user, True)


@router.get("/audio/{server}/{item}")
def stream(
    server: Key, item: Key, request: Request, user: User = Depends(require_user)
):
    return media_stream(server, item, request, user, False)


@router.get("/library/{kind}/{server}/{item}")
def library(
    kind: str,
    server: Key,
    item: Key,
    request: Request,
    user: User = Depends(require_user),
):
    if kind not in ("koel", "tubearchivist"):
        raise HTTPException(404)
    return media_stream(server, item, request, user, kind == "tubearchivist", kind)


def media_stream(server, item, request, user, video, kind="jellyfin"):
    if kind == "jellyfin" and not re.fullmatch("[a-fA-F0-9-]{1,40}", item):
        raise HTTPException(404)
    part = request.headers.get("range")
    if part and not re.fullmatch(
        r"bytes=(?:[0-9]{1,15}-[0-9]{0,15}|-[0-9]{1,15})", part
    ):
        raise HTTPException(416)
    stack = ExitStack()
    try:
        if kind == "jellyfin":
            client = connection(user.id, server, True)
            path = ("/Videos/" if video else "/Audio/") + item + "/stream"
            query = {"static": "true"}
            auth = authorization(client)
        else:
            from ..personal.catalogue import connection as selected
            from app.modules.sources.media_links import playback

            with SessionLocal() as db:
                provider, _, client = selected(db, user.id, server)
            if provider != kind:
                raise HTTPException(404)
            path, query, auth = playback(client, kind, item)
        response = stack.enter_context(
            client.response(
                path,
                query=query,
                auth=auth,
                accept="video/*" if video else "audio/*",
                headers={"Range": part} if part else {},
            )
        )
        mime = (response.getheader("Content-Type") or "").split(";")[0].lower()
        if response.status not in (200, 206) or not re.fullmatch(
            (r"video/" if video else r"audio/") + r"[a-z0-9.+_-]+", mime
        ):
            raise HTTPException(502, "재생할 수 있는 미디어를 받지 못했습니다.")
        headers = {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        }
        for key, pattern in [
            ("Content-Length", r"[0-9]{1,16}"),
            ("Content-Range", r"bytes [0-9]+-[0-9]+/[0-9]+"),
            ("Accept-Ranges", "bytes"),
        ]:
            value = response.getheader(key)
            if value and re.fullmatch(pattern, value):
                headers[key] = value

        def chunks():
            with stack:
                while payload := response.read(65536):
                    yield payload

        return StreamingResponse(
            chunks(),
            status_code=response.status,
            media_type=mime,
            headers=headers,
            background=BackgroundTask(stack.close),
        )
    except HTTPException:
        stack.close()
        raise
    except Exception:
        stack.close()
        raise HTTPException(502, "오디오 연결을 확인하세요.") from None

def koel_tracks(server, data):
    if isinstance(data, dict):
        data = data.get("data", data)
    if isinstance(data, dict):
        data = data.get("songs", [])
    if isinstance(data, dict):
        data = data.get("data", [])
    return [
        dict(id=f"koel:{server}:{v['id']}", title=str(v["title"])[:240],
             artist=str(v.get("artist_name") or (v.get("artist") or {}).get("name") or "Koel")[:160],
             genre="Koel")
        for v in data[:40]
        if isinstance(v, dict) and v.get("title") and re.fullmatch("[a-fA-F0-9-]{1,40}", str(v.get("id", "")))
    ]


@router.post("/koel/{server}", dependencies=write)
def search_koel(server: Key, p: Search, user: User = Depends(require_user)):
    from ..personal.catalogue import connection as selected
    with SessionLocal() as db:
        provider, _, client = selected(db, user.id, server)
    if provider != "koel":
        raise HTTPException(404)
    try:
        data = client.get("/api/search", auth="Bearer " + client.secret, query={"q": p.query})
        return koel_tracks(server, data)
    except Exception as exc:
        raise HTTPException(502, "Koel 검색 응답과 연결 권한을 확인하세요.") from exc
