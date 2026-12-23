"""Account preferences for the interactive bookmarks surface."""

from typing import Annotated, Literal
import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, model_validator

from app.api.dependencies import require_user
from app.db.models import DockRecord, User, new_id
from app.db.session import SessionLocal
from ..automation.flows import locked, write
from app.modules.custom.free import FreeDesign, Palette, Preset
from ..schemas import Key, Name, Strict

router = APIRouter(prefix="/api/hub/wave")
Slot = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]


class Revision(Strict):
    revision: str = Field("", max_length=36)


class Branch(Strict):
    id: Key
    title: Name
    category: Key
    parent: Key | None = None
    links: list[Key] = Field(default_factory=list, max_length=250)


class FrameStyle(Strict):
    border: int = Field(1, ge=0, le=4)
    radius: int = Field(5, ge=0, le=32)
    opacity: int = Field(100, ge=45, le=100)
    shadow: int = Field(10, ge=0, le=48)
    spacing: int = Field(4, ge=0, le=12)
    hover: Literal["기본", "강조", "밑줄", "이동"] = "기본"


class Dock(Revision):
    slot: Slot | None = None
    previews: dict[Key, Slot] = Field(default_factory=dict, max_length=300)
    frames: list[Key] = Field(default_factory=list, max_length=200)
    wheel: list[Annotated[str, Field(min_length=1, max_length=140)]] = Field(
        default_factory=list, max_length=8
    )
    trigger: Literal["middle", "right", "keyboard"] = "middle"
    folders: list[Branch] = Field(default_factory=list, max_length=200)
    skin: FrameStyle | None = None
    signals: bool = False
    favorites: list[Annotated[str, Field(min_length=1, max_length=140)]] = Field(
        default_factory=list, max_length=8
    )
    show_favorites: bool = True
    switcher: bool = True
    recent_limit: int = Field(8, ge=1,le=20)
    recent_types: list[Literal["북마크","화면","앱"]] = Field(default_factory=lambda:["북마크","화면","앱"],min_length=1,max_length=3)
    recent_caption: bool = False
    recent_always: bool = False
    footer_spacing: Literal["기본","촘촘하게","넓게"] = "기본"
    footer_pins: bool = True
    sidebar: bool = False
    palettes: dict[Key, Palette] = Field(default_factory=dict, max_length=24)
    category_views: dict[Key, Literal["list", "icons"]] = Field(
        default_factory=dict, max_length=512
    )

    @model_validator(mode="after")
    def tree(self):
        by_id = {b.id: b for b in self.folders}
        seen = set()
        if len(by_id) != len(self.folders) or any(
            len(set(items)) != len(items) for items in [self.wheel, self.favorites]
        ):
            raise ValueError("duplicate")
        for branch in self.folders:
            found = set()
            item = branch
            while item:
                if (
                    item.id in found
                    or item.category != branch.category
                    or len(found) >= 8
                ):
                    raise ValueError("invalid folder path")
                found.add(item.id)
                if not item.parent:
                    break
                item = by_id.get(item.parent)
                if not item:
                    raise ValueError("missing parent")
            for key in branch.links:
                if key in seen:
                    raise ValueError("duplicate link")
                seen.add(key)
        if len(seen) > 4000:
            raise ValueError("too many bookmarks")
        return self


SNAPSHOT_FIELDS = {
    "music-shelf": ("sources", "covers", "tastes", "catalog", "lists", "folders", "smart", "selected", "start", "discover", "rules", "preferences", "sessions", "radio", "skip_errors", "pause_before"),
    "companion": ("delay", "hold", "tiles", "order", "auto_fit", "smart_rail", "reserve", "compact_empty", "group_metrics"),
    "work-modes": ("modes", "formulas", "policies", "group", "show_metrics"),
}


def save_snapshot(db, uid, name, old, new):
    import json

    if name not in SNAPSHOT_FIELDS or not old.get("revision"):
        return
    fields = SNAPSHOT_FIELDS[name]
    values = {k: old[k] for k in fields if k in old}
    if all(old.get(k) == new.get(k) for k in fields):
        return
    row = locked(db, uid, "versions:" + name)
    items = [dict(at=time.time(), revision=old["revision"], values=values), *row.data.get("items", [])][:12]
    while len(items)>1 and len(json.dumps(items, ensure_ascii=False).encode()) > 3000000:
        items.pop()
    row.data = dict(items=items)
    row.at = time.time()


