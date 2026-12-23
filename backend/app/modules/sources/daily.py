"""Workshop, household, activity and local weather projections."""

from datetime import datetime, timezone, timedelta
import time
from zoneinfo import ZoneInfo
from .linked import card, plain
from .operations import stamp, ref
from .transit import transit

KINDS = {"octoprint", "wger", "tandoor", "transit", "station", "lubelogger"}


def printer(c):
    data = c.get("/api/job", headers={"X-Api-Key": c.secret})
    job = data.get("job") or {}
    file = job.get("file") or {}
    title = plain(file.get("display") or file.get("name"))
    p = data.get("progress") or {}
    left = p.get("printTimeLeft")
    settings = dict(
        title=title,
        state=plain(data["state"]),
        elapsed=p.get("printTime"),
        estimated=job.get("estimatedPrintTime"),
        last=job.get("lastPrintTime"),
        length=round(
            sum(
                float((v or {}).get("length") or 0)
                for v in (job.get("filament") or {}).values()
            )
            / 1000,
            2,
        ),
        material=plain(job.get("filamentProfile") or ""),
    )
    return card(
        c,
        dict(
            job=title or settings["state"],
            progress=p.get("completion") if p.get("completion") is not None else "—",
            left=round(left / 60) if left is not None else "—",
        ),
        [settings],
    )


def inventory(c, auth):
    data = c.get("/api/v1/items", auth=auth, query=dict(page=1, pageSize=100))
    rows = []
    for item in data["items"]:
        location = item.get("location") or item.get("parent") or {}
        rows.append(
            dict(
                id=str(item.get("id") or ref(item["name"])),
                title=plain(item["name"]),
                quantity=float(item["quantity"]),
                location=plain(
                    location.get("name") if isinstance(location, dict) else location
                ),
            )
        )
    return card(
        c,
        dict(
            shortage="부품표 선택",
            items=int(data["total"]),
            quantity=sum(v["quantity"] for v in rows),
        ),
        rows,
    )


def as_day(value):
    s = str(value or "").split("T")[0]
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    return ""


def numeric(n):
    return float(str(n or 0).replace(",", "").strip())


def logbook(c, scope):
    def get(name):
        data = c.get(
            "/api/vehicle/" + name,
            headers={"x-api-key": c.secret},
            query={"vehicleId": scope},
        )
        return [{k.lower(): v for k, v in r.items()} for r in data]

    reminders = get("reminders")
    logs = []
    for kind, label in [
        ("gasrecords", "주유"),
        ("servicerecords", "정비"),
        ("repairrecords", "수리"),
        ("odometerrecords", "주행"),
    ]:
        for v in get(kind):
            logs.append(
                dict(
                    kind=label,
                    title=plain(v.get("description") or label),
                    day=as_day(v.get("date")),
                    odometer=int(numeric(v.get("odometer"))),
                    cost=numeric(v.get("cost")),
                    shop=plain(v.get("shop") or v.get("vendor") or v.get("notes")),
                )
            )
    logs.sort(key=lambda r: r["day"], reverse=True)
    mileage = max([r["odometer"] for r in logs], default=0)
    todo = []
    for v in reminders:
        if v.get("isdone") or v.get("iscompleted"):
            continue
        n = numeric(v.get("odometer") or v.get("duedistance") or v.get("dueodometer"))
        day = as_day(v.get("date") or v.get("duedate"))
        todo.append(
            dict(
                kind="예정",
                title=plain(v.get("description") or v.get("name")),
                distance=n - mileage if n and mileage else None,
                day=day if day > "1900" else "",
            )
        )
    todo.sort(
        key=lambda r: (
            r["day"] or "9999",
            r["distance"] if r["distance"] is not None else 1e20,
        )
    )
    head = todo[0] if todo else {}
    return card(
        c,
        dict(
            next=head.get("title") or "없음",
            distance=head.get("distance") if head.get("distance") is not None else "—",
            day=head.get("day") or "—",
        ),
        todo + logs,
    )


