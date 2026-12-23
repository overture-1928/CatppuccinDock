"""Opt-in sampling, bounded rollups, edge-triggered alarms and recovery."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
import time

from sqlalchemy import select, delete
from fastapi import HTTPException

from app.core.security import cipher
from app.db.models import DockEvent, DockHub, DockProbe, FooterMetric, User, WidgetInstance, new_id
from app.db.session import SessionLocal
from app.integrations.readings import read
from app.integrations.store import IntegrationStore
from app.integrations.transport import Client
from app.modules.custom.formula import calculate
from app.modules.custom.module import FIELDS, TEXT_FIELDS, bind
from app.modules.sources.adapters import ADAPTERS


def event(db, uid, kind, message, **extra):
    from .automation.digest import defer
    if not extra and defer(db,uid,kind,message):
        return
    row=DockEvent(id=new_id(),user_id=uid, kind=kind, message=message[:1500], seen=kind == "activity", **extra)
    db.add(row)
    return row.id


def muted(hub, services, now):
    return bool(hub and any(
        w["start"] <= now < w["end"] and w["service"] in services | {"all"}
        for w in hub.settings.get("maintenance", [])
    ))


def connection_event(db, row, error):
    from app.modules.registry import registry
    if "hub" in registry.disabled:
        return {}
    # Keep the last announced state through maintenance so a persistent failure
    # is announced on the first check afterwards, with no orphan recovery.
    prior = row.result.get("_maintenance", {}).get("notified", bool(row.error))
    if bool(error) == prior and bool(error) == bool(row.error):
        return {}
    label = row.config["name"] + (" · 연결 실패" if error else " · 연결 복구")
    if muted(db.get(DockHub, row.user_id), {row.id}, time.time()):
        if bool(error) != bool(row.error):
            event(db, row.user_id, "activity", "점검 중 · " + label)
        return {"_maintenance": {"notified": prior}}
    if prior != bool(error):
        from app.db.models import DockRecord
        incident=db.get(DockRecord,(row.user_id,"incidents:"+row.id))
        if not incident:
            incident=DockRecord(user_id=row.user_id,key="incidents:"+row.id,data={})
            db.add(incident)
        items=list(incident.data.get("items",[]))
        now=time.time()
        if error:
            items=[dict(start=now,end=None),*items[:49]]
        elif items and not items[0]["end"]:
            items[0]={**items[0],"end":now}
        else:items=[dict(start=None,end=now),*items[:49]]
        incident.data={"items":items,"name":row.config["name"]}
        event(db, row.user_id, "alarm" if error else "recovery", label)
    return {}


def target(db, user, config):
    from app.modules.registry import registry

    row = db.get(WidgetInstance, config["widget"])
    if not row or row.user_id != user.id or not row.enabled or not registry.allowed(row.widget_type, user):
        raise HTTPException(404, "사용 중인 내 위젯을 선택하세요.")
    kind, part = row.widget_type.split(".", 1)
    field = config["field"]
    if kind == "custom":
        blocks = row.config["blocks"]
        if not field.isdecimal() or int(field) >= len(blocks):
            raise HTTPException(422, "카드 항목을 다시 선택하세요.")
        index = int(field)
        if (
            blocks[index]["kind"] in ("app", "text", "clock", "countdown")
            or blocks[index].get("field") in TEXT_FIELDS
        ):
            raise HTTPException(422, "숫자 항목을 선택하세요.")
    else:
        if kind == "monitoring":
            kind = part
        content = ""
        if kind == "prometheus":
            queries = row.config.get("metrics") or [row.config]
            if not field.isdecimal() or int(field) >= len(queries):
                raise HTTPException(422, "조회할 식을 다시 선택하세요.")
            content = queries[int(field)]["query"]
            field = "query"
        if field not in FIELDS.get(kind, ()) or field in TEXT_FIELDS:
            raise HTTPException(422, "지원하는 지표를 선택하세요.")
        blocks = [
            dict(kind=kind, server=row.integration_id or row.source_id or "", field=field, content=content)
        ]
        index = 0
    bind(db, user, {"blocks": blocks}, {}, False)
    signature = hashlib.sha256(
        json.dumps(
            [
                (
                    b["kind"],
                    b.get("server"),
                    b.get("field"),
                    b.get("content")
                    if b["kind"] in ("prometheus", "formula")
                    else b.get("amount")
                    if b["kind"] == "number"
                    else "",
                )
                for b in blocks[: index + 1]
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()
    return blocks, index, signature


def fetch_source(kind, server, content, user):
    if kind == "proxmox":
        from app.modules.proxmox.router import refresh

        result = refresh(server, user)
        if result.get("error") or not result["config"]["enabled"]:
            raise ValueError()
        data = result["data"]
        values = dict(data.get("summary") or {})
        for group, key in [("nodes", "nodes"), ("vm", "qemu"), ("lxc", "lxc")]:
            items = data["nodes"] if group == "nodes" else [i for i in data["guests"] if i["type"] == key]
            values[group] = sum(i["status"] in ("running", "online") for i in items)
            values[group + "_offline"] = len(items) - values[group]
        return values
    if kind == "status":
        from app.modules.monitoring.router import bookmark_status

        rows = list(bookmark_status(user).values())
        up = sum(r["state"] == "up" for r in rows)
        down = sum(r["state"] == "down" for r in rows)
        return dict(
            up=up,
            down=down,
            pending=len(rows) - up - down,
            total=len(rows),
            ratio=100 * up / len(rows) if rows else None,
        )
    if kind == "metric":
        with SessionLocal() as db:
            row = db.get(FooterMetric, server)
            if (
                not row
                or (row.config["audience"] != "all" and user.role != "admin")
                or not row.result.get("available")
            ):
                raise ValueError()
            return row.result
    if kind == "weather":
        from app.modules.weather.router import weather

        return asyncio.run(weather(user))
    if kind == "proxy":
        from app.modules.proxy.sync import config

        if user.role != "admin":
            raise ValueError()
        data = config(server)
        if not data["enabled"] or not data["checked_at"] or data["error"]:
            raise ValueError()
        return {k: sum(k == "changes" or c["kind"] == k for c in data["changes"]) for k in FIELDS["proxy"]}
    if kind in ADAPTERS:

        def collect(client, config, options):
            return ADAPTERS[kind](client, dict(config, platform=kind), options)
    else:
        from app.modules.adguard import module as adguard
        from app.modules.jellyfin import module as jellyfin
        from app.modules.kuma import module as kuma
        from app.modules.prometheus import module as prometheus

        collect = dict(kuma=kuma, jellyfin=jellyfin, adguard=adguard, prometheus=prometheus)[kind].collect
    options = {"queries": [content], "window": "instant"} if kind == "prometheus" else {}
    data = read(IntegrationStore(kind), user, server, None, collect, None, options=options)
    if kind == "prometheus":
        return dict(query=data["metrics"][0]["values"][-1])
    if kind == "kuma":
        rows = data["monitors"]
        rates = [r["uptime"] for r in rows if r["uptime"] is not None]
        result = {k: sum(r["status"] == k for r in rows) for k in FIELDS[kind]}
        return dict(result, total=len(rows), uptime=sum(rates) / len(rates) if rates else None)
    if kind == "jellyfin":
        return dict(data, sessions=data["playing"] + data["paused"])
    return data.get("metrics", data)


def sample(blocks, idx, user):
    cache = {}
    values = []
    for i, b in enumerate(blocks[: idx + 1]):
        kind = b["kind"]
        try:
            if kind == "number":
                value = b["amount"]
            elif kind == "formula":
                value = calculate(b["content"], values)
            elif i != idx and blocks[idx]["kind"] != "formula":
                value = None
            elif kind in FIELDS:
                key = (kind, b["server"], b.get("content", ""))
                if key not in cache:
                    cache[key] = fetch_source(*key, user)
                value = cache[key][b["field"]]
            else:
                value = None
            if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 1e100:
                value = None
        except Exception:
            value = None
        values.append(value)
    return values[idx]


def record(row, now, value):
    conf = row.config
    old = row.state
    history = dict(row.history or {})
    for period, width, count in [("day", 600, 144), ("week", 3600, 168), ("month", 21600, 120)]:
        at = int(now // width) * width
        series = [p for p in history.get(period, []) if p[0] > at - width * count]
        if not series or series[-1][0] != at:
            series.append([at, 0, 0, 0])
        t, s, n, total = series[-1]
        series[-1] = [t, s + (value or 0), n + int(value is not None), total + 1]
        history[period] = series
    row.history = history
    mode = conf["mode"]
    meets = (
        value is None
        if mode == "unavailable"
        else value >= conf["threshold"]
        if mode == "above" and value is not None
        else value <= conf["threshold"]
        if mode == "below" and value is not None
        else False
    )
    before = old.get("active", False)
    since = old.get("since") or now
    if now - old.get("at", now) > conf["interval"] * 2 + 60 and not before:
        since = now
    active = meets and (before or now - since >= conf["minutes"] * 60)
    if mode in ("above", "below") and value is None and before:
        active = True  # A failed request is not a recovery.
    row.state = dict(at=now, value=value, since=since if meets else None, active=active)
    if active != before:
        return "alarm" if active else "recovery"


def notify(encrypted, text):
    url = cipher().decrypt(encrypted.encode()).decode()
    data = json.dumps({"content": text, "allowed_mentions": {"parse": []}}).encode()
    Client({"base_url": url, "allow_private": False}, "").exchange(
        "", headers={"Content-Type": "application/json"}, body=data, mode="empty"
    )


def run_one(key):
    with SessionLocal.begin() as db:
        row = db.scalar(select(DockProbe).where(DockProbe.id == key).with_for_update())
        if not row or row.next_check > time.time():
            return
        user = db.get(User, row.user_id)
        if not user or not user.active:
            row.next_check = time.time() + 600
            return
        row.next_check = time.time() + 120
        row.lease = lease = new_id()
        conf = row.config
        try:
            blocks, index, signature = target(db, user, conf)
            valid = signature == conf["signature"]
        except HTTPException:
            valid = False
    value = sample(blocks, index, user) if valid else None
    hook = None
    with SessionLocal.begin() as db:
        row = db.scalar(select(DockProbe).where(DockProbe.id == key).with_for_update())
        if not row or row.lease != lease:
            return
        now = time.time()
        row.lease = ""
        row.next_check = now + conf["interval"]
        if not valid:
            if not row.state.get("invalid"):
                event(
                    db,
                    user.id,
                    "warning",
                    conf["name"] + " · 원본 지표가 변경됐습니다. 규칙을 다시 등록하세요.",
                )
            row.state = {"invalid": True, "at": now}
            return
        was_notified = row.state.get("notified", row.state.get("active", False))
        record(row, now, value)
        if value is not None:
            from .personal.personal import observe_price
            observe_price(db,row.user_id,row.id,now,value)
        hub = db.get(DockHub, user.id)
        paused = muted(hub, {b.get("server") for b in (blocks[:index + 1] if blocks[index]["kind"]=="formula" else [blocks[index]])}, now)
        active = row.state["active"]
        row.state = {**row.state, "notified": was_notified if paused else active, "muted": paused}
        if not paused and active != was_notified:
            change = "alarm" if active else "recovery"
            text = conf["name"] + (" · 조건 충족" if change == "alarm" else " · 정상 복귀")
            if value is not None:
                text += " · " + str(round(value, 3))
            notice = event(db, user.id, change, text)
            if hub and conf["discord"]:
                from .automation.digest import defer
                if hub.webhook and not defer(db,user.id,change,text,"discord",hub.webhook):
                    hook = hub.webhook
    if hook:
        from .automation.delivery import record as receipt
        try:
            notify(hook, text)
            failed=False
        except Exception:
            failed=True
        with SessionLocal.begin() as db:
            if not receipt(db,user.id,"discord",text,notice,failed) and failed:
                event(db, user.id, "warning", "Discord 전송 실패 · " + conf["name"])


def run_due():
    with SessionLocal.begin() as db:
        now = time.time()
        # Per-account policies are applied by plus.tick, including indefinite retention.
        from app.db.models import DockRecord
        configured = select(DockRecord.user_id).where(DockRecord.key=="plus")
        db.execute(delete(DockEvent).where(DockEvent.at < now - 30 * 86400,DockEvent.user_id.not_in(configured)))
        keys = list(
            db.scalars(
                select(DockProbe.id)
                .where(DockProbe.next_check <= now)
                .order_by(DockProbe.next_check)
                .limit(24)
            )
        )
    if keys:
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(run_one, keys))


def log_activity(uid, path, method):
    # Store action labels only. Never record request bodies, URLs or credentials.
    parts = path.split("/")
    labels = {
        "bookmarks": "북마크",
        "categories": "카테고리",
        "reorder": "정렬",
        "tabs": "탭",
        "today": "할 일과 나중에 보기",
        "bookmark-tools": "북마크",
        "dashboard": "위젯 배치",
        "integrations": "서비스 연결",
        "workspace": "앱 기록",
        "footer": "하단바",
        "backups": "백업",
    }
    if (
        len(parts) < 3
        or parts[2] not in labels
        or parts[-1] in ("refresh", "evaluate", "preview", "check", "import-preview")
    ):
        return
    if parts[2] == "integrations" and len(parts) > 5:
        return
    if parts[2] == "dashboard" and method != "PUT":
        return
    try:
        with SessionLocal.begin() as db:
            action = {
                "visit": " 열기",
                "export": " 내보내기",
                "import": " 가져오기",
                "bulk": " 일괄 수정",
            }.get(parts[-1])
            event(
                db,
                uid,
                "activity",
                labels[parts[2]] + (action or (" 삭제" if method == "DELETE" else " 저장")),
            )
            if parts[2] == "backups":
                event(db, uid, "backup", "백업" + (action or "") + " 완료")
    except Exception:
        pass
