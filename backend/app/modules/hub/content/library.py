"""Bounded search, user-owned archives, cross-device reading positions and observations."""

import base64
import io
import re
import time
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urljoin, urlsplit

from fastapi import APIRouter, Depends, HTTPException
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.dependencies import require_mutation_header, require_user
from app.db.models import (
    AppDocument,
    Bookmark,
    BookmarkVisit,
    DockHub,
    DockProbe,
    DockRecord,
    ServiceIntegration,
    User,
)
from app.db.session import SessionLocal
from app.integrations.readings import slots
from app.integrations.transport import Client
from app.services.bookmark_metadata import public_document

from ..automation.flows import locked
from ..worker import event

router = APIRouter(prefix="/api/hub")
write = [Depends(require_mutation_header)]


def strings(value):
    if isinstance(value, str):
        yield value
    if isinstance(value, dict):
        for key, v in value.items():
            if key not in ("id", "versions", "data", "image", "raw"):
                yield from strings(v)
    if isinstance(value, list):
        for v in value:
            yield from strings(v)


class Query(BaseModel):
    q: str = Field("", max_length=220)
    app: str = Field("", max_length=40)


@router.post("/library", dependencies=write)
def search(body: Query, user: User = Depends(require_user)):
    from app.modules.personal.workspace import FORMATS
    from app.modules.registry import registry

    query = body.q.strip().casefold()
    results = []

    def emit(app, key, title, text, path=""):
        target = f"{app}:{key}"
        alias = called == target
        i = (title + " " + text).casefold().find(query)
        if i < 0 and not alias:
            return
        start = max(0, i - len(title) - 36)
        results.append(
            dict(
                app=app,
                id=key,
                title=title[:200],
                path=path[:160],
                called=alias,
                snippet=text[
                    start : start
                    + (50000 if body.app == "wiki" else 240 if query else 90)
                ],
            )
        )

    with SessionLocal() as db:
        desk = db.get(DockRecord, (user.id, "desk")) if query else None
        utility = desk.data.get("utility", {}) if desk else {}
        called = utility.get("calls", {}).get(query)
        first = utility.get("first_results", {}).get(query)
        if "personal" not in registry.disabled:
            stmt = (
                select(AppDocument)
                .where(AppDocument.user_id == user.id)
                .order_by(AppDocument.updated_at.desc())
            )
            if body.app:
                stmt = stmt.where(AppDocument.app == body.app)
            feeds = db.get(DockRecord, (user.id, "rss"))
            for doc in db.scalars(stmt):
                if doc.app not in FORMATS:
                    continue
                for row in doc.records:
                    if doc.app == "feeds" and query:
                        cache = feeds.data.get(row["id"], {}) if feeds else {}
                        for article in (
                            cache.get("items", [])
                            if cache.get("url") == row["url"]
                            else []
                        ):
                            emit(
                                doc.app,
                                row["id"],
                                article.get("title", ""),
                                article.get("url", ""),
                            )
                    emit(
                        doc.app,
                        row["id"],
                        row.get("title") or row.get("day") or doc.app,
                        " ".join(
                            strings(
                                {
                                    k: v
                                    for k, v in row.items()
                                    if k not in ("title", "articles")
                                }
                            )
                        ),
                        " / ".join(
                            str(row[k]) for k in ("section", "project", "day", "stage")
                            if row.get(k)
                        ),
                    )
                    if len(results) >= 500:
                        break
                if len(results) >= 500:
                    break
        if body.app in ("", "archive") and query:
            for key, title, content in db.execute(
                select(
                    DockRecord.key,
                    DockRecord.data["title"].as_string(),
                    DockRecord.data["text"].as_string(),
                ).where(DockRecord.user_id == user.id, DockRecord.key.like("page:%"))
            ):
                emit("archive", key[5:], title, content)
    if first or called:
        results.sort(key=lambda r: (f"{r['app']}:{r['id']}" != first, not r["called"]))
    return {"items": results[:500], "limited": len(results) >= 500}


class Article(HTMLParser):
    def __init__(self):
        super().__init__()
        self.block = 0
        self.parts = []
        self.images = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "svg", "noscript", "template", "nav", "form"):
            self.block += 1
        if not self.block and tag == "img" and dict(attrs).get("src"):
            self.images.append(dict(attrs)["src"])
        if tag in ("p", "li", "br", "h1", "h2", "h3", "div"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "svg", "noscript", "template", "nav", "form"):
            self.block = max(self.block - 1, 0)

    def handle_data(self, data):
        if not self.block:
            self.parts.append(data.strip() + " ")


class Capture(BaseModel):
    text: str = Field("", max_length=90000)
    image: str = Field("", max_length=1300000)


