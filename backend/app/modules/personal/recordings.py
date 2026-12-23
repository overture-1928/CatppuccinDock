"""Explicit, read-only music lookups. Only normalized public fields leave this module."""
import re
import time
from functools import lru_cache
from threading import Lock
from urllib.parse import quote

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

_lock = Lock()
_next_request = 0.0


class Lookup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field("", max_length=260)
    username: str = Field("", max_length=64)


def _fetch(host, path, params):
    if host == "api.listenbrainz.org" and re.fullmatch(r"1/user/[\w%-]+/listens", path):
        url = httpx.URL("https://api.listenbrainz.org").copy_with(path="/" + path)
    elif host == "musicbrainz.org" and path == "ws/2/recording":
        url = httpx.URL("https://musicbrainz.org/ws/2/recording")
    else:
        raise HTTPException(422, "음악 정보 서비스 주소를 확인하세요.")
    try:
        response = httpx.get(
            url, params=params, timeout=6, follow_redirects=False,
            headers={"User-Agent": "CatppuccinDock/1.0 (https://github.com/overture-1928/CatppuccinDock)",
                     "Accept": "application/json"},
        )
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "음악 정보 서비스의 응답을 확인할 수 없습니다.") from exc


def _track(title, artist, album, at=None):
    return dict(title=str(title or "")[:240], artist=str(artist or "")[:160],
                album=str(album or "")[:200], at=at)


def _recording(row):
    release = next(iter(row.get("releases") or []), {})
    medium = next(iter(release.get("media") or []), {})
    track = next(iter(medium.get("track") or medium.get("tracks") or []), {})
    def number(value):
        return int(value) if re.fullmatch(r"[0-9]{1,4}", str(value)) else 0
    rid = release.get("id", "")
    return dict(
        **_track(row["title"], "".join(c.get("name", "") + c.get("joinphrase", "")
                for c in row.get("artist-credit", [])), release.get("title")),
        edition=" · ".join(str(s) for s in (release.get("disambiguation"), release.get("country"), release.get("status")) if s)[:120],
        release=rid if re.fullmatch(r"[a-fA-F0-9-]{36}", str(rid)) else "",
        date=str(release.get("date") or row.get("first-release-date") or "")[:10],
        disc=number(medium.get("position")),
        number=number(track.get("position") or track.get("number")),
    )


@lru_cache(maxsize=96)
def _public(query, username, bucket):
    global _next_request
    if username:
        data = _fetch("api.listenbrainz.org", "1/user/" + quote(username, safe="") + "/listens", {"count": 100})
        return [_track(meta.get("track_name"), meta.get("artist_name"), meta.get("release_name"),
                       row.get("listened_at"))
                for row in data["payload"]["listens"][:100]
                if (meta := row.get("track_metadata")) and meta.get("track_name")]
    if time.monotonic() < _next_request:
        raise HTTPException(429, "잠시 후 다시 검색하세요.")
    _next_request = time.monotonic() + 1.1
    data = _fetch("musicbrainz.org", "ws/2/recording",
                  {"query": query, "fmt": "json", "limit": 20})
    return [_recording({**row, "releases": [release]})
            for row in data["recordings"][:20] if row.get("title")
            for release in (row.get("releases") or [{}])[:30]][:120]


def lookup(value):
    query, username = value.query.strip(), value.username.strip()
    if bool(query) == bool(username) or (username and not re.fullmatch(r"[\w -]{1,64}", username)):
        raise HTTPException(422, "검색어나 공개 사용자 이름 하나를 입력하세요.")
    if not _lock.acquire(timeout=2):
        raise HTTPException(429, "검색 중입니다. 잠시 후 다시 시도하세요.")
    try:
        return {"tracks": _public(query, username, int(time.monotonic() // 300))}
    except (TypeError, AttributeError, KeyError) as exc:
        raise HTTPException(502, "음악 정보 형식을 확인하세요.") from exc
    finally:
        _lock.release()
