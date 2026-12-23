"""Account-scoped dock rules, timed reminders and personal planning."""

from calendar import monthrange
from datetime import date, datetime, timedelta
import time
from typing import Literal
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, HttpUrl, model_validator
from sqlalchemy import select

from app.api.dependencies import require_mutation_header, require_user
from app.db.models import (
    Bookmark,
    BookmarkVisit,
    DockEvent,
    DockRecord,
    TodayTask,
    User,
    new_id,
)
from app.db.session import SessionLocal
from app.modules.personal.records import Hour
from app.services.library import resolve_shared
from .pulse_types import Utility
from .orbit_types import Orbit
from ..schemas import Key, Name, Strict
from ..automation.flows import locked
from ..worker import event

router = APIRouter(prefix="/api/hub/desk")
write = [Depends(require_mutation_header)]
STATE = "desk"
LOG = "desk-completions"


class Category(Strict):
    name: Name
    tag: str = Field("", max_length=80)
    term: str = Field("", max_length=100)
    visits: int = Field(0, ge=0, le=10000000)
    state: Literal["all", "up", "down", "unknown"] = "all"
    favorite: bool = False


class Shortcut(Strict):
    name: Name
    url: HttpUrl = Field(max_length=2048)
    until: int = Field(gt=0, le=253402300799)

    @model_validator(mode="after")
    def safe_url(self):
        if self.url.username is not None or self.url.password is not None:
            raise ValueError("credentials not allowed")
        return self


class Reminder(Strict):
    at: int = Field(gt=0, le=253402300799)
    label: Name
    bookmark: Key | None = None


class Plan(Strict):
    after: list[Key] = Field(default_factory=list, max_length=20)
    cycle: Literal["once", "week", "month", "after"] = "once"
    every: int = Field(1, ge=1, le=365)
    weekday: int = Field(0, ge=0, le=6)
    monthday: int = Field(1, ge=1, le=31)


class Meeting(Strict):
    links: list[Key] = Field(default_factory=list, max_length=40)
    tasks: list[Key] = Field(default_factory=list, max_length=40)
    documents: list[Key] = Field(default_factory=list, max_length=40)
    notes: str = Field("", max_length=4000)


class Power(Strict):
    watts: float = Field(ge=0, le=100000)
    hours: float = Field(ge=0, le=24)
    rate: float = Field(ge=0, le=100000)
    field: str = Field("", max_length=100)


class Marker(Strict):
    end: int | None = Field(None, gt=0, le=253402300799)
    at: int = Field(gt=0, le=253402300799)
    server: Key
    label: Name
    kind: Literal["배포", "재시작", "설정", "장애", "기타"]

    @model_validator(mode="after")
    def ordered(self):
        if self.end and self.end < self.at:
            raise ValueError("기간을 확인하세요.")
        return self


class PlaylistItem(Strict):
    id: str = Field(
        pattern="^([a-zA-Z0-9_-]{11}|(?:jf|koel):[a-zA-Z0-9_-]{1,48}:[0-9a-fA-F-]{1,40})$"
    )
    title: str = Field(min_length=1, max_length=240)
    artist: str = Field("", max_length=160)


class Mix(Strict):
    name: Name
    start: Hour
    end: Hour
    tab: str = Field("", max_length=48)
    tracks: list[PlaylistItem] = Field(min_length=1, max_length=100)


class Desk(Orbit):
    utility: Utility = Field(default_factory=Utility)
    revision: str = Field("", max_length=48)
    zone: str = Field("Asia/Seoul", max_length=80)
    groups: dict[Key, Category] = Field(default_factory=dict, max_length=30)
    links: dict[Key, Shortcut] = Field(default_factory=dict, max_length=60)
    reminders: dict[Key, Reminder] = Field(default_factory=dict, max_length=150)
    plans: dict[Key, Plan] = Field(default_factory=dict, max_length=200)
    meetings: dict[Key, Meeting] = Field(default_factory=dict, max_length=150)
    power: dict[Key, Power] = Field(default_factory=dict, max_length=100)
    marks: dict[Key, Marker] = Field(default_factory=dict, max_length=250)
    mixes: dict[Key, Mix] = Field(default_factory=dict, max_length=20)
    sync: dict[Key, Name] = Field(default_factory=dict, max_length=120)
    bundle: bool = False

    @model_validator(mode="after")
    def check(self):
        try:
            ZoneInfo(self.zone)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("invalid zone") from None
        seen = set()

        def visit(k, stack):
            if k in stack:
                raise ValueError("cyclic dependency")
            if k in seen or k not in self.plans:
                return
            for parent in self.plans[k].after:
                visit(parent, stack | {k})
            seen.add(k)

        for key in self.plans:
            visit(key, set())
        return self


def data(db, uid, key=STATE):
    row = db.get(DockRecord, (uid, key))
    return row.data if row else {}


def active():
    from app.modules.registry import registry

    return "hub" not in registry.disabled


def record_open(db, uid, key, now):
    if not active():
        return
    row = locked(db, uid, "desk-visits")
    items = [v for v in row.data.get("items", []) if v[1] >= now - 604800]
    row.data = {"items": [*items[-1999:], [key, int(now)]]}
    row.at = now + 604800


