"""Bounded, opt-in widget history. Only numbers and labels are shared between devices."""

import time
import os
import hashlib
import re
from urllib.parse import urlsplit
from fastapi import Request, Response
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, FiniteFloat
from sqlalchemy import delete, select
from app.api.dependencies import require_mutation_header, require_user
from app.db.session import SessionLocal
from app.db.models import DockRecord, User, WidgetInstance
from . import desk
from ..automation import automata
from ..content import media_history
from ..automation.flows import locked
from ..schemas import Strict, Key
from ..worker import event

router = APIRouter(prefix="/api/hub/orbit")
write = [Depends(require_mutation_header)]
PREFIX = "chart:"
WEEK = 604800
FieldName = Annotated[str, Field(min_length=1, max_length=60)]
Values = Annotated[dict[FieldName, FiniteFloat], Field(min_length=1, max_length=18)]


class Point(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,36}-[0-9]{1,10}$")
    at: FiniteFloat
    values: Values


class Batch(Strict):
    points: list[Point] = Field(min_length=1, max_length=120)


def history_key(point_id):
    widget, signature = point_id.rsplit("-", 1)
    return PREFIX + widget + ":" + signature


def history_rows(uid):
    return (DockRecord.user_id == uid, DockRecord.key.startswith(PREFIX))


@router.get("/history")
def history(since: float = 0, user: User = Depends(require_user)):
    now = time.time()
    with SessionLocal() as db:
        if not desk.data(db, user.id).get("history_sync"):
            return {"series": {}, "at": now}
        owner = set(
            db.scalars(
                select(WidgetInstance.id).where(WidgetInstance.user_id == user.id)
            )
        )
        result = {}
        for r in db.scalars(
            select(DockRecord)
            .where(*history_rows(user.id), DockRecord.at >= max(now - WEEK, since))
            .order_by(DockRecord.at.desc())
            .limit(120)
        ):
            if r.key[len(PREFIX) :].split(":", 1)[0] in owner:
                rows = [v for v in r.data["rows"] if v[0] >= max(now - WEEK, since)]
                if rows:
                    result[r.data["id"]] = rows
        return dict(series=result, at=now)