def page_image(data):
    try:
        with Image.open(
            io.BytesIO(base64.b64decode(data, validate=True)),
            formats=("JPEG", "WEBP", "PNG"),
        ) as im:
            if im.width * im.height > 8000000:
                raise ValueError()
            im.thumbnail((1280, 1024))
            buf = io.BytesIO()
            im.convert("RGB").save(buf, "JPEG", quality=81)
            return base64.b64encode(buf.getvalue()).decode()
    except (OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(
            422, "유효한 PNG, JPEG 또는 WebP 화면이 필요합니다."
        ) from None


def scrape(url, with_images=True):
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "잠시 후 다시 시도하세요.")
    try:
        data, final = public_document(url, feed=True, article=True)
        doc = Article()
        if b"<" not in data[:512]:
            raise ValueError()
        charset = re.search(rb'charset=["\x27 ]*([a-zA-Z0-9_-]+)', data[:4096], re.I)
        doc.feed(
            data.decode(charset[1].decode() if charset else "utf-8", errors="replace")
        )
        text = "\n".join(
            s.strip() for s in "".join(doc.parts).splitlines() if s.strip()
        )[:90000]
        if not text:
            raise ValueError()
        if not with_images:
            return text, []
        images = []
        for path in list(dict.fromkeys(doc.images))[:3]:
            try:
                u = urlsplit(urljoin(final, path))
                if (
                    u.scheme != "https"
                    or u.port not in (None, 443)
                    or u.netloc != urlsplit(final).netloc
                    or u.username
                ):
                    continue
                c = Client(
                    {
                        "base_url": u._replace(query="", fragment="").geturl(),
                        "allow_private": False,
                    },
                    "",
                )
                image = c.exchange(
                    "", query=dict(parse_qsl(u.query)), mode="image", accept="image/*"
                )
                images.append(base64.b64encode(image).decode())
            except Exception:
                continue
        return text, images
    except Exception:
        raise HTTPException(
            422,
            "공개 웹페이지 본문을 읽지 못했습니다. 확장 프로그램에서 화면과 본문을 저장하세요.",
        ) from None
    finally:
        slots.release()


@router.get("/pages")
def pages(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return [
            {
                "id": key[5:],
                "title": title,
                "at": at,
                "url": url,
            }
            for key, title, at, url in db.execute(
                select(
                    DockRecord.key,
                    DockRecord.data["title"].as_string(),
                    DockRecord.at,
                    DockRecord.data["url"].as_string(),
                )
                .where(DockRecord.user_id == user.id, DockRecord.key.like("page:%"))
                .order_by(DockRecord.at.desc())
            )
        ]


@router.get("/pages/{key}")
def article(key: str, user: User = Depends(require_user)):
    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "page:" + key))
        if not r:
            raise HTTPException(404, "저장한 페이지가 없습니다.")
        return {**r.data, "at": r.at}


