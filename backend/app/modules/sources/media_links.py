"""Archive and library selection. No signed media URLs cross the API boundary."""

import math
import re
from datetime import datetime, timezone
from urllib.parse import urlsplit, parse_qsl

from app.integrations.transport import ServiceError
from .linked import card, plain

KINDS = {"koel", "tubearchivist"}
TUBE_ID = r"[\w-]{11}"
KOEL_ID = r"[A-Fa-f0-9-]{1,40}"


def summary(c, config):
    if config["platform"] == "koel":
        data = c.get(
            "/api/albums",
            query=dict(sort="created_at", order="desc", limit=50),
            auth="Bearer " + c.secret,
        )
        items = data.get("data", []) if isinstance(data, dict) else data
        rows = []
        for v in items[:60]:
            if not re.fullmatch(KOEL_ID, str(v["id"])):
                continue
            rows.append(
                dict(
                    id=str(v["id"]),
                    title=plain(v["name"]),
                    artist=plain(
                        v.get("artist_name") or (v.get("artist") or {}).get("name")
                    ),
                    year=plain(v.get("year")),
                    date=str(v.get("created_at") or "")[:19],
                )
            )
        rows.sort(key=lambda v: v["date"], reverse=True)
        if rows:
            featured = rows[datetime.now(timezone.utc).date().toordinal() % len(rows)]
            featured["today"] = True
        return card(
            c,
            dict(
                album=featured["title"] if rows else "—",
                latest=rows[0]["title"] if rows else "—",
            ),
            rows,
        )
    data = c.get(
        "/api/video/", auth="Token " + c.secret, query={"page": 1, "page_size": 50}
    )
    rows = []
    for v in data["data"]:
        if not re.fullmatch(TUBE_ID, v["youtube_id"], re.ASCII):
            continue
        player = v.get("player") or {}
        position = float(player.get("position") or 0)
        total = float(player.get("duration") or 0)
        rows.append(
            dict(
                id=v["youtube_id"],
                title=plain(v["title"]),
                position=position,
                total=total,
                watched=bool(player.get("watched")),
                subtitles=len(v.get("subtitles") or []),
            )
        )
    rows.sort(
        key=lambda r: (not (r["position"] > 0 and not r["watched"]), r["watched"])
    )
    pending = [v for v in rows if not v["watched"] and v["position"] > 0]
    top = pending[0] if pending else None
    return card(
        c,
        dict(
            title=top["title"] if top else "이어볼 영상 없음",
            left=math.ceil(max(0, top["total"] - top["position"]) / 60) if top else 0,
            count=len(pending),
        ),
        rows,
    )


def video(c, key):
    if not re.fullmatch(TUBE_ID, key, re.ASCII):
        raise ValueError
    row = c.get("/api/video/" + key + "/", auth="Token " + c.secret)["data"]
    if row["youtube_id"] != key:
        raise ValueError
    return row


def captions(c, key, term):
    row = video(c, key)
    cid = row["channel"]["channel_id"]
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", cid):
        raise ValueError
    results = []
    for sub in (row.get("subtitles") or [])[:4]:
        lang = sub.get("lang") or sub.get("language")
        if not lang or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,24}", lang):
            continue
        raw = c.exchange(
            f"/media/subtitle/{cid}/{key}.{lang}.vtt",
            mode="bytes",
            auth="Token " + c.secret,
            accept="text/vtt",
        )
        for part in re.split(
            r"\n\s*\n", raw.decode("utf-8", "replace").replace("\r", "")
        ):
            m = re.search(r"(?m)^((?:\d{1,3}:)?\d\d:\d\d[.,]\d{3})\s+-->[^\n]*\n", part)
            if not m:
                continue
            line = plain(part[m.end() :], 360)
            if term.casefold() not in line.casefold():
                continue
            sec = 0
            for n in m[1].replace(",", ".").split(":"):
                sec = sec * 60 + float(n)
            results.append(dict(text=line, at=sec, lang=lang))
            if len(results) >= 80:
                return dict(matches=results)
    return dict(matches=results)


def detail(c, k, action, key, term):
    if k == "koel" and action == "songs" and re.fullmatch(KOEL_ID, key):
        data = c.get(f"/api/albums/{key}/songs", auth="Bearer " + c.secret)
        return dict(
            tracks=[
                dict(
                    id=str(v["id"]),
                    title=plain(v["title"]),
                    artist=plain(v.get("artist_name"), 150),
                    track=v.get("track"),
                    length=v.get("length"),
                )
                for v in (data.get("data", []) if isinstance(data, dict) else data)[
                    :100
                ]
                if re.fullmatch(KOEL_ID, str(v["id"]))
                and str(v.get("album_id", key)) == key
            ]
        )
    if k == "tubearchivist" and action == "captions" and term:
        return captions(c, key, term)
    if k == "jellyfin" and action == "screen":
        from app.modules.hub.workspace.desk_media import authorization

        auth = authorization(c)
        try:
            me = c.get("/Users/Me", auth=auth)["Id"]
        except ServiceError:
            me = None
        params = dict(
            IncludeItemTypes="Movie",
            Recursive="true",
            Limit=40,
            SearchTerm=term,
            EnableUserData="true",
        )
        if me:
            params["UserId"] = me
        rows = c.get("/Items", auth=auth, query=params)["Items"]
        return dict(
            movies=[
                dict(
                    title=plain(v["Name"], 80),
                    year=v.get("ProductionYear"),
                    minutes=round((v.get("RunTimeTicks") or 0) / 600000000),
                    watched=(v.get("UserData") or {}).get("Played") if me else None,
                )
                for v in rows
                if v.get("Type") == "Movie"
            ]
        )
    raise ValueError


def playback(c, kind, key):
    if kind == "koel":
        if not re.fullmatch(KOEL_ID, key):
            raise ValueError
        data = c.get(f"/api/songs/{key}/play-url", auth="Bearer " + c.secret)
        raw = data.get("url") if isinstance(data, dict) else data
        u = urlsplit(raw)
        if (u.scheme or u.netloc) and (
            u.scheme != c.url.scheme or u.netloc != c.url.netloc
        ):
            raise ServiceError("같은 서버의 재생 주소만 허용됩니다.")
        path = u.path.removeprefix(c.url.path.rstrip("/"))
        if not re.fullmatch(
            r"/(?:api/)?play/" + re.escape(key) + r"(?:/[01])?/?", path
        ):
            raise ValueError
        return path, parse_qsl(u.query, keep_blank_values=True, max_num_fields=20), None
    if kind == "tubearchivist":
        row = video(c, key)
        path = "/" + row["media_url"].lstrip("/")
        if not re.fullmatch(
            r"/media/videos?/[a-zA-Z0-9_-]{1,64}/"
            + re.escape(key)
            + r"\.(mp4|mkv|webm|m4v)",
            path,
        ):
            raise ValueError
        return path, None, "Token " + c.secret
    raise ValueError
