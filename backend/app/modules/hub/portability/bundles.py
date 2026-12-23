"""Row-level preimages for imports and bulk edits. Compare again under the owner lock."""

import time
from collections import defaultdict
from copy import deepcopy
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from pydantic import Field
from app.api.dependencies import require_user
from app.db.models import (
    User,
    DockRecord,
    Bookmark,
    Category,
    Tab,
    WidgetInstance,
    AppDocument,
    BookmarkLayout,
    DeviceGrid,
    ServiceIntegration,
    BackgroundImage,
    SharedPlacement,
    SavedBookmark,
    new_id,
)
from app.db.session import SessionLocal
from app.services.trash import columns
from app.modules.personal.workspace import validate
from ..automation.flows import locked, write
from ..schemas import Key, Strict

router = APIRouter(prefix="/api/hub/bundles")
KEY = "bulk-history"


def capture(db, uid, sites_only=False):
    db.flush()
    db.scalar(select(User.id).where(User.id == uid).with_for_update())

    def owned(model):
        return db.scalars(select(model).where(model.user_id == uid))

    placements = set(
        db.scalars(
            select(SharedPlacement.bookmark_id)
            .join(Bookmark)
            .where(Bookmark.user_id == uid)
        )
    )
    saved = {r.bookmark_id: columns(r) for r in owned(SavedBookmark)}
    categories = {r.id: columns(r) for r in owned(Category)}
    tabs = {r.id: columns(r) for r in owned(Tab)}
    data = {}
    for r in owned(Bookmark):
        if r.id in placements:
            continue
        cat = categories[r.category_id]
        data["link", r.id] = dict(
            value=columns(r),
            category=cat,
            tab=tabs[cat["tab_id"]],
            saved=saved.get(r.id),
        )
    if not sites_only:
        grids = defaultdict(dict)
        for model in (BookmarkLayout, DeviceGrid):
            for grid in owned(model):
                for t in grid.tiles:
                    if t["i"].startswith("widget-"):
                        grids[t["i"][7:]][getattr(grid, "device", "")] = t
        for w in owned(WidgetInstance):
            data["widget", w.id] = dict(value=columns(w), grids=grids[w.id])
        desk = db.get(DockRecord, (uid, "forge"))
        for a in (desk.data if desk else {}).get("apps", []):
            data["custom", a["id"]] = dict(value=a)
        for doc in owned(AppDocument):
            for i, r in enumerate(doc.records):
                data[doc.app, r["id"]] = dict(value=r, index=i)
    return deepcopy(data)


def record(db, uid, before, title, sites_only=False):
    after = capture(db, uid, sites_only)
    changes = []
    for k in sorted(before.keys() | after.keys()):
        a, b = before.get(k), after.get(k)
        if (
            a
            and b
            and a["value"] == b["value"]
            and (k[0] not in ("link", "widget") or a == b)
        ):
            continue
        changes.append(dict(id=new_id(), kind=k[0], key=k[1], before=a, after=b))
    if changes:
        r = locked(db, uid, KEY)
        item = dict(id=new_id(), title=title, at=time.time(), changes=changes)
        r.data = dict(items=[item, *r.data.get("items", [])[:7]])


def status(v, now, db, uid):
    kind, key = v["kind"], v["key"]
    current = now.get((kind, key))
    if v.get("done"):
        return "복원함"
    if current != v["after"] and (
        kind in ("widget", "link")
        or not current
        or not v["after"]
        or current["value"] != v["after"]["value"]
    ):
        return "이후 변경"
    if kind == "custom" and current:
        if any(
            db.get(DockRecord, (uid, prefix + key))
            for prefix in ("grant:", "stages:", "request:")
        ):
            return "공유 또는 처리 절차 확인 필요"
        for (category, other), value in now.items():
            if (
                category == "custom"
                and other != key
                and any(
                    f["type"] in ("link", "rollup")
                    and f.get("option", "").split(":")[0] == key
                    for f in value["value"]["fields"]
                )
            ):
                return "다른 앱에서 연결 중"
    if kind in ("widget", "link"):
        model = Bookmark if kind == "link" else WidgetInstance
        if not current and db.get(model, key):
            return "참조 충돌"
        if v["before"]:
            row = v["before"]["value"]
            if kind == "widget":
                ref = row.get("integration_id")
                server = db.get(ServiceIntegration, ref) if ref else None
                if ref and (not server or server.user_id != uid):
                    return "연결 변경"
                if row.get("tab_id") and not db.scalar(
                    select(Tab).where(Tab.id == row["tab_id"], Tab.user_id == uid)
                ):
                    return "탭 변경"
            else:
                c = v["before"]["category"]
                parent = db.get(Category, c["id"])
                tab = db.get(Tab, c["tab_id"])
                if parent and parent.user_id != uid or tab and tab.user_id != uid:
                    return "분류 변경"
    return ""


def available(db, uid):
    r = db.get(DockRecord, (uid, KEY))
    return r.data["items"] if r else []


