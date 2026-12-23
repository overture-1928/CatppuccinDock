"""Bounded graph execution with durable waits, opt-in triggers and resumable steps."""

import re
import hashlib
import json
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import time
from copy import deepcopy
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator
from sqlalchemy import select

from app.api.dependencies import require_mutation_header, require_user
from app.db.models import (
    DockHub,
    DockProbe,
    DockRecord,
    ServiceIntegration,
    TodayTask,
    User,
    new_id,
)
from app.db.session import SessionLocal

from ..content import assistant
from .flows import deliver, locked
from ..schemas import Key, Name, Strict
from ..worker import event

router = APIRouter(prefix="/api/hub/graphs")
write = [Depends(require_mutation_header)]


class Node(Strict):
    id: Key
    kind: Literal[
        "if",
        "repeat",
        "wait",
        "set",
        "alert",
        "incident",
        "task",
        "discord",
        "telegram",
        "ntfy",
        "ai",
        "show",
        "ask",
    ]
    text: str = Field("", max_length=350)
    key: Key = "value"
    op: Literal["gt", "lt", "eq"] = "gt"
    number: float = Field(0, ge=-1e12, le=1e12)
    next: str = Field("", max_length=48)
    no: str = Field("", max_length=48)
    x: int = Field(20, ge=0, le=1800)
    y: int = Field(20, ge=0, le=1800)
    retries: int = Field(0, ge=0, le=3)
    probe: str = Field("", max_length=48)
    respondent: str = Field("", max_length=80)
    timeout: int = Field(3600, ge=30, le=604800)
    expired: Literal["end", "yes", "no"] = "end"


class Graph(Strict):
    id: Key
    name: Name
    nodes: list[Node] = Field(min_length=1, max_length=32)
    dedupe: int = Field(0, ge=0, le=604800)
    priority: int = Field(0, ge=0, le=9)
    lane: str = Field("", max_length=48)
    cooldown: int = Field(0, ge=0, le=86400)
    calendar: str = Field("", max_length=48)
    app: str = Field("", pattern=r"^[a-zA-Z0-9_-]{0,48}$")
    change: Literal["any", "add", "edit", "remove"] = "any"
    approval: bool = Field(False, exclude_if=lambda v: not v)
    trigger: str = Field("", max_length=48)
    server: str = Field("", max_length=48)
    model: str = Field("", max_length=160)

    @model_validator(mode="after")
    def valid(self):
        if self.trigger and self.app:
            raise ValueError("choose one trigger")
        ids = {n.id for n in self.nodes}
        if len(ids) != len(self.nodes):
            raise ValueError("duplicate node")
        for n in self.nodes:
            if {n.next, n.no} - {""} - ids:
                raise ValueError("invalid edge")
            if n.kind == "wait" and not 1 <= n.number <= 86400:
                raise ValueError("delay")
            if n.kind == "repeat" and not 1 <= n.number <= 10:
                raise ValueError("loop")
        return self


class Schedule(Strict):
    name: Name
    zone: str = Field("Asia/Seoul", max_length=100)
    weekdays: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4], max_length=7)
    start: int = Field(9, ge=0, le=23)
    end: int = Field(18, ge=1, le=24)
    closed: list[date] = Field(default_factory=list, max_length=500)
    extra: list[date] = Field(default_factory=list, max_length=500)
    leave: list[tuple[date, date]] = Field(default_factory=list, max_length=60)

    @model_validator(mode="after")
    def check(self):
        try:
            ZoneInfo(self.zone)
        except (ValueError, ZoneInfoNotFoundError) as e:
            raise ValueError("zone") from e
        if (
            self.start >= self.end
            or not self.weekdays
            or set(self.weekdays) - set(range(7))
            or any(a > b for a, b in self.leave)
        ):
            raise ValueError("calendar")
        return self

    def next_at(self, ts):
        local = datetime.fromtimestamp(ts, ZoneInfo(self.zone))
        for offset in range(731):
            dt = local + timedelta(days=offset)
            day = dt.date()
            if any(a <= day <= b for a, b in self.leave):
                continue
            if day not in self.extra and (
                dt.weekday() not in self.weekdays or day in self.closed
            ):
                continue
            if offset == 0 and local.hour >= self.end:
                continue
            return max(
                ts,
                dt.replace(
                    hour=self.start, minute=0, second=0, microsecond=0
                ).timestamp(),
            )
        return None


