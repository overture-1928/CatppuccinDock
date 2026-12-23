"""Local-only reminders derived from user-owned personal documents."""

from calendar import monthrange
from collections import Counter
from datetime import date, datetime, timedelta
from hashlib import sha256
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from sqlalchemy import select
from app.api.dependencies import require_user
from app.db.models import AppDocument, DockRecord, ServiceIntegration, User
from app.db.session import SessionLocal
from ..worker import event

router = APIRouter(prefix="/api/hub/orbit/briefing")
STATE = "personal-notices"


def renewal(first, cycle, today):
    anchor = date.fromisoformat(first)
    if anchor >= today:
        return anchor

    def at(year, month):
        return date(year, month, min(anchor.day, monthrange(year, month)[1]))

    if cycle == "연간":
        result = at(today.year, anchor.month)
        return result if result >= today else at(today.year + 1, anchor.month)
    result = at(today.year, today.month)
    if result >= today:
        return result
    return at(today.year + int(today.month == 12), today.month % 12 + 1)


def document_data(db, uid):
    return dict(
        db.execute(
            select(AppDocument.app, AppDocument.records).where(
                AppDocument.user_id == uid,
                AppDocument.app.in_(["ledger", "subscriptions", "assets"]),
            )
        ).all()
    )


def short(text):
    return sha256(text.encode()).hexdigest()[:16]


def calculate(docs, today, threshold, match=False):
    month = today.isoformat()[:7]
    ledger = [r for r in docs.get("ledger", []) if r["day"].startswith(month)]
    income = spent = pending = 0
    booked = Counter(
        (r["title"], r["day"], r["amount"])
        for r in docs.get("ledger", [])
        if r["kind"] == "지출"
    )
    budgets = Counter()
    totals = Counter()
    events = []
    for r in ledger:
        amount = r["amount"]
        if r["kind"] == "예산":
            budgets[r["category"]] += amount
        elif r["kind"] == "수입":
            income += amount
        else:
            totals[r["category"]] += amount
            if r["day"] > today.isoformat():
                pending += amount
            else:
                spent += amount
    future = []
    for r in docs.get("subscriptions", []):
        if r.get("paused"):
            continue
        due = renewal(r["first"], r["cycle"], today)
        while (due - today).days <= 31:
            day = due.isoformat()
            amount = r["amount"]
            key = (r["title"], day, amount)
            gap = (due - today).days
            due = renewal(r["first"], r["cycle"], due + timedelta(days=1))
            if match and not booked[key]:
                vendor = "".join(c for c in r["title"].casefold() if c.isalnum())
                if vendor:
                    for offset in (0, -1, 1, -2, 2, -3, 3):
                        near = (
                            date.fromisoformat(day) + timedelta(days=offset)
                        ).isoformat()
                        candidate = next(
                            (
                                k
                                for k, n in booked.items()
                                if n
                                and k[1] == near
                                and k[2] == amount
                                and "".join(c for c in k[0].casefold() if c.isalnum())
                                == vendor
                            ),
                            None,
                        )
                        if candidate:
                            key = candidate
                            break
            if booked[key]:
                booked[key] -= 1
                continue
            if day.startswith(month):
                pending += amount
                totals["구독"] += amount
            future.append(
                dict(id=r["id"] + "-" + day, title=r["title"], amount=amount, day=day)
            )
            events.append(
                dict(
                    kind="bills",
                    id="bill-" + r["id"] + day,
                    days=gap,
                    label=day + " · " + r["title"] + " · " + format(amount, ",") + "원",
                )
            )
    levels = []
    for category, budget in budgets.items():
        if budget <= 0:
            continue
        total = totals[category]
        percent = round(total * 100 / budget, 1)
        levels.append(dict(name=category, limit=budget, total=total, percent=percent))
        if percent >= threshold:
            tier = "초과" if percent > 100 else "주의"
            events.append(
                dict(
                    kind="budget",
                    id=month + short(category) + tier,
                    days=0,
                    label=(category or "미분류")
                    + " 예산 "
                    + tier
                    + " · "
                    + str(percent)
                    + "%",
                )
            )
    for r in docs.get("assets", []):
        if r["quantity"] < r["minimum"]:
            events.append(
                dict(
                    kind="stock",
                    id="stock-" + r["id"],
                    days=0,
                    label=r["title"]
                    + " 재고 부족 · "
                    + str(r["quantity"])
                    + " / "
                    + str(r["minimum"]),
                )
            )
        if r.get("warranty"):
            gap = (date.fromisoformat(r["warranty"]) - today).days
            if 0 <= gap <= 31:
                events.append(
                    dict(
                        kind="warranty",
                        id="warranty-" + r["id"] + r["warranty"],
                        days=gap,
                        label=r["warranty"] + " · " + r["title"] + " 보증 만료",
                    )
                )
    return dict(
        income=income,
        spent=spent,
        pending=pending,
        available=income - spent - pending,
        levels=levels,
        future=sorted(future, key=lambda v: v["day"]),
        events=events,
    )