def clear_opens(db, uid, ids=None):
    row = db.get(DockRecord, (uid, "desk-visits"), with_for_update=True)
    if not row:
        return
    if ids is not None:
        remaining = [v for v in row.data.get("items", []) if v[0] not in ids]
        if remaining:
            row.data = {"items": remaining}
            return
    db.delete(row)


def persist(row, prefs):
    prefs.revision = new_id()
    row.data = prefs.model_dump(mode="json")
    schedule(row, prefs, time.time() + 120)


def schedule(row, prefs, check_at):
    row.at = min(
        [v.at for v in prefs.reminders.values()]
        + [v.until for v in prefs.links.values()]
        + [check_at if prefs.briefing.kinds else 253402300799]
    )


@router.get("")
def load(user: User = Depends(require_user)):
    with SessionLocal() as db:
        now = time.time()
        prefs = Desk.model_validate(data(db, user.id))
        prefs.links = {k: v for k, v in prefs.links.items() if v.until > now}
        visits = db.scalars(
            select(BookmarkVisit).where(BookmarkVisit.user_id == user.id)
        )
        events = db.scalars(
            select(DockEvent)
            .where(
                DockEvent.user_id == user.id,
                DockEvent.kind.in_(["alarm", "recovery", "activity"]),
                DockEvent.recipient == "",
                DockEvent.at >= now - 8 * 86400,
            )
            .order_by(DockEvent.at.desc())
            .limit(500)
        )
        return dict(
            prefs=prefs,
            visits={v.bookmark_id: [v.count, v.visited_at] for v in visits},
            opened=[
                k
                for k, at in data(db, user.id, "desk-visits").get("items", [])
                if at >= now - 604800
            ],
            completed=data(db, user.id, LOG).get("items", []),
            events=[dict(at=e.at, kind=e.kind, message=e.message) for e in events],
        )


@router.put("", dependencies=write)
def save(prefs: Desk, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, STATE)
        if row.data.get("revision", "") != prefs.revision:
            raise HTTPException(
                409,
                "다른 화면에서 설정이 바뀌었습니다. 최신 내용을 확인하고 다시 저장하세요.",
            )
        prior = row.data.get("utility", {})
        ids = (
            set(prefs.utility.activity)
            | set(prefs.utility.once)
            | set(prefs.utility.sites)
            | set(prefs.utility.local_aliases)
            | set(prefs.utility.keywords.values())
            | set(prefs.utility.ranking.values())
        )
        if ids:
            current = set(
                db.scalars(
                    select(Bookmark.id).where(
                        Bookmark.user_id == user.id, Bookmark.id.in_(ids)
                    )
                )
            )
            unknown = ids - current
            if unknown - (
                set(prior.get("activity", {}))
                | set(prior.get("once", {}))
                | set(prior.get("sites", {}))
                | set(prior.get("local_aliases", []))
                | set(prior.get("keywords", {}).values())
                | set(prior.get("ranking", {}).values())
            ):
                raise HTTPException(409, "북마크 목록이 바뀌었습니다. 다시 확인하세요.")
        linked_tasks = {
            r.task for rows in prefs.utility.activity.values() for r in rows if r.task
        }
        linked_tasks.update(r.task for r in prefs.utility.responses.values() if r.task)
        if linked_tasks:
            valid_tasks = set(
                db.scalars(select(TodayTask.id).where(TodayTask.user_id == user.id))
            )
            old_tasks = {
                r.get("task")
                for rows in prior.get("activity", {}).values()
                for r in rows
            }
            old_tasks.update(r.get("task") for r in prior.get("responses", {}).values())
            if linked_tasks - valid_tasks - old_tasks:
                raise HTTPException(409, "현재 계정의 할 일을 다시 선택하세요.")
        if prefs.plans:
            tasks = set(
                db.scalars(select(TodayTask.id).where(TodayTask.user_id == user.id))
            )
            if any(
                k not in tasks or not set(plan.after) <= tasks
                for k, plan in prefs.plans.items()
                if row.data.get("plans", {}).get(k) != plan.model_dump()
            ):
                raise HTTPException(409, "현재 목록에서 선행 작업을 다시 선택하세요.")
        for k, r in prefs.reminders.items():
            if r.bookmark and row.data.get("reminders", {}).get(k) != r.model_dump():
                link = db.get(Bookmark, r.bookmark)
                if not link or link.user_id != user.id:
                    raise HTTPException(404, "북마크를 확인하세요.")
                resolve_shared(db, link, user)
        if (
            row.data.get("briefing") != prefs.briefing.model_dump()
            or prefs.briefing.kinds
        ):
            from ..automation.briefing import check

            check(db, user.id, prefs, time.time())
        persist(row, prefs)
        return prefs