@router.get("/versions/{name}")
def versions(name: Literal["companion", "music-shelf", "work-modes"], user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "versions:" + name))
        if not row:
            return []
        from ..automation.relay import Companion, MusicShelf, WorkModes
        schema = {"companion": Companion, "music-shelf": MusicShelf, "work-modes": WorkModes}[name]
        current = db.get(DockRecord, (user.id, "wave:" + name))
        result = []
        for entry in row.data.get("items", []):
            try:
                patch = entry["values"]
                if not isinstance(patch, dict) or set(patch) - set(SNAPSHOT_FIELDS[name]):
                    raise ValueError()
                schema.model_validate({**(current.data if current else {}), **patch})
            except (KeyError, TypeError, ValueError):
                # Preserve incompatible versions for recovery. Never overwrite live values.
                result.append(dict(at=entry.get("at", 0), revision=entry.get("revision", ""), invalid=True))
            else:
                result.append(entry)
        return result


@router.delete("/versions/{name}", dependencies=write)
def clear_versions(name: Literal["companion", "music-shelf", "work-modes"], user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        row = locked(db, user.id, "versions:" + name)
        row.data = {}
        return {"ok": True}


BOOK_VERSIONS={"companion":5,"music-shelf":6,"work-modes":3,"dock":2,"linkup":2,"personal":2}
def stamp(db,uid,name):
    row=locked(db,uid,"metadata:wave")
    row.data={**row.data,name:BOOK_VERSIONS.get(name,1)}
    row.at=time.time()

def read_book(uid, name, schema):
    with SessionLocal() as db:
        row = db.get(DockRecord, (uid, "wave:" + name))
        data = row.data if row else {}
        # Older personal books tracked prices in the same revision as photos.
        if name == "personal" and "prices" in data:
            data = {k: v for k, v in data.items() if k != "prices"}
        if name == "prices" and not row:
            legacy = db.get(DockRecord, (uid, "wave:personal"))
            if legacy:
                data = {"prices": legacy.data.get("prices", [])}
        meta=db.get(DockRecord,(uid,"metadata:wave"))
        version=meta.data.get(name,0) if meta else 0
        if version>BOOK_VERSIONS.get(name,1):raise HTTPException(409,"더 새로운 설정 형식입니다.")
        if row and version < BOOK_VERSIONS.get(name, 1) and name == "companion":
            # Drop duplicate hidden parts. An explicit empty override means show all.
            data = {**data, "tiles": [
                {**t, "hide": list(dict.fromkeys(t.get("hide", []))),
                 "parts": {k: list(dict.fromkeys(v)) for k,v in t.get("parts", {}).items()}}
                for t in data.get("tiles", [])
            ]}
        result = schema.model_validate(data).model_dump(mode="json")
        if row and version<BOOK_VERSIONS.get(name,1):
            if schema.model_validate(result).model_dump(mode="json") != result:
                raise HTTPException(409, "설정 변환을 확인할 수 없습니다. 원본을 유지합니다.")
            # Only migrate the exact document that we validated. Preserve the
            # optimistic revision; normalization does not change preferences.
            original=row.data
            with SessionLocal.begin() as tx:
                latest=locked(tx,uid,"wave:"+name)
                if latest.data==original:
                    if name=="personal" and "prices" in original:
                        from ..personal.personal import Prices
                        if not tx.get(DockRecord,(uid,"wave:prices")):
                            locked(tx,uid,"wave:prices").data=Prices(prices=original["prices"]).model_dump(mode="json")
                    latest.data=result
                    stamp(tx,uid,name)
        return result


def save_book(uid, name, body):
    if len(body.model_dump_json().encode()) > 2_500_000:
        raise HTTPException(413, "자료 크기를 줄이세요.")
    with SessionLocal.begin() as db:
        row = locked(db, uid, "wave:" + name)
        if row.data.get("revision", "") != body.revision:
            raise HTTPException(
                409, "다른 창에서 변경했습니다. 최신 설정을 확인하세요."
            )
        if (
            name == "personal"
            and row.data.get("prices")
            and not db.get(DockRecord, (uid, "wave:prices"))
        ):
            from ..personal.personal import Prices

            old = locked(db, uid, "wave:prices")
            old.data = Prices(prices=row.data["prices"]).model_dump()
            old.at = time.time()
        if name == "companion":
            from ..automation.relay import record_views

            record_views(row.data, body, int(time.time() * 1000))
        if name == "prices":
            from ..personal.personal import price_events

            price_events(db, uid, row.data, body.model_dump())
        meta=db.get(DockRecord,(uid,"metadata:wave"))
        if meta and meta.data.get(name,0)>BOOK_VERSIONS.get(name,1):raise HTTPException(409,"더 새로운 설정 형식입니다.")
        stamp(db,uid,name)
        save_snapshot(db, uid, name, row.data, body.model_dump(mode="json"))
        row.data = {**body.model_dump(mode="json"), "revision": new_id()}
        row.at = time.time()
        return row.data


@router.get("/dock")
def get_dock(user: User = Depends(require_user)):
    return read_book(user.id, "dock", Dock)


@router.put("/dock", dependencies=write)
def save_dock(body: Dock, user: User = Depends(require_user)):
    return save_book(user.id, "dock", body)


class SiteNote(Strict):
    id: Key
    site: str = Field(max_length=300, pattern=r"^https?://[a-z0-9.\-\[\]:]+$")
    note: str = Field(min_length=1, max_length=1600)
    task: bool = False
    done: bool = False


class Notes(Revision):
    entries: list[SiteNote] = Field(default_factory=list, max_length=500)


@router.get("/notes")
def notes(user: User = Depends(require_user)):
    return read_book(user.id, "notes", Notes)


@router.put("/notes", dependencies=write)
def save_notes(body: Notes, user: User = Depends(require_user)):
    if len({v.id for v in body.entries}) != len(body.entries):
        raise HTTPException(422, "중복된 항목입니다.")
    return save_book(user.id, "notes", body)


class Gallery(Revision):
    items: list[Preset] = Field(default_factory=list, max_length=36)

    @model_validator(mode="after")
    def unique(self):
        if len({v.id for v in self.items}) != len(self.items):
            raise ValueError("중복 템플릿")
        return self


@router.get("/gallery")
def gallery(user: User = Depends(require_user)):
    return read_book(user.id, "gallery", Gallery)


@router.put("/gallery", dependencies=write)
def save_gallery(body: Gallery, user: User = Depends(require_user)):
    return save_book(user.id, "gallery", body)


@router.post("/validate-design", dependencies=write)
def validate_layout(body: FreeDesign, user: User = Depends(require_user)):
    return body.model_dump()

class CompanionDelta(Revision):
    fields: dict = Field(default_factory=dict, max_length=20)
    changed: list[dict] = Field(default_factory=list, max_length=150)
    removed: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=150)
    sequence: list[Annotated[str, Field(max_length=100)]] | None = Field(None, max_length=150)


@router.patch("/companion", dependencies=write)
def patch_companion(delta: CompanionDelta, user: User = Depends(require_user)):
    from ..automation.relay import Companion, TileView

    current = read_book(user.id, "companion", Companion)
    if delta.revision != current["revision"]:
        raise HTTPException(409, "다른 창에서 변경했습니다.")
    if {"revision", "tiles", "history"} & delta.fields.keys():
        raise HTTPException(422, "수정할 수 없는 설정입니다.")
    rows = {r["id"]: r for r in current["tiles"] if r["id"] not in delta.removed}
    try:
        changed = [TileView.model_validate(r) for r in delta.changed]
        if len({r.id for r in changed}) != len(changed):
            raise ValueError()
        rows.update((r.id, r.model_dump()) for r in changed)
        ids = delta.sequence if delta.sequence is not None else list(rows)
        if set(rows) != set(ids):
            raise ValueError()
        body = Companion.model_validate({**current, **delta.fields, "tiles": [rows[k] for k in ids]})
    except ValueError:
        raise HTTPException(422, "위젯 설정과 순서를 확인하세요.") from None
    return save_book(user.id, "companion", body)