def deliveries(db, uid, prefs, today):
    ids = {r.server for r in prefs.parcels.values() if r.server}
    metrics = {}
    if ids:
        from app.modules.registry import registry

        for r in db.scalars(
            select(ServiceIntegration).where(
                ServiceIntegration.id.in_(ids), ServiceIntegration.user_id == uid
            )
        ):
            if (
                r.error
                or not r.config.get("enabled")
                or r.provider in registry.disabled
            ):
                continue
            data = max(
                (v for v in r.result.values() if isinstance(v, dict)),
                key=lambda v: v.get("at", 0),
                default={},
            )
            payload = data.get("data")
            if isinstance(payload, dict) and isinstance(payload.get("metrics"), dict):
                metrics[r.id] = payload["metrics"]
    states = {}
    events = []
    for k, p in prefs.parcels.items():
        values = metrics.get(p.server, {})
        status = values.get(p.metric) if p.server else p.status
        if status in (None, "unknown", "unavailable", ""):
            continue
        status = str(status)[:80]
        states[k] = dict(status=status, label=p.name + " · " + status)
        if status.replace(" ", "").lower() in ("배송완료", "delivered"):
            continue
        eta = str(values.get(p.eta_metric) or p.eta)[:10]
        if eta == today.isoformat():
            events.append(
                dict(
                    kind="parcels",
                    id="eta-" + k + eta,
                    days=0,
                    label=p.name + " · 오늘 도착 예정",
                )
            )
    return states, events


def report(db, uid, prefs, now):
    local = datetime.fromtimestamp(now, ZoneInfo(prefs.zone))
    today = local.date()
    config = prefs.briefing
    result = calculate(
        document_data(db, uid), today, config.threshold, prefs.utility.auto_bill
    )
    states, events = deliveries(db, uid, prefs, today)
    result["events"] = sorted(
        [v for v in result["events"] + events if v["days"] <= config.days],
        key=lambda v: v["days"],
    )
    return result, states, local


@router.get("")
def preview(user: User = Depends(require_user)):
    from ..workspace.desk import Desk, data
    import time

    with SessionLocal() as db:
        return report(db, user.id, Desk.model_validate(data(db, user.id)), time.time())[
            0
        ]


def check(db, uid, prefs, now):
    config = prefs.briefing
    row = db.get(DockRecord, (uid, STATE), with_for_update=True)
    if not config.kinds:
        if row:
            db.delete(row)
        return
    result, states, local = report(db, uid, prefs, now)
    if not row:
        row = DockRecord(user_id=uid, key=STATE, data={})
        db.add(row)
    saved = row.data
    if local.strftime("%H:%M") < config.after:
        if "tracking" not in saved and "parcels" in config.kinds:
            row.data = {"tracking": {k: short(v["status"]) for k, v in states.items()}}
        return
    seen = set(saved.get("sent", []))
    eligible = {
        v["id"]: v["label"] for v in result["events"] if v["kind"] in config.kinds
    }
    recent = [v for k, v in eligible.items() if k not in seen]
    current = {}
    if "parcels" in config.kinds:
        for k in prefs.parcels:
            old = saved.get("tracking", {}).get(k)
            if k in states:
                current[k] = short(states[k]["status"])
                if old and old != current[k]:
                    recent.append(states[k]["label"])
            elif old:
                current[k] = old
    if recent:
        message = "생활 알림 · " + " / ".join(recent[:5])
        if len(recent) > 5:
            message += " 외 " + str(len(recent) - 5) + "건"
        event(db, uid, "briefing", message)
    row.data = {"tracking": current, "sent": list(eligible)}
    row.at = now