class Config(Strict):
    revision: str = Field("", max_length=48)
    graphs: list[Graph] = Field(max_length=15)
    schedules: dict[Key, Schedule] | None = Field(None, max_length=25)
    labels: dict[Key, Name] = Field(default_factory=dict, max_length=15)


def state(db, uid):
    row = db.get(DockRecord, (uid, "graphs"), with_for_update=True)
    return row if row else locked(db, uid, "graphs")


def response(d):
    return {
        k: d.get(k, v)
        for k, v in dict(
            revision="",
            graphs=[],
            runs=[],
            signals=[],
            schedules={},
            versions=[],
            comparisons={},
            skipped=[],
            queue={},
        ).items()
    }


@router.get("")
def get(user: User = Depends(require_user)):
    with SessionLocal() as db:
        r = db.get(DockRecord, (user.id, "graphs"))
        return response(r.data if r else {})


def probe(db, uid, key):
    r = db.get(DockProbe, key) if key else None
    if not r or r.user_id != uid:
        raise HTTPException(422, "측정 규칙을 확인하세요.")
    return r


@router.put("", dependencies=write)
def save(p: Config, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = state(db, user.id)
        if p.revision != r.data.get("revision", ""):
            raise HTTPException(409, "다른 창에서 변경했습니다.")
        if len({g.id for g in p.graphs}) != len(p.graphs):
            raise HTTPException(422, "중복된 흐름입니다.")
        d = response(r.data)
        previous = [Graph.model_validate(g).model_dump() for g in d["graphs"]]
        same = [g for g in p.model_dump()["graphs"] if g in previous]
        ids = {g["id"] for g in same}
        if any(not run["done"] and run["id"] not in ids for run in d["runs"]):
            raise HTTPException(409, "실행 중인 흐름은 먼저 중지하세요.")
        calendars = (
            p.model_dump(mode="json")["schedules"]
            if p.schedules is not None
            else d["schedules"]
        )
        if any(g.calendar and g.calendar not in calendars for g in p.graphs):
            raise HTTPException(422, "흐름의 업무일 규칙을 먼저 확인하세요.")
        stamps = {}
        for g in p.graphs:
            if g.id in ids:
                stamps[g.id] = r.data.get("stamps", {}).get(g.id)
                continue
            for node in g.nodes:
                if (
                    node.kind == "ask"
                    and node.respondent
                    and not db.scalar(
                        select(User.id).where(
                            User.username == node.respondent, User.active.is_(True)
                        )
                    )
                ):
                    raise HTTPException(422, "응답 담당자 계정을 확인하세요.")
            if g.app:
                desk = db.get(DockRecord, (user.id, "forge"))
                if not desk or not any(
                    a["id"] == g.app for a in desk.data.get("apps", [])
                ):
                    raise HTTPException(422, "연결할 앱을 선택하세요.")
            for k in {g.trigger, *(n.probe for n in g.nodes)} - {""}:
                probe(db, user.id, k)
            if any(n.kind == "ai" for n in g.nodes):
                if not g.model or "servers" not in assistant.prefs(db, user.id).scopes:
                    raise HTTPException(422, "AI 모델과 서버 자료 권한을 확인하세요.")
                assistant.connect(db, user.id, g.server)
                stamps[g.id] = db.get(ServiceIntegration, g.server).revision
        versions = d["versions"][:]
        for graph in p.graphs:
            current = graph.model_dump()
            if graph.id in p.labels or graph.id not in ids:
                versions.insert(
                    0,
                    dict(
                        at=time.time(),
                        label=p.labels.get(graph.id, "자동 저장 · " + graph.name),
                        graph=current,
                    ),
                )
        for old in previous:
            if not any(v["graph"] == old for v in versions) and old["id"] not in ids:
                versions.append(
                    dict(at=time.time(), label="교체 전 · " + old["name"], graph=old)
                )
        r.data = {
            **r.data,
            **d,
            "graphs": p.model_dump()["graphs"],
            "versions": versions[:50],
            "comparisons": {k: v for k, v in d["comparisons"].items() if k in ids},
            "schedules": calendars,
            "revision": new_id(),
            "stamps": stamps,
            "edges": {k: v for k, v in r.data.get("edges", {}).items() if k in ids},
        }
        return response(r.data)


def create(d, g, value, now):
    if sum(not a["done"] for a in d["runs"]) >= 35:
        raise HTTPException(429, "실행 중인 흐름이 많습니다.")
    run = dict(
        checks={},
        observed={},
        policy=[g.trigger, g.app, g.approval, g.server, g.model, g.calendar],
        uid=new_id(),
        id=g.id,
        name=g.name,
        origin={
            "type": "app" if g.app else "probe" if g.trigger else "manual",
            "source": g.app or g.trigger,
            "change": g.change,
            "input": value,
        },
        node=g.nodes[0].id,
        at=now,
        due=now,
        done=False,
        awaiting=g.approval,
        count=0,
        variables={"value": value},
        loops={},
        trace=[],
        attempt=0,
        revision=d.get("revision", ""),
    )
    d["runs"] = (
        [run]
        + [a for a in d["runs"] if not a["done"]]
        + [a for a in d["runs"] if a["done"]][:19]
    )
    return run


def step(g, run, now, observed, action):
    n = next(i for i in g.nodes if i.id == run["node"])
    args = run["variables"]
    val = observed(n.probe) if n.probe else args.get(n.key)
    msg = (
        re.sub(
            r"\{([\w-]+)\}",
            lambda m: (
                format(args[m[1]], "g")
                if isinstance(args.get(m[1]), float)
                else str(args.get(m[1], ""))[:400]
            ),
            n.text,
        )[:1000]
        or g.name
    )
    target = n.next
    if n.kind == "if":
        if not isinstance(val, (int, float)):
            raise ValueError("no value")
        test = {"gt": val > n.number, "lt": val < n.number, "eq": val == n.number}[n.op]
        if not test:
            target = n.no
    elif n.kind == "repeat":
        k = run["loops"].get(n.id, 0)
        if k >= int(n.number):
            target = n.no
        run["loops"][n.id] = 0 if k >= int(n.number) else k + 1
    elif n.kind == "ask":
        val = run.pop("reply", 1)
        target = n.next if val >= n.number else n.no
        args[n.key] = val
    elif n.kind == "set":
        args[n.key] = n.number
    elif n.kind == "wait":
        run["due"] = now + n.number
    else:
        action(n, msg)
    run["trace"].append(
        dict(at=now, kind=n.kind, node=n.id, target=target, text=msg[:120])
    )
    if n.kind in {"set", "ask"}:
        run["trace"][-1]["change"] = {n.key: args[n.key]}
    if n.kind == "repeat":
        run["trace"][-1]["iteration"] = k
    if n.kind == "if":
        run["trace"][-1]["condition"] = dict(
            key=n.probe or n.key, value=val, op=n.op, threshold=n.number, passed=test
        )
    if n.kind == "ask":
        run["trace"][-1]["reply"] = val
    run.setdefault("checks", {})[n.id] = signature(n)
    if n.probe:
        run.setdefault("observed", {})[n.probe] = val
    run["node"] = target
    run["attempt"] = 0
    run["count"] += 1
    if not target or run["count"] >= 64:
        run["done"] = True
        if target:
            run["error"] = "64단계 제한"


def signature(node):
    data = node.model_dump(exclude={"x", "y", "retries"})
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def dry(g, value, at, variables, reply=1, details=False):
    run = create({"runs": []}, g, value, at)
    actions = []
    while not run["done"]:
        try:
            run["reply"] = reply
            step(
                g,
                run,
                run["due"],
                lambda k: variables.get(k),
                lambda node, msg: actions.append(dict(kind=node.kind, text=msg[:120])),
            )
            if details:
                run["trace"][-1]["variables"] = dict(run["variables"])
        except ValueError:
            run["error"] = "관측값 없음"
            break
    return dict(actions=actions, trace=run["trace"], error=run.get("error"))


def enqueue(db, uid, d, g, value, now, identity="", channel=""):
    if g.dedupe:
        tag = identity or str(value)
        key = hashlib.sha256((g.id + "\0" + tag).encode()).hexdigest()
        seen = {k: v for k, v in d.get("seen", {}).items() if v > now}
        if key in seen:
            d["skipped"] = [
                dict(
                    name=g.name,
                    at=now,
                    event=tag[:120],
                    channel=channel,
                    until=seen[key],
                ),
                *d.get("skipped", []),
            ][:80]
            return None
        if len(seen) >= 1000:
            raise HTTPException(
                429, "중복 방지 기록이 가득 찼습니다. 만료 후 다시 시도하세요."
            )
        d["seen"] = {**seen, key: now + g.dedupe}
    active = create(d, g, value, now)
    active["origin"].update(event=identity[:120], channel=channel)
    compare = d.get("comparisons", {}).get(g.id)
    if compare:
        alternative = Graph.model_validate(compare["candidate"])
        values = {}
        for node in g.nodes + alternative.nodes:
            if node.probe:
                r = db.get(DockProbe, node.probe)
                if r and r.user_id == uid:
                    values[node.probe] = r.state.get("value")

        def evaluate(graph):
            trial = dry(graph, value, now, values)
            return dict(
                actions=trial["actions"][:20],
                error=trial["error"],
                path=[t["node"] for t in trial["trace"]],
            )

        before, after = evaluate(g), evaluate(alternative)
        compare["history"] = [
            dict(
                at=now,
                input=value,
                before=before,
                after=after,
                different=before != after,
            ),
            *compare["history"],
        ][:60]
    return active


def ordered(d, graphs, now):
    # An execution can wait without blocking a different server's queue.
    candidates = sorted(
        (r for r in d.get("runs", []) if not r["done"] and r["id"] in graphs),
        key=lambda r: (-graphs[r["id"]].priority, r["at"]),
    )
    slots = {k: v for k, v in d.get("slots", {}).items() if v > now}
    ready = []
    claimed = set()
    queue = {}
    for r in candidates:
        if r.get("awaiting") or r.get("paused"):
            continue
        if r.get("question"):
            if r["question"]["until"] > now:
                continue
            r.pop("question")
            node = next(n for n in graphs[r["id"]].nodes if n.id == r["node"])
            target = {"yes": node.next, "no": node.no, "end": ""}[node.expired]
            r["trace"].append(
                dict(
                    at=now,
                    kind="ask",
                    node=node.id,
                    text="응답 시간 만료",
                    target=target,
                )
            )
            r["count"] += 1
            r.setdefault("checks", {})[node.id] = signature(node)
            r.update(node=target, done=not target or r["count"] >= 64)
            if r["done"]:
                continue
        if r["due"] > now:
            queue[r["uid"]] = dict(reason="대기 시간", at=r["due"])
            continue
        graph = graphs[r["id"]]
        if graph.calendar:
            schedule = d.get("schedules", {}).get(graph.calendar)
            wake = Schedule.model_validate(schedule).next_at(now) if schedule else None
            if not wake or wake > now:
                queue[r["uid"]] = dict(reason="업무일 대기", at=wake)
                continue
        lane = graph.lane or graph.server
        if lane and (lane in claimed or slots.get(lane, 0) > now):
            queue[r["uid"]] = dict(
                reason="같은 서버의 선행 작업", at=slots.get(lane, now + 5)
            )
            continue
        if len(ready) >= 5:
            queue[r["uid"]] = dict(reason="한 번에 5건까지 처리", at=now + 10)
            continue
        if lane:
            claimed.add(lane)
            if graph.cooldown:
                slots[lane] = now + graph.cooldown
        ready.append(r)
    d.update(slots=slots, queue=queue)
    return ready


def process(uid, now):
    with SessionLocal.begin() as db:
        r = state(db, uid)
        user = db.get(User, uid)
        if not user or not user.active:
            return
        d = deepcopy(r.data)
        ledger=db.get(DockRecord,(uid,"wave:limits-ledger"))
        limits=ledger.data if ledger else {}
        graphs = {
            g.id: g for g in (Graph.model_validate(v) for v in d.get("graphs", []))
        }

        def observe(k):
            return probe(db, uid, k).state.get("value")

        for g in graphs.values():
            if not g.trigger:
                continue
            t = db.get(DockProbe, g.trigger)
            if not t or t.user_id != uid or t.state.get("invalid"):
                continue
            active = t.state.get("active", False) and not t.state.get("muted", False)
            if active and not d["edges"].get(g.id):
                if sum(not a["done"] for a in d["runs"]) >= 35:
                    continue
                enqueue(db, uid, d, g, t.state.get("value"), now, channel="측정 규칙")
            d["edges"][g.id] = active
        for run in ordered(d, graphs, now):
            if (
                run.get("awaiting")
                or run["done"]
                or run["due"] > now
                or run.get("paused")
            ):
                continue
            g = graphs[run["id"]]

            def act(n, msg):
                if n.kind == "task":
                    db.add(TodayTask(user_id=uid, name=msg[:160], important=True))
                elif n.kind == "show":
                    d["signals"] = [dict(key=n.text, at=now, run=run["uid"])] + d[
                        "signals"
                    ][:9]
                elif n.kind in ("discord", "telegram", "ntfy"):
                    rec = (
                        db.get(DockHub, uid)
                        if n.kind == "discord"
                        else db.get(DockRecord, (uid, "channel-" + n.kind))
                    )
                    address = (
                        (rec.webhook if n.kind == "discord" else rec.secret)
                        if rec
                        else None
                    )
                    if not address:
                        raise ValueError()
                    from .digest import defer

                    if not defer(db, uid, "automation", msg, n.kind, address):
                        from .delivery import record

                        try:
                            deliver(n.kind, address, msg)
                        except Exception:
                            if run["attempt"] < n.retries or not record(
                                db, uid, n.kind, msg, failed=True
                            ):
                                raise
                            run["fallback"] = n.kind
                        else:
                            record(db, uid, n.kind, msg)
                elif n.kind == "ai":
                    stamp = d["stamps"].get(g.id)
                    if not stamp:
                        raise ValueError()
                    answer = assistant.answer(
                        assistant.Chat(
                            server=g.server, model=g.model, question=msg, thread=g.id
                        ),
                        user,
                        expected_revision=stamp,
                    )
                    run["variables"]["answer"] = answer["text"][:800]
                    event(db, uid, "briefing", answer["text"])
                else:
                    event(db, uid, "alarm" if n.kind == "incident" else "briefing", msg)

            for _ in range(8):
                n = next(i for i in g.nodes if i.id == run["node"])
                started=time.monotonic()
                cost=run.setdefault("cost",{"calls":0,"ai":0,"seconds":0})
                call=n.kind in ("ai","telegram","discord","ntfy")
                if cost["seconds"]>=limits.get("seconds",120) or (call and cost["calls"]>=limits.get("calls",30)) or (n.kind=="ai" and cost["ai"]>=limits.get("ai",5)):
                    run.update(done=True,error="자동화 예산 초과")
                    event(db,uid,"warning",g.name+" · 자동화 예산 초과")
                    break
                cost["calls"]+=int(call)
                cost["ai"]+=int(n.kind=="ai")
                try:
                    if n.kind == "ask" and "reply" not in run:
                        who = (
                            user
                            if not n.respondent
                            else db.scalar(
                                select(User).where(
                                    User.username == n.respondent, User.active.is_(True)
                                )
                            )
                        )
                        if not who:
                            raise ValueError("담당자 확인")
                        run["question"] = dict(
                            user=who.id,
                            username=who.username,
                            prompt=n.text or g.name,
                            until=now + n.timeout,
                            threshold=n.number,
                            token=new_id(),
                        )
                        break
                    step(g, run, now, observe, act)
                    if run.get("debug") and not run["done"]:
                        run["paused"] = True
                        break
                except Exception:
                    run["attempt"] += 1
                    run["trace"].append(
                        dict(
                            at=now,
                            node=n.id,
                            kind=n.kind,
                            text="실행 실패 " + str(run["attempt"]),
                        )
                    )
                    if run["attempt"] > n.retries:
                        run.update(
                            done=True, error="연결, 자료 또는 조건을 확인하세요."
                        )
                        event(db, uid, "warning", g.name + " · 자동화 실패")
                    else:
                        run["due"] = now + 30 * run["attempt"]
                    break
                finally:
                    cost["seconds"]+=time.monotonic()-started
                if (
                    run["done"]
                    or run["due"] > now
                    or n.kind
                    in (
                        "ai",
                        "discord",
                        "telegram",
                        "ntfy",
                        "task",
                        "incident",
                        "alert",
                    )
                ):
                    break
        if d != r.data:
            r.data = d


class Start(Strict):
    revision: Key
    value: float = Field(0, ge=-1e12, le=1e12)
    stop: bool = False
    debug: bool = False
    event_id: str = Field("", max_length=120)
    channel: str = Field("직접 실행", max_length=64)
    command: Literal["", "step", "continue", "retry", "pause"] = ""
    index: int = Field(0, ge=0, le=64)


@router.post("/{key}", dependencies=write)
def run(key: Key, p: Start, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = state(db, user.id)
        d = deepcopy(r.data)
        if p.revision != d.get("revision"):
            raise HTTPException(409, "흐름을 다시 확인하세요.")
        if p.command:
            a = next((v for v in d["runs"] if v["uid"] == key), None)
            if not a or a["count"] != p.index:
                raise HTTPException(409, "실행 단계가 변경되었습니다.")
            if a.get("revision") != p.revision:
                graph = next(
                    (
                        Graph.model_validate(v)
                        for v in d["graphs"]
                        if v["id"] == a["id"]
                    ),
                    None,
                )
                if not graph:
                    raise HTTPException(409, "흐름을 확인하세요.")
                signatures = {n.id: signature(n) for n in graph.nodes}
                compatible = (
                    p.command == "retry"
                    and "checks" in a
                    and not graph.approval
                    and a["node"] in signatures
                    and a.get("policy")
                    == [
                        graph.trigger,
                        graph.app,
                        graph.approval,
                        graph.server,
                        graph.model,
                        graph.calendar,
                    ]
                    and all(signatures.get(k) == v for k, v in a["checks"].items())
                )
                if compatible or not a["done"]:
                    a["revision"] = p.revision
                else:
                    raise HTTPException(
                        409, "이미 완료한 단계나 실행 조건이 바뀌어 이어갈 수 없습니다."
                    )
            if a.get("question"):
                raise HTTPException(409, "실행 단계 또는 흐름이 변경되었습니다.")
            if p.command == "retry":
                if (
                    not a.get("done")
                    or not a.get("error")
                    or a["count"] >= 64
                    or not a["attempt"]
                    or sum(not v["done"] for v in d["runs"]) >= 35
                    or a.get("error") == "직접 중지"
                ):
                    raise HTTPException(409, "재시도 가능한 실패 단계가 없습니다.")
                a.update(done=False, attempt=0, due=time.time())
                a.pop("error", None)
            elif a["done"] or (
                p.command in ("step", "continue") and not a.get("paused")
            ):
                raise HTTPException(409, "단계 상태를 다시 확인하세요.")
            a.update(debug=p.command in ("step", "retry"), paused=p.command == "pause")
        elif p.stop:
            for a in d["runs"]:
                if a["uid"] == key:
                    a.update(done=True, error="직접 중지")
        else:
            g = next((g for g in d["graphs"] if g["id"] == key), None)
            if not g:
                raise HTTPException(404, "흐름을 선택하세요.")
            a = enqueue(
                db,
                user.id,
                d,
                Graph.model_validate(g),
                p.value,
                time.time(),
                p.event_id,
                p.channel,
            )
            if a:
                a["origin"]["type"] = "debug" if p.debug else "manual"
            if a and p.debug:
                a.update(debug=True, paused=True)
        r.data = d
    if not p.stop:
        process(user.id, time.time())
    return get(user)


class Trial(Strict):
    graph: Graph
    value: float = Field(0, ge=-1e12, le=1e12)
    history: str = Field("", max_length=48)
    run: str = Field("", max_length=48)
    answer: float = Field(1, ge=-1e12, le=1e12)


@router.post("/test/preview", dependencies=write)
def simulate(p: Trial, user: User = Depends(require_user)):
    samples = [(0, p.value)]
    with SessionLocal() as db:
        if p.run:
            r = db.get(DockRecord, (user.id, "graphs"))
            saved = (
                next(
                    (
                        v
                        for v in r.data.get("runs", [])
                        if v["uid"] == p.run and v["id"] == p.graph.id
                    ),
                    None,
                )
                if r
                else None
            )
            if not saved:
                raise HTTPException(404, "실행 기록이 없습니다.")
            value = saved.get("origin", {}).get("input", 0)
            return [
                dict(
                    at=saved["at"],
                    value=value,
                    **dry(
                        p.graph,
                        value,
                        saved["at"],
                        saved.get("observed", {}),
                        p.answer,
                        True,
                    ),
                )
            ]
        if p.history:
            samples = [
                (t, s / n)
                for t, s, n, _ in probe(db, user.id, p.history).history.get("day", [])
                if n
            ]
        series = {
            k: {
                t: s / n
                for t, s, n, _ in probe(db, user.id, k).history.get("day", [])
                if n
            }
            for k in {i.probe for i in p.graph.nodes if i.probe}
        }
    result = []
    for ts, v in samples:
        run = create({"runs": []}, p.graph, v, ts)
        if not p.history:
            return [
                dict(
                    at=ts,
                    value=v,
                    **dry(p.graph, v, ts, dict.fromkeys(series, v), p.answer, True),
                )
            ]
        while not run["done"]:
            try:
                step(
                    p.graph,
                    run,
                    run["due"],
                    lambda k: series[k].get(ts) if ts else v,
                    lambda *_: None,
                )
            except ValueError:
                run["error"] = "값 없음"
                break
        result.append(dict(at=ts, value=v, trace=run["trace"], error=run.get("error")))
    return result


def tick():
    with SessionLocal() as db:
        ids = [
            uid
            for uid, data in db.execute(
                select(DockRecord.user_id, DockRecord.data).where(
                    DockRecord.key == "graphs"
                )
            )
            if any(g.get("trigger") for g in data.get("graphs", []))
            or any(not r["done"] for r in data.get("runs", []))
        ]
    for uid in ids:
        process(uid, time.time())


class Compare(Strict):
    revision: Key
    candidate: Graph | None = None


@router.put("/compare/{key}", dependencies=write)
def compare(key: Key, p: Compare, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = state(db, user.id)
        if r.data.get("revision") != p.revision:
            raise HTTPException(409, "흐름을 다시 불러오세요.")
        if key not in {g["id"] for g in r.data["graphs"]}:
            raise HTTPException(404, "저장된 흐름이 없습니다.")
        values = dict(r.data.get("comparisons", {}))
        if p.candidate:
            if p.candidate.id != key:
                raise HTTPException(422, "비교할 흐름을 확인하세요.")
            for source in {n.probe for n in p.candidate.nodes if n.probe}:
                probe(db, user.id, source)
            values[key] = dict(
                candidate=p.candidate.model_dump(), history=[], at=time.time()
            )
        else:
            values.pop(key, None)
        r.data = {**r.data, "comparisons": values}
        return response(r.data)


class PreviewDays(Strict):
    calendar: Schedule


@router.post("/schedule/next", dependencies=write)
def days(p: PreviewDays, user: User = Depends(require_user)):
    output = []
    at = time.time()
    for _ in range(8):
        wake = p.calendar.next_at(at)
        if wake is None:
            break
        output.append(wake)
        at = (
            datetime.fromtimestamp(wake, ZoneInfo(p.calendar.zone)).replace(
                hour=0, minute=0, second=0, microsecond=0
            )
            + timedelta(days=1)
        ).timestamp()
    return dict(times=output)


@router.get("/answers/pending")
def pending(user: User = Depends(require_user)):
    now = time.time()
    rows = []
    with SessionLocal() as db:
        for owner, record in db.execute(
            select(User, DockRecord)
            .join(DockRecord)
            .where(User.active.is_(True), DockRecord.key == "graphs")
            .execution_options(yield_per=10)
        ):
            for run in record.data.get("runs", []):
                q = run.get("question")
                if not run["done"] and q and q["user"] == user.id and now < q["until"]:
                    rows.append(
                        dict(owner=owner.id, sender=owner.username, run=run["uid"], **q)
                    )
    return rows


class Input(Strict):
    owner: int
    run: Key
    token: Key
    value: float = Field(ge=-1e12, le=1e12)


@router.post("/answers/reply", dependencies=write)
def answer(p: Input, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        r = db.get(DockRecord, (p.owner, "graphs"), with_for_update=True)
        data = deepcopy(r.data) if r else {}
        run = next((v for v in data.get("runs", []) if v["uid"] == p.run), None)
        q = run.get("question") if run else None
        if (
            not q
            or q["user"] != user.id
            or q["token"] != p.token
            or run["done"]
            or q["until"] <= time.time()
        ):
            raise HTTPException(409, "응답 권한이나 남은 시간을 확인하세요.")
        run.pop("question")
        run["reply"] = p.value
        run["responded_by"] = user.username
        r.data = data
    process(p.owner, time.time())
    return {"ok": True}