@router.get("")
def history(user: User = Depends(require_user)):
    with SessionLocal() as db:
        return [
            dict(id=b["id"], title=b["title"], at=b["at"], count=len(b["changes"]))
            for b in available(db, user.id)
        ]


def find(db, uid, key):
    for b in available(db, uid):
        if b["id"] == key:
            return b
    raise HTTPException(404, "변경 묶음이 없습니다.")


@router.get("/{key}")
def preview(key: Key, user: User = Depends(require_user)):
    with SessionLocal() as db:
        now = capture(db, user.id)
        rows = []
        for v in find(db, user.id, key)["changes"]:
            a, b = [(v[k] or {}).get("value", {}) for k in ("before", "after")]

            def label(row):
                return str(
                    row.get("title")
                    or row.get("name")
                    or row.get("widget_type")
                    or row.get("id")
                    or "없음"
                )[:120]

            rows.append(
                dict(
                    id=v["id"],
                    kind=v["kind"],
                    before=label(a),
                    after=label(b),
                    fields=sorted(
                        k for k in a.keys() | b.keys() if a.get(k) != b.get(k)
                    ),
                    reason=status(v, now, db, user.id),
                )
            )
        return rows


class Selection(Strict):
    ids: list[Key] = Field(min_length=1, max_length=25000)


def restore_link(db, uid, key, before):
    r = db.get(Bookmark, key)
    if not before:
        db.delete(r)
        return
    cat = before["category"]
    if not db.get(Category, cat["id"]):
        tab = before["tab"]
        if not db.get(Tab, tab["id"]):
            image = tab.get("background_id")
            if image and not db.get(BackgroundImage, image):
                tab = dict(tab, background_id=None)
            db.add(Tab(**tab))
            db.flush()
        db.add(Category(**cat))
        db.flush()
    from app.services.icons import validate_icon

    validate_icon(before["value"]["icon"], db=db, user=db.get(User, uid))
    db.merge(Bookmark(**before["value"]))
    db.flush()
    saved = db.get(SavedBookmark, key)
    if before["saved"]:
        db.merge(SavedBookmark(**before["saved"]))
    elif saved:
        db.delete(saved)


def restore_widget(db, uid, key, before):
    if before:
        db.merge(WidgetInstance(**before["value"]))
    else:
        db.delete(db.get(WidgetInstance, key))
    for model in (BookmarkLayout, DeviceGrid):
        for row in db.scalars(select(model).where(model.user_id == uid)):
            device = getattr(row, "device", "")
            tiles = [t for t in row.tiles if t["i"] != "widget-" + key]
            if before and device in before["grids"]:
                tiles.append(before["grids"][device])
            if tiles != row.tiles:
                row.revision = new_id()
                row.tiles = tiles


@router.post("/{key}", dependencies=write)
def rollback(key: Key, p: Selection, user: User = Depends(require_user)):
    uid = user.id
    with SessionLocal.begin() as db:
        log = locked(db, uid, KEY)
        data = deepcopy(log.data)
        group = next((b for b in data.get("items", []) if b["id"] == key), None)
        if not group:
            raise HTTPException(409, "이력이 바뀌었습니다.")
        now = capture(db, uid)
        selected = set(p.ids)
        ready = [
            v
            for v in group["changes"]
            if v["id"] in selected and not status(v, now, db, uid)
        ]
        if not ready:
            raise HTTPException(409, "되돌릴 수 있는 항목이 없습니다.")
        docs = defaultdict(list)
        for v in ready:
            kind = v["kind"]
            if kind == "link":
                restore_link(db, uid, v["key"], v["before"])
            elif kind == "custom":
                from ..workspace import workbench
                from ..content import forge
                from pydantic import ValidationError

                desk = locked(db, uid, "forge")
                apps = [a for a in desk.data.get("apps", []) if a["id"] != v["key"]]
                if v["before"]:
                    apps.append(v["before"]["value"])
                try:
                    next_desk = forge.Desk.model_validate(
                        dict(desk.data, apps=apps, revision=new_id())
                    )
                except ValidationError as exc:
                    raise HTTPException(409, "내 앱 보관 한도를 확인하세요.") from exc
                workbench.changing(db, uid, desk.data, next_desk, False)
                desk.data = next_desk.model_dump(mode="json")
                db.flush()
            elif kind == "widget":
                restore_widget(db, uid, v["key"], v["before"])
            else:
                docs[kind].append(v)
            v["done"] = True
        for app, changes in docs.items():
            doc = db.get(AppDocument, (uid, app))
            if not doc:
                doc = AppDocument(user_id=uid, app=app, records=[])
                db.add(doc)
            ids = {v["key"] for v in changes}
            rows = [r for r in doc.records if r["id"] not in ids]
            for r in sorted(
                (v["before"] for v in changes if v["before"]), key=lambda r: r["index"]
            ):
                rows.insert(r["index"], r["value"])
            doc.records = validate(app, rows)
            doc.count = len(rows)
            doc.revision = new_id()
            doc.updated_at = time.time()
        db.flush()
        log.data = data
        return dict(restored=len(ready), skipped=len(selected) - len(ready))
