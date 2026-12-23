"""Bounded, account-scoped operations and explicitly published read-only snapshots."""

import json
import secrets
import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.dependencies import require_user
from app.db.models import (
    BookmarkVisit, TodayTask,
    DockEvent,
    DockHub,
    DockProbe,
    DockRecord,
    ServiceIntegration,
    User,
)
from app.db.session import SessionLocal
from app.integrations.transport import ServiceError

from ..automation.flows import client, locked, token_hash, write

router = APIRouter(prefix="/api/hub")


@router.get("/ops")
def inventory(user: User = Depends(require_user)):
    from app.services import background_jobs
    from app.modules.monitoring.router import bookmark_monitors
    from app.modules.registry import registry

    with SessionLocal() as db:
        states = (
            {} if "monitoring" in registry.disabled else bookmark_monitors(db, user)
        )
        visits = dict(
            db.execute(
                select(BookmarkVisit.bookmark_id, BookmarkVisit.count).where(
                    BookmarkVisit.user_id == user.id
                )
            ).all()
        )
        services = {}
        for s in db.scalars(
            select(ServiceIntegration).where(ServiceIntegration.user_id == user.id)
        ):
            if not s.config.get("enabled") or s.provider in registry.disabled:
                continue
            data = max(
                (v for v in s.result.values() if isinstance(v, dict) and "at" in v),
                key=lambda r: r["at"],
                default={},
            ).get("data", {})
            services[s.id] = {
                "metrics": data.get("metrics", {}),
                "backup": data.get("backup"),
                "records": data.get("records", []),
                "points": data.get("points", []),
                "interfaces": data.get("interfaces", []),
                "details": data.get("details", [])[:8],
                "at":s.checked_at,
                "error": s.error,
            }
        layouts = {
            r.key[5:]: r.data["items"]
            for r in db.scalars(
                select(DockRecord).where(
                    DockRecord.user_id == user.id, DockRecord.key.like("grid-%")
                )
            )
        }
        return dict(
            states={
                k: {
                    "state": "up" if m.state == "auth" else m.state,
                    "history": m.history or [],
                    "at": m.checked_at,
                    "detail": m.detail,
                }
                for k, m in states.items()
            },
            visits=visits,
            tasks=dict(db.execute(select(TodayTask.id,TodayTask.created_at).where(TodayTask.user_id==user.id)).all()),
            visited=dict(db.execute(select(BookmarkVisit.bookmark_id,BookmarkVisit.visited_at).where(BookmarkVisit.user_id==user.id)).all()),
            services=services,
            layouts=layouts,
            **({"workers": background_jobs.status()} if user.role == "admin" else {}),
        )


@router.get("/report")
def report(period: Literal["week", "month"], user: User = Depends(require_user)):
    from app.modules.monitoring.router import bookmark_monitors
    from app.modules.registry import registry

    cutoff = time.time() - (7 if period == "week" else 30) * 86400
    with SessionLocal() as db:
        states = (
            {} if "monitoring" in registry.disabled else bookmark_monitors(db, user)
        )
        monitors = []
        for m in {r.id: r for r in states.values()}.values():
            samples = [s for s in m.history or [] if s["at"] >= cutoff]
            if samples:
                down = sum(s["state"] == "down" for s in samples)
                monitors.append(
                    dict(
                        name=m.name,
                        checks=len(samples),
                        failures=down,
                        uptime=round((1 - down / len(samples)) * 100, 2),
                    )
                )
        metrics = []
        for p in db.scalars(select(DockProbe).where(DockProbe.user_id == user.id)):
            series = [r for r in p.history.get(period, []) if r[0] >= cutoff and r[2]]
            metrics.append(
                dict(
                    id=p.id,
                    name=p.config["name"],
                    series=[[t, s / n, n] for t, s, n, total in series],
                )
            )
        alarms = list(
            db.scalars(
                select(DockEvent.message)
                .where(
                    DockEvent.user_id == user.id,
                    DockEvent.at >= cutoff,
                    DockEvent.kind == "alarm",
                )
                .order_by(DockEvent.at.desc())
                .limit(200)
            )
        )
        return dict(
            period=period,
            from_time=cutoff,
            monitors=monitors,
            metrics=metrics,
            alarms=alarms,
        )