@router.delete("/pages/{key}", dependencies=write)
def remove(key: str, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = db.get(DockRecord, (user.id, "page:" + key))
        if r:
            db.delete(r)
        return {"ok": True}


@router.post("/pages/{key}", dependencies=write)
def capture(key: str, body: Capture, user: User = Depends(require_user)):
    from app.services.library import shared_links_for_bookmarks

    with SessionLocal() as db:
        link = db.get(Bookmark, key)
        if not link or link.user_id != user.id or shared_links_for_bookmarks(db, [key]):
            raise HTTPException(404, "본인의 개인 북마크를 선택하세요.")
        url, title = link.url, link.name
    text, images = (body.text, [page_image(body.image)]) if body.image else scrape(url)
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        r = db.get(DockRecord, (user.id, "page:" + key))
        if (
            not r
            and db.scalar(
                select(func.count())
                .select_from(DockRecord)
                .where(DockRecord.user_id == user.id, DockRecord.key.like("page:%"))
            )
            >= 100
        ):
            raise HTTPException(
                409, "보관한 페이지를 정리하세요. 계정당 최대 100개입니다."
            )
        if not r:
            r = locked(db, user.id, "page:" + key)
        r.data = dict(
            url=url,
            title=title,
            text=text,
            images=images,
            captured=bool(body.image),
            region=r.data.get("region") if r.data.get("url")==url else None,
            previous=(r.data.get("text", "") if r.data.get("url") == url else "")[
                :60000
            ],
        )
        r.at = time.time()
        return {"ok": True}


@router.post("/pages/{key}/compare", dependencies=write)
def compare(key: str, archived: bool = False, user: User = Depends(require_user)):
    from difflib import unified_diff
    from itertools import islice
    import textwrap

    data = article(key, user)
    before = data.get("previous", "") if archived else data["text"]
    if not before:
        raise HTTPException(409, "비교할 이전 버전이 없습니다.")
    after = data["text"] if archived else scrape(data["url"], with_images=False)[0]

    def lines(text):
        return [
            line
            for part in text[:60000].splitlines()
            if part.strip()
            for line in textwrap.wrap(part, 120)
        ][:1500]

    diff = list(islice(unified_diff(lines(before), lines(after), lineterm=""), 500))
    return dict(
        changed=before != after,
        lines=diff,
        truncated=len(diff) >= 500 or max(len(before), len(after)) > 60000,
    )


class Region(BaseModel):
    start: str = Field("",max_length=200)
    stop: str = Field("",max_length=200)
    numbers: bool = False


def region_text(text, rule):
    if not rule:
        return text
    start, stop = rule["start"],rule["stop"]
    if start:
        if text.count(start)!=1:
            return None
        text=text.split(start,1)[1]
    if stop:
        if text.count(stop)!=1:
            return None
        text=text.split(stop,1)[0]
    if rule["numbers"]:
        return "|".join(re.findall(r"[-+]?\d+(?:[.,]\d+)*",text))
    return " ".join(text.split())


@router.put("/pages/{key}/region", dependencies=write)
def region(key:str,body:Region,user: User=Depends(require_user)):
    with SessionLocal.begin() as db:
        row=db.get(DockRecord,(user.id,"page:"+key),with_for_update=True)
        if not row:
            raise HTTPException(404,"보관한 페이지를 확인하세요.")
        rule=body.model_dump() if body.start or body.stop or body.numbers else None
        if rule and not region_text(row.data["text"],rule):
            raise HTTPException(422,"범위가 비었거나 기준 문구가 여러 번 나타납니다.")
        row.data=dict(row.data,region=rule,digest="",checked=0,missing=False)
        return dict(region=rule)


@router.post("/pages/{key}/watch", dependencies=write)
def check_page(key: str, user: User = Depends(require_user)):
    """Claim one check per quarter hour even when several docks are open."""
    import hashlib

    now = time.time()
    ident = (user.id, "page:" + key)
    with SessionLocal.begin() as db:
        hub = db.get(DockHub, user.id)
        record = db.get(DockRecord, ident, with_for_update=True)
        if (
            not record
            or not hub
            or key not in hub.settings.get("extra", {}).get("watchPages", [])
        ):
            raise HTTPException(404, "감시할 페이지가 없습니다.")
        if now - record.data.get("checked", 0) < 900:
            return {"changed": False}
        url = record.data["url"]
        rule=record.data.get("region")
        record.data = dict(record.data, checked=now)
    text = region_text(scrape(url, with_images=False)[0],rule)
    with SessionLocal.begin() as db:
        record = db.get(DockRecord, ident, with_for_update=True)
        if not record or record.data.get("checked") != now:
            return {"changed": False}
        if text is None:
            if not record.data.get("missing"):
                event(db,user.id,"warning","관심 영역 기준 문구 확인 · "+record.data["title"])
            record.data=dict(record.data,missing=True)
            return {"changed":False,"missing":True}
        digest = hashlib.sha256(text.encode()).hexdigest()
        before=record.data.get("digest") or hashlib.sha256((region_text(record.data["text"],rule) or "").encode()).hexdigest()
        if digest != before:
            event(db, user.id, "alarm", "웹 페이지 변경 · " + record.data["title"])
        record.data = dict(record.data, digest=digest,missing=False)
        return {"changed": digest != before}


class Position(BaseModel):
    app: str = Field(pattern=r"^[a-z][a-z0-9-]{0,34}$")
    item: str = Field("", pattern=r"^[\w-]{0,64}$")
    device: str = Field(pattern="^[a-f0-9]{20,40}$")
    offset: int = Field(0, ge=0, le=10000000)
    title: str = Field("", max_length=200)


@router.post("/continue", dependencies=write)
def remember(p: Position, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = locked(db, user.id, "positions")
        r.data = {
            p.device: dict(**p.model_dump(), at=time.time()),
            **dict(
                [
                    (k, v)
                    for k, v in sorted(r.data.items(), key=lambda kv: -kv[1]["at"])
                    if k != p.device
                ][:9]
            ),
        }
    return {"ok": True}


@router.get("/continue")
def positions(user: User = Depends(require_user)):
    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "positions"))
        return sorted(r.data.values(), key=lambda x: -x["at"]) if r else []