@router.post("/history", dependencies=write)
def push(batch: Batch, user: User = Depends(require_user)):
    now = time.time()
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        prefs = desk.data(db, user.id)
        if not prefs.get("history_sync"):
            raise HTTPException(409, "기록 동기화가 꺼져 있습니다.")
        ids = [p.id.rsplit("-", 1)[0] for p in batch.points]
        owned = set(
            db.scalars(
                select(WidgetInstance.id).where(
                    WidgetInstance.user_id == user.id, WidgetInstance.id.in_(ids)
                )
            )
        )
        if (
            len({p.id for p in batch.points}) != len(batch.points)
            or not set(ids) <= owned
            or any(not now - WEEK <= p.at <= now + 30 for p in batch.points)
        ):
            raise HTTPException(422, "위젯과 기록 시각을 확인하세요.")
        private = set(prefs.get("history_local", []))
        count = 0
        for k, p in zip(ids, batch.points):
            if k in private:
                continue
            # Upgrade the original one-row-per-widget record only on a new write.
            old = db.get(DockRecord, (user.id, PREFIX + k))
            if old:
                old.key = history_key(old.data["id"])
                db.flush()
            r = locked(db, user.id, history_key(p.id))
            slots = {
                int(t // 300): [t, v]
                for t, v in r.data.get("rows", [])
                if t >= now - WEEK
            }
            slot = int(p.at // 300)
            if slot in slots and slots[slot][0] >= p.at:
                continue
            slots[slot] = [p.at, p.values]
            rows = [slots[i] for i in sorted(slots)[-2016:]]
            r.data = {"id": p.id, "rows": rows}
            r.at = rows[-1][0]
            count += 1
        db.flush()
        overflow = list(
            db.scalars(
                select(DockRecord.key)
                .where(*history_rows(user.id))
                .order_by(DockRecord.at.desc(), DockRecord.key)
                .offset(120)
            )
        )
        if overflow:
            db.execute(
                delete(DockRecord).where(
                    DockRecord.user_id == user.id, DockRecord.key.in_(overflow)
                )
            )
        return dict(count=count)


@router.delete("/history", dependencies=write)
def clear(widget: Key | None = None, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        query = delete(DockRecord).where(*history_rows(user.id))
        if widget:
            key = PREFIX + widget
            query = query.where(
                (DockRecord.key == key)
                | DockRecord.key.startswith(key + ":", autoescape=True)
            )
        db.execute(query)
        return {"ok": True}


def tick():
    podcast_tick()
    with SessionLocal.begin() as db:
        db.execute(
            delete(DockRecord).where(
                DockRecord.key.startswith(PREFIX), DockRecord.at < time.time() - WEEK
            )
        )


class Replay(Strict):
    graph: automata.Graph
    series: list[
        tuple[
            Annotated[int, Field(gt=0, le=253402300799)],
            Annotated[float, Field(ge=-1e12, le=1e12)],
        ]
    ] = Field(min_length=1, max_length=2200)
    cooldown: int = Field(0, ge=0, le=604800)


@router.post("/replay", dependencies=write)
def replay(p: Replay, user: User = Depends(require_user)):
    # Share the production interpreter, replacing all side effects with counters.
    with SessionLocal() as db:
        histories = {
            k: {
                t // 3600: s / n
                for t, s, n, _ in automata.probe(db, user.id, k).history.get(
                    "month", []
                )
                if n
            }
            for k in {i.probe for i in p.graph.nodes if i.probe}
        }
    counts = {}
    errors = fired = ignored = 0
    examples = []
    last = -1e12
    for ts, v in sorted(p.series):
        if ts - last < p.cooldown:
            ignored += 1
            continue
        run = automata.create({"runs": []}, p.graph, v, ts)
        actions = []
        while not run["done"]:
            try:
                automata.step(
                    p.graph,
                    run,
                    run["due"],
                    lambda k: histories[k].get(run["due"] // 3600),
                    lambda n, msg: actions.append(n.kind),
                )
            except ValueError:
                run["error"] = "관측값 없음"
                break
        if run.get("error"):
            errors += 1
        if actions:
            last = ts
            fired += 1
            for k in actions:
                counts[k] = counts.get(k, 0) + 1
        if actions or run.get("error"):
            examples = examples[-11:] + [
                dict(at=ts, value=v, actions=actions, error=run.get("error"))
            ]
    return dict(
        count=len(p.series),
        fired=fired,
        errors=errors,
        ignored=ignored,
        actions=counts,
        examples=examples[::-1],
    )


# A fixed same-origin transfer endpoint. The client cannot supply addresses.
SIZE = 1024 * 1024


@router.get("/quality/sample")
def sample(download: bool = False, user: User = Depends(require_user)):
    return Response(
        os.urandom(SIZE) if download else b"1",
        media_type="application/octet-stream",
        headers={"Cache-Control": "no-store, no-transform"},
    )


@router.post("/quality/upload", dependencies=write)
async def upload(request: Request, user: User = Depends(require_user)):
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > SIZE:
            raise HTTPException(413, "측정 용량을 초과했습니다.")
    if size != SIZE:
        raise HTTPException(422, "전송 크기를 확인하세요.")
    return {"size": size}


class Measurement(Strict):
    label: str = Field("", max_length=40)
    down: float | None = Field(None, ge=0, le=1e8)
    up: float | None = Field(None, ge=0, le=1e8)
    latency: float | None = Field(None, ge=0, le=1e6)
    jitter: float | None = Field(None, ge=0, le=1e6)
    failed: int = Field(ge=0, le=10)
    loss: float | None = Field(None, ge=0, le=100)
    source: str = Field("", max_length=160)


@router.get("/quality")
def results(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return desk.data(db, user.id, "net-quality").get("items", [])


@router.post("/quality", dependencies=write)
def measure(p: Measurement, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "net-quality")
        row.data = dict(
            items=[dict(at=int(time.time()), **p.model_dump())]
            + row.data.get("items", [])[:119]
        )
        return row.data["items"]


@router.delete("/quality", dependencies=write)
def clear_results(label: str | None = None, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "net-quality")
        row.data = {
            "items": [
                r
                for r in row.data.get("items", [])
                if label is not None and r.get("label", "") != label
            ]
        }
        return {"ok": True}


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Progress(Strict):
    id: str = Field(min_length=1, max_length=2048)
    title: str = Field(min_length=1, max_length=240)
    position: float = Field(ge=0, le=1e8)
    length: float = Field(ge=0, le=1e8)
    kind: media_history.MediaKind
    remove: bool = False


@router.get("/continue")
def saved(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return media_history.visible(
            desk.data(db, user.id, media_history.KEY).get("items", []),
            desk.data(db, user.id, "plus"),
            time.time(),
        )


@router.put("/continue", dependencies=write)
def save_point(p: Progress, user: User = Depends(require_user)):
    if p.kind == "podcast":
        try:
            url = urlsplit(p.id)
            valid = url.scheme == "https" and url.hostname and url.username is None
        except ValueError:
            valid = False
    elif p.kind == "youtube":
        valid = re.fullmatch("[a-zA-Z0-9_-]{11}", p.id)
    elif p.kind == "book":
        valid = re.fullmatch("[a-zA-Z0-9_-]{1,80}", p.id)
    else:
        valid = re.fullmatch("(?:jf|koel):[a-zA-Z0-9_-]{1,48}:[a-fA-F0-9-]{1,40}", p.id)
    if not valid:
        raise HTTPException(422, "미디어 식별자를 확인하세요.")
    with SessionLocal.begin() as db:
        row = locked(db, user.id, media_history.KEY)
        prefs = desk.data(db, user.id, "plus")
        if not p.remove and p.kind in prefs.get("paused_media", []):
            return {"ok": True, "paused": True}
        items = [
            v
            for v in media_history.visible(
                row.data.get("items", []), prefs, time.time()
            )
            if (v["id"], v["kind"]) != (p.id, p.kind)
        ]
        if (
            not p.remove
            and p.position > 0
            and (not p.length or p.position < p.length or p.kind == "book")
        ):
            items.insert(
                0, dict(**p.model_dump(exclude={"remove"}), at=int(time.time()))
            )
        row.data = {"items": items[:100]}
    return {"ok": True}


@router.delete("/continue", dependencies=write)
def forget(
    kind: media_history.MediaKind | None = None, user: User = Depends(require_user)
):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, media_history.KEY)
        row.data = {
            "items": [
                v for v in row.data.get("items", []) if kind and v["kind"] != kind
            ]
        }
    return {"ok": True}


def feeds(db, uid):
    return {
        digest(s["url"]): s
        for s in desk.data(db, uid, "forge").get("stations", [])
        if s.get("podcast")
    }


class Watch(Strict):
    url: str = Field(max_length=1500)
    enabled: bool


@router.get("/podcasts")
def watched(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return [
            s["url"]
            for k, s in feeds(db, user.id).items()
            if db.get(DockRecord, (user.id, "episode:" + k))
        ]


@router.post("/podcasts", dependencies=write)
def watch(p: Watch, user: User = Depends(require_user)):
    k = digest(p.url)
    with SessionLocal.begin() as db:
        if p.enabled and k not in feeds(db, user.id):
            raise HTTPException(404, "구독한 피드를 먼저 선택하세요.")
        row = locked(db, user.id, "episode:" + k)
        if p.enabled:
            row.at = 0
        else:
            db.flush()
            db.delete(row)
    return {"ok": True}


def podcast_tick():
    from ..content.forge import Podcast, podcast

    # Bound each pass, and never hold the transaction while accessing the feed.
    now = time.time()
    with SessionLocal.begin() as db:
        jobs = []
        for r in db.scalars(
            select(DockRecord)
            .join(User)
            .where(
                User.active.is_(True),
                DockRecord.key.startswith("episode:"),
                DockRecord.at < now - 3600,
            )
            .order_by(DockRecord.at)
            .limit(2)
            .with_for_update(skip_locked=True)
        ):
            s = feeds(db, r.user_id).get(r.key[8:])
            if not s:
                db.delete(r)
                continue
            r.at = now
            jobs.append((r.user_id, r.key, s))
    for uid, key, s in jobs:
        try:
            results = podcast(Podcast(url=s["url"]), None)
        except (ValueError, HTTPException):
            continue
        if not results:
            continue
        ids = [digest(e["url"]) for e in results]
        with SessionLocal.begin() as db:
            row = db.get(DockRecord, (uid, key), with_for_update=True)
            if not row or key[8:] not in feeds(db, uid):
                continue
            old = row.data.get("seen", [])
            if old and ids[0] not in old:
                event(
                    db,
                    uid,
                    "briefing",
                    "새 에피소드 · " + s["title"] + " · " + results[0]["name"],
                )
            row.data = {"seen": list(dict.fromkeys(ids + old))[:150]}