@router.post("/updates/{key}", dependencies=write)
def release(key: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        hub = db.get(DockHub, user.id)
        asset = (
            next(
                (
                    a
                    for a in hub.settings.get("extra", {}).get("assets", [])
                    if a["id"] == key
                ),
                None,
            )
            if hub
            else None
        )
        if (
            not asset
            or not asset["repo"]
            or asset["repo"].split("/")[-1] in (".", "..")
        ):
            raise HTTPException(422, "공개 GitHub 저장소를 지정하세요.")
        cache = locked(db, user.id, "versions")
        saved = cache.data.get(asset["repo"])
        if saved and time.time() - saved["at"] < 1800:
            return saved
        try:
            data = client("https://api.github.com").get(
                "/repos/" + asset["repo"] + "/releases/latest",
                headers={"User-Agent": "CatppuccinDock"},
            )
            result = {"version": str(data["tag_name"])[:100], "at": time.time()}
        except (KeyError, ValueError, OSError, ServiceError):
            raise HTTPException(502, "최신 정식 릴리스를 조회할 수 없습니다.") from None
        cache.data = {
            **{k: v for k, v in cache.data.items() if v["at"] > time.time() - 1800},
            asset["repo"]: result,
        }
        return result


class PublicLink(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    url: str = Field(min_length=1, max_length=2048, pattern=r"^https?://")


class Card(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=2500)


class Snapshot(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    days: int = Field(ge=1, le=30)
    links: list[PublicLink] = Field(max_length=50)
    widgets: list[Card] = Field(max_length=24)
    wall: bool = False


@router.post("/shares", dependencies=write)
def publish(data: Snapshot, user: User = Depends(require_user)):
    from app.db.models import Bookmark
    from app.services.library import shared_links_for_bookmarks

    with SessionLocal.begin() as db:
        if data.wall and (data.links or not data.widgets):
            raise HTTPException(422, "방문자 화면에는 카드만 표시할 수 있습니다.")
        row = locked(db, user.id, "share")
        owned = {
            b.id: (b.name, b.url)
            for b in db.scalars(select(Bookmark).where(Bookmark.user_id == user.id))
        }
        blocked = shared_links_for_bookmarks(db, list(owned))
        choices = {v for k, v in owned.items() if k not in blocked}
        if any((l.name, l.url) not in choices for l in data.links) or not (
            data.links or data.widgets
        ):
            raise HTTPException(422, "개인 북마크나 위젯을 선택하세요.")
        token = secrets.token_urlsafe(32)
        row.token_hash = token_hash(token)
        row.at = time.time()
        row.data = data.model_dump()
        return {"token": token}


@router.delete("/shares", dependencies=write)
def revoke(user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = db.get(DockRecord, (user.id, "share"))
        if row:
            db.delete(row)
        return {"ok": True}


@router.get("/public")
def public(request: Request):
    with SessionLocal() as db:
        row = db.scalar(
            select(DockRecord)
            .join(User)
            .where(
                DockRecord.key == "share",
                User.active.is_(True),
                DockRecord.token_hash
                == token_hash(request.headers.get("x-dock-share", "")),
            )
        )
        if not row:
            from ..infrastructure.public_status import resolve
            return resolve(db,request.headers.get("x-dock-share",""))
        if row.at + row.data["days"] * 86400 < time.time():
            raise HTTPException(404, "공유가 만료되었거나 해제되었습니다.")
        return {**row.data, "at": row.at}


class Clip(BaseModel):
    kind: Literal["text", "image", "url"]
    value: str = Field(min_length=1, max_length=540000)


@router.get("/clips")
def clips(user: User = Depends(require_user)):
    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "clips"))
        return r.data if r else {}


@router.post("/clips", dependencies=write)
def clip(data: Clip, user: User = Depends(require_user)):
    import base64
    import io

    from PIL import Image

    if data.kind == "image":
        try:
            raw = base64.b64decode(data.value, validate=True)
            with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
                if image.width * image.height > 4000000:
                    raise ValueError()
                image.thumbnail((960, 960))
                output = io.BytesIO()
                image.convert("RGB").save(output, format="JPEG", quality=80)
                data.value = base64.b64encode(output.getvalue()).decode()
        except (ValueError, OSError, Image.DecompressionBombError):
            raise HTTPException(
                422, "작은 PNG, JPG, WebP 이미지를 선택하세요."
            ) from None
    elif (
        len(data.value) > 8000
        or "\x00" in data.value
        or (data.kind == "url" and not data.value.startswith(("http://", "https://")))
    ):
        raise HTTPException(422, "주소와 내용 길이를 확인하세요.")
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "clips")
        if len(row.data) >= 60 or len(json.dumps(row.data)) + len(data.value) > 3500000:
            raise HTTPException(409, "임시 보관함을 먼저 정리하세요.")
        row.data = {
            **row.data,
            secrets.token_hex(10): {**data.model_dump(), "at": time.time()},
        }
        return row.data


@router.delete("/clips/{key}", dependencies=write)
def discard(key: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "clips")
        row.data = {k: v for k, v in row.data.items() if k != key}
        return row.data


@router.get("/extension")
def package(user: User = Depends(require_user), newtab: bool=False):
    from io import BytesIO
    from pathlib import Path
    from zipfile import ZipFile

    from fastapi import Response

    output = BytesIO()
    # Reproducible source archives use the Unix epoch, earlier than ZIP's 1980 minimum.
    with ZipFile(output, "w", strict_timestamps=False) as z:
        for name in ("manifest.json", "popup.html", "popup.js", "side.html", "side.js"):
            path=Path(__file__).parent/"extension"/name
            if newtab and name=="manifest.json":
                import json
                manifest=json.loads(path.read_text())
                manifest["chrome_url_overrides"]={"newtab":"start.html"}
                manifest["name"]="CatppuccinDock 새 탭"
                z.writestr(name,json.dumps(manifest))
                for entry in ("start.html","start.js"):z.write(path.parent/entry,entry)
            else:z.write(path,name)
    return Response(
        output.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": "attachment; filename=dock-extension.zip"},
    )