def observe(db, row, data, now):
    """Compact server readings to an hourly mean. Only persist selected non-secret inventory."""
    from app.modules.registry import registry

    if "hub" in registry.disabled:
        return
    if not isinstance(data.get("metrics"), dict):
        return
    numbers = {k: v for k, v in data["metrics"].items() if type(v) in (float, int)}
    versions = data.pop("_inventory", {})
    if not numbers and not versions:
        return
    key = (row.user_id, "trend:" + row.id)
    rec = db.get(DockRecord, key)
    if not rec:
        rec = DockRecord(user_id=key[0], key=key[1], data={})
        db.add(rec)
    comparison = rec.data.get("comparison") or {}
    prev = rec.data if rec.data.get("revision") == row.revision else {}
    series = dict(prev.get("series", {}))
    hour = str(int(now // 3600) * 3600)
    current = dict(series.get(hour, {}))
    for k, v in numbers.items():
        total, n = current.get(k, [0, 0])
        current[k] = [total + v, n + 1]
    series[hour] = current
    from ..integrations.unified import learn
    alerts=learn(db,row,series,hour,prev.get("alerts",{}))
    meter = prev.get("meter", [])
    if row.provider in ("homeassistant","shelly") and numbers:
        sample = {k:numbers[k] for k in ("power","energy","value") if k in numbers}
        if sample:
            meter=[v for v in meter if v[0]>now-31*86400 and v[0]//300!=now//300][-8927:]+[[int(now),sample]]
    old = prev.get("images")
    if old is not None and old != versions:
        for name in sorted(set(old) | set(versions)):
            if old.get(name) != versions.get(name):
                event(
                    db,
                    row.user_id,
                    "activity",
                    f"{row.config['name']} · {name} · {old.get(name, '추가')} → {versions.get(name, '제거')}",
                )
    daily=dict(prev.get("daily",{}))
    day=str(int(now//86400)*86400)
    today=dict(daily.get(day,{}))
    for key,numeric in numbers.items():
        total,n,peak=today.get(key,[0,0,numeric])
        today[key]=[total+numeric,n+1,max(peak,numeric)]
    daily[day]=today
    rec.data = {
        "daily":{t:values for t,values in daily.items() if int(t)>now-366*86400},
        "revision": row.revision,
        **({"comparison": comparison} if comparison.get("revision") == row.revision
           and comparison["at"] >= now - 31 * 86400 else {}),
        "meter":meter,
        "alerts":alerts,
        "latest":{"at":now,"values":numbers},
        "images": versions,
        "series": {k: v for k, v in series.items() if int(k) > now - 31 * 86400},
    }


@router.get("/observations")
def observations(user: User = Depends(require_user)):
    from app.modules.registry import registry

    with SessionLocal() as db:
        from app.db.models import MonitorRollup
        from app.modules.monitoring.router import bookmark_monitors

        monitored = (
            {} if "monitoring" in registry.disabled else bookmark_monitors(db, user)
        )
        by_id = {m.id: m for m in monitored.values()}
        calendar = {}
        for r in db.scalars(
            select(MonitorRollup).where(MonitorRollup.monitor_id.in_(by_id.keys()))
        ):
            if by_id[r.monitor_id].revision == r.revision:
                calendar[r.monitor_id] = r.hours
        out = {}
        samples = {}
        meters = {}
        comparisons = {}
        for s in db.scalars(
            select(ServiceIntegration).where(ServiceIntegration.user_id == user.id)
        ):
            if s.provider in registry.disabled or not s.config.get("enabled"):
                continue
            r = db.get(DockRecord, (user.id, "trend:" + s.id))
            baseline = r.data.get("comparison", {}) if r else {}
            if baseline.get("revision") == s.revision and baseline["at"] >= time.time() - 31 * 86400:
                comparisons[s.id] = {"at": baseline["at"], "before": baseline["before"]}
            if not r or r.data.get("revision") != s.revision:
                continue
            if r.data.get("meter"): meters[s.id]=r.data["meter"]
            samples[s.id] = {
                t: {field: n for field, (_, n) in fields.items()}
                for t, fields in r.data["series"].items()
                if int(t) >= time.time() - 90000
            }
            out[s.id] = [
                [int(t), {k: total / n for k, (total, n) in fields.items()}]
                for t, fields in sorted(r.data["series"].items())
            ]
        probes = {
            p.id: p.history.get("month", [])
            for p in db.scalars(select(DockProbe).where(DockProbe.user_id == user.id))
        }
        return dict(
            calendar=calendar,
            monitor_info={key: dict(interval=r.interval, history=r.history or []) for key,r in by_id.items()},
            meters=meters,
            comparisons=comparisons,
            monitors={k: m.id for k, m in monitored.items()},
            series=out,
            samples=samples,
            probes=probes,
            visits=dict(
                db.execute(
                    select(BookmarkVisit.bookmark_id, BookmarkVisit.visited_at).where(
                        BookmarkVisit.user_id == user.id
                    )
                ).all()
            ),
        )
