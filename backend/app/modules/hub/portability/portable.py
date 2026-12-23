"""Reference-aware import for the personal desk, separate from credentials and history."""

from fastapi import HTTPException
from pydantic import Field, ValidationError
from sqlalchemy import select

from app.db.models import Bookmark, Tab, TodayTask, WidgetInstance, DockRecord
from ..workspace import desk
from ..schemas import Key, Strict


class Personal(Strict):
    prefs: desk.Desk
    tabs: list[Key] = Field(max_length=100)
    tasks: list[Key] = Field(max_length=200)
    links: list[Key] = Field(max_length=10000)


def include(db, uid, document, data, links):
    row = db.get(DockRecord, (uid, desk.STATE))
    if row and row.data:
        document["workspace"]["bundle"]["personal"] = Personal(
            prefs=row.data,
            tabs=[
                t["id"]
                for t in sorted(data["tabs"], key=lambda t: (t["position"], t["id"]))
            ],
            tasks=[
                t["id"]
                for t in sorted(
                    data.get("tasks", []), key=lambda t: (-t["created_at"], t["id"])
                )
            ],
            links=links,
        ).model_dump(mode="json")


def rebind(old, tasks, links, tabs, widgets):
    d = desk.Desk.model_validate(old).model_dump(mode="json")

    def mapped(ids, index):
        return [index[i] for i in ids if i in index]

    d["plans"] = {
        tasks[k]: dict(v, after=mapped(v["after"], tasks))
        for k, v in d["plans"].items()
        if k in tasks
    }
    for meeting in d["meetings"].values():
        meeting.update(
            tasks=mapped(meeting["tasks"], tasks), links=mapped(meeting["links"], links)
        )
    for r in d["reminders"].values():
        r["bookmark"] = links.get(r["bookmark"])
    for mix in d["mixes"].values():
        mix["tab"] = tabs.get(mix["tab"], "")

    def mapped_node(n):
        table = {"n": widgets, "b": links, "a": links}.get(n[0])
        if table is None:
            return n
        return n[0] + table[n[1:]] if n[1:] in table else ""

    d["edges"] = {
        k: dict(v, left=a, right=b)
        for k, v in d["edges"].items()
        if (a := mapped_node(v["left"])) and (b := mapped_node(v["right"]))
    }
    d["meters"] = {widgets.get(k, k): v for k, v in d["meters"].items()}
    d["sync"] = {widgets[k]: v for k, v in d["sync"].items() if k in widgets}
    u = d["utility"]
    u["sites"] = {links[k]: v for k, v in u["sites"].items() if k in links}
    # Notification ids are specific to the account and delivery session.
    u["responses"] = {}
    u["once"] = {links[k]: v for k, v in u["once"].items() if k in links}
    u["activity"] = {
        links[k]: [
            dict(r, task=tasks.get(r["task"]))
            for r in v
            if r["task"] in tasks or r["note"] or r["destination"]
        ]
        for k, v in u["activity"].items()
        if k in links
    }
    u["local_aliases"] = mapped(u["local_aliases"], links)
    for field in ("ranking", "keywords"):
        u[field] = {k: links[v] for k, v in u[field].items() if v in links}
    u["bus"] = {widgets[k]: v for k, v in u["bus"].items() if k in widgets}
    u["hotkeys"] = [
        dict(h, target=widgets[h["target"]]) if h["action"] == "widget" else h
        for h in u["hotkeys"]
        if h["action"] != "widget" or h["target"] in widgets
    ]
    d["history_local"] = mapped(d["history_local"], widgets)
    d["displays"] = {widgets[k]: v for k, v in d["displays"].items() if k in widgets}
    return d


def restore(
    db,
    user,
    document,
    options,
    tab_ids=None,
    task_ids=None,
    link_ids=None,
    inserted=None,
):
    selected = "personal" in options.sections
    replace = options.mode == "replace"
    if not selected and (not replace or options.sections_only):
        return {}
    uid = user.id
    row = db.get(DockRecord, (uid, desk.STATE))
    if not selected and not row:
        return {}
    previous = row.data if row else {}
    db.flush()

    def owned(model):
        return {k: k for k in db.scalars(select(model.id).where(model.user_id == uid))}

    tasks, links, tabs, widgets = map(owned, (TodayTask, Bookmark, Tab, WidgetInstance))
    current = rebind(previous, tasks, links, tabs, widgets)
    if selected:
        workspace = document["workspace"]
        p = workspace["bundle"].get("personal")
        if not p:
            raise HTTPException(422, "이 백업에는 개인 독 설정이 없습니다.")
        if not options.sections_only:
            if task_ids is not None:
                tasks = dict(zip(p["tasks"], task_ids))
            links = {k: link_ids[i] for i, k in enumerate(p["links"]) if i in link_ids}
            tabs = dict(zip(p["tabs"], tab_ids))
            widgets = {k: w.id for k, w in zip(workspace["widget_ids"], inserted)}
        incoming = rebind(p["prefs"], tasks, links, tabs, widgets)
        if not replace and previous:
            for key, value in current.items():
                if key == "history_local":
                    incoming[key] = list(dict.fromkeys(value + incoming[key]))
                    continue
                if key == "feature_pins":
                    incoming[key] = list(dict.fromkeys(value + incoming[key]))[:8]
                    continue
                incoming[key] = (
                    {**incoming[key], **value} if isinstance(value, dict) else value
                )
        # Restoring a file never opts users into analytics or changes local keyboard actions.
        for field in ("listen", "hotkeys", "quiet", "chart_rooms", "failover", "retry_delay", "primary_delay"):
            incoming["utility"][field] = current["utility"][field]
        incoming["history_sync"] = current["history_sync"]
        current = incoming
    if previous == current:
        return {}
    try:
        prefs = desk.Desk.model_validate(current)
    except ValidationError as err:
        raise HTTPException(
            409, "개인 독 설정의 개수와 할 일 관계를 확인하세요."
        ) from err
    desk.persist(row or desk.locked(db, uid, desk.STATE), prefs)
    return dict(previous_desk=previous, expected_desk=prefs.revision)


def undo(db, uid, data):
    row = db.get(DockRecord, (uid, desk.STATE), with_for_update=True)
    if not row or row.data.get("revision") != data["expected_desk"]:
        raise HTTPException(409, "복원한 개인 독 설정이 변경되어 되돌릴 수 없습니다.")
    if data["previous_desk"]:
        desk.persist(row, desk.Desk.model_validate(data["previous_desk"]))
    else:
        db.delete(row)