def workouts(c, scope):
    def get(path, params=None):
        return c.get("/api/v2/" + path + "/", query=params, auth="Token " + c.secret)

    today = datetime.now(timezone.utc).date()
    sequence = get(f"routine/{scope}/date-sequence-display")
    nxt = next(
        (v for v in sequence if v["date"] >= today.isoformat() and v.get("slots")), None
    )
    logs = get("workoutlog", dict(routine=scope, limit=80, ordering="-date"))["results"]
    rows = [
        dict(
            kind="log",
            day=v["date"][:10],
            exercise=str(v["exercise"]),
            reps=v.get("repetitions"),
            weight=v.get("weight"),
            unit=v.get("weight_unit"),
        )
        for v in logs
        if str(v.get("routine") or scope) == scope
    ]
    ids = [int(id) for slot in (nxt or {}).get("slots", []) for id in slot["exercises"]]
    info = {}
    for i in list(dict.fromkeys([*ids, *(int(v["exercise"]) for v in rows)]))[:8]:
        data = get("exerciseinfo/" + str(i))
        titles = data.get("translations") or []
        title = next((r["name"] for r in titles if r.get("language") == 2), None) or (
            titles[0]["name"] if titles else data.get("name")
        )
        info[str(i)] = dict(
            title=plain(title or i),
            gear=[
                plain(e["name"])
                for e in data.get("equipment", [])
                if isinstance(e, dict)
            ],
        )
    for r in rows:
        r["title"] = (
            info.get(r["exercise"], {}).get("title") or "운동 #" + r["exercise"]
        )
    plans = [
        dict(
            kind="plan",
            day=nxt["date"],
            **info.get(str(i), dict(title="운동 #" + str(i), gear=[])),
        )
        for i in ids
    ]
    return card(
        c,
        dict(
            plan=plans[0]["title"] if plans else "없음",
            last=(rows[0]["title"] + " · " + str(rows[0]["reps"] or 0) + "회")
            if rows
            else "—",
            week=sum(
                (today - timedelta(days=6)).isoformat() <= v["day"] <= today.isoformat()
                for v in rows
            ),
        ),
        plans + rows,
    )


def meals(c, scope):
    tz = ZoneInfo(scope)
    today = datetime.now(tz).date().isoformat()
    auth = "Bearer " + c.secret
    plans = c.get(
        "/api/meal-plan/", auth=auth, query=dict(from_date=today, to_date=today)
    )
    rows = []
    for plan in plans.get("results", []) if isinstance(plans, dict) else plans:
        if not plan.get("recipe") or len(rows) >= 6:
            continue
        key = int(plan["recipe"])
        recipe = c.get(f"/api/recipe/{key}/", auth=auth)
        at = stamp(plan["from_date"])
        minutes = int(recipe.get("working_time") or 0) + int(
            recipe.get("waiting_time") or 0
        )
        ingredients = []
        for step in recipe.get("steps", []):
            for v in step.get("ingredients", []):
                if not v.get("food") or v.get("is_header"):
                    continue
                ingredients.append(
                    dict(
                        title=plain(v["food"]["name"], 80),
                        unit=plain((v.get("unit") or {}).get("name"), 30),
                        amount=None
                        if v.get("no_amount")
                        else float(v.get("amount") or 0),
                    )
                )
        rows.append(
            dict(
                id=str(plan["id"]),
                title=plain(plan.get("recipe_name") or recipe["name"]),
                at=at,
                start=datetime.fromtimestamp(at - minutes * 60, tz).strftime("%H:%M"),
                servings=float(plan.get("servings") or 1),
                base=float(recipe.get("servings") or 1),
                ingredients=ingredients[:60],
            )
        )
    rows.sort(key=lambda v: v["at"])
    head = rows[0] if rows else {}
    return card(
        c,
        dict(
            recipe=head.get("title", "일정 없음"),
            start=head.get("start", "—"),
            servings=head.get("servings", 0),
        ),
        rows,
    )


def weather(c, auth):
    data = c.get("", auth=auth)
    rows = []
    for site in data.get("stations", [data])[:60]:
        t = site.get("observed") or site.get("dateTime")
        if isinstance(t, str):
            t = int(t) if t.isdigit() else stamp(t)
        temp = site.get("temperature", site.get("outTemp"))
        forecast = site.get("forecast")
        rows.append(
            dict(
                title=plain(site.get("name") or "관측소"),
                temp=float(temp) if temp is not None else None,
                at=t,
                late=not t or t < time.time() - 3600 or temp is None,
                rain=site.get("rain"),
                forecast=forecast,
                rainAt=site.get("rainAt"),
                expectedRain=site.get("expectedRain"),
            )
        )
    first = rows[0]
    diff = (
        first["temp"] - float(first["forecast"])
        if first["temp"] is not None and first["forecast"] is not None
        else "—"
    )
    return card(
        c,
        dict(
            location=first["title"],
            temp=first["temp"] if first["temp"] is not None else "—",
            gap=diff,
            late=sum(v["late"] for v in rows),
        ),
        rows,
    )


def summary(c, conf):
    auth = "Bearer " + c.secret if c.secret else None
    scope = conf.get("scope", "")
    return {
        "octoprint": lambda: printer(c),
        "lubelogger": lambda: logbook(c, scope),
        "wger": lambda: workouts(c, scope),
        "tandoor": lambda: meals(c, scope),
        "transit": lambda: transit(c, scope, auth),
        "station": lambda: weather(c, auth),
    }[conf["platform"]]()