def tick():
    now = time.time()
    with SessionLocal.begin() as db:
        from sqlalchemy import delete

        db.execute(
            delete(DockRecord).where(
                DockRecord.key.in_(["desk-visits", LOG]), DockRecord.at <= now
            )
        )
        rows = db.scalars(
            select(DockRecord)
            .join(User)
            .where(User.active.is_(True), DockRecord.key == STATE, DockRecord.at <= now)
            .order_by(DockRecord.at)
            .limit(50)
            .with_for_update(skip_locked=True)
        )
        for row in rows:
            prefs = Desk.model_validate(row.data)
            before = prefs.model_dump(mode="json")
            for k, r in list(prefs.reminders.items()):
                if r.at > now:
                    continue
                del prefs.reminders[k]
                url = ""
                if r.bookmark:
                    link = db.get(Bookmark, r.bookmark)
                    if not link or link.user_id != row.user_id:
                        continue
                    try:
                        shared = resolve_shared(db, link, db.get(User, row.user_id))
                    except HTTPException:
                        continue
                    url = (shared or link).url
                    if urlsplit(url).scheme not in ("https", "http"):
                        url = ""
                event(db, row.user_id, "alarm", "알림 · " + r.label, url=url)
            prefs.links = {k: v for k, v in prefs.links.items() if v.until > now}
            if prefs.briefing.kinds:
                from ..automation.briefing import check

                check(db, row.user_id, prefs, now)
            if prefs.model_dump(mode="json") != before:
                persist(row, prefs)
            else:
                schedule(row, prefs, now + 300)


def next_due(plan, today, due):
    if plan.cycle == "after":
        return today + timedelta(days=plan.every)
    anchor = max(today, date.fromisoformat(due) if due else today)
    if plan.cycle == "week":
        return anchor + timedelta(days=(plan.weekday - anchor.weekday()) % 7 or 7)
    start = anchor.replace(day=1)
    target = start.replace(
        day=min(plan.monthday, monthrange(start.year, start.month)[1])
    )
    if target <= anchor:
        start = (start + timedelta(days=32)).replace(day=1)
        target = start.replace(
            day=min(plan.monthday, monthrange(start.year, start.month)[1])
        )
    return target


def task_changed(db, user, task, done):
    if task.done == done or not active():
        return
    row = db.get(DockRecord, (user.id, STATE), with_for_update=True)
    prefs = Desk.model_validate(row.data if row else {})
    plan = prefs.plans.get(task.id)
    if done and plan:
        tasks = {
            t.id: t
            for t in db.scalars(select(TodayTask).where(TodayTask.user_id == user.id))
        }
        if any(k not in tasks or not tasks[k].done for k in plan.after):
            raise HTTPException(409, "선행 할 일을 먼저 완료하거나 연결을 해제하세요.")
        if plan.cycle != "once":
            if len(tasks) >= 200:
                raise HTTPException(
                    409, "다음 할 일 자리가 없습니다. 완료한 항목을 먼저 정리하세요."
                )
            today = datetime.now(ZoneInfo(prefs.zone)).date()
            try:
                due = next_due(plan, today, task.due).isoformat()
            except (OverflowError, ValueError):
                raise HTTPException(422, "다음 날짜가 범위를 벗어납니다.") from None
            follow = TodayTask(
                id=new_id(),
                user_id=user.id,
                name=task.name,
                important=task.important,
                due=due,
            )
            db.add(follow)
            # Transfer series ownership once, even if the old task is reopened.
            del prefs.plans[task.id]
            prefs.plans[follow.id] = plan.model_copy(update={"after": []})
            persist(row, prefs)
    log = locked(db, user.id, LOG)
    items = [
        item
        for item in log.data.get("items", [])
        if item["id"] != task.id and item["at"] > time.time() - 35 * 86400
    ]
    if done:
        items.insert(0, dict(id=task.id, name=task.name, at=int(time.time())))
    log.data = {"items": items[:500]}
    log.at = time.time() + 35 * 86400


def remove_tasks(db, user, rows):
    row = db.get(DockRecord, (user.id, STATE), with_for_update=True)
    if not row:
        return
    prefs = Desk.model_validate(row.data)
    ids = {task.id for task in rows}
    previous = prefs.model_dump()
    for key in ids:
        prefs.plans.pop(key, None)
    for plan in prefs.plans.values():
        plan.after = [v for v in plan.after if v not in ids]
    if prefs.model_dump() != previous:
        persist(row, prefs)
        return {
            k: {"before": v, "after": row.data["plans"].get(k)}
            for k, v in previous["plans"].items()
            if row.data["plans"].get(k) != v
        }


def restore_plans(db, user, changes):
    row = locked(db, user.id, STATE)
    db.flush()
    tasks = set(db.scalars(select(TodayTask.id).where(TodayTask.user_id == user.id)))
    current = dict(row.data.get("plans", {}))
    for k, change in changes.items():
        if (
            current.get(k) != change["after"]
            or k not in tasks
            or not set(change["before"]["after"]) <= tasks
        ):
            raise HTTPException(
                409, "선행 작업이나 반복 규칙이 변경되어 복원할 수 없습니다."
            )
        current[k] = change["before"]
    try:
        persist(row, Desk.model_validate({**row.data, "plans": current}))
    except ValueError:
        raise HTTPException(409, "선행 작업을 확인하세요.") from None
