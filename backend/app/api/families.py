"""Opt-in bookmark collections. Links remain subject to the existing grant checks."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import select, func
from app.db.models import (
    Bookmark,
    Category,
    DockRecord,
    SharedLink,
    SharedPlacement,
    User,
    new_id,
)
from app.db.session import SessionLocal
from app.api.dependencies import require_admin, require_user, require_mutation_header
from app.services.library import allowed_link_ids
from app.services.trash import erase
from app.services.proxy import url_key

router = APIRouter()
write = [Depends(require_mutation_header)]
prefix = "family:"
sub = "follow:"


class Collection(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field("", max_length=36)
    revision: str = Field("", max_length=36)
    name: str = Field(min_length=1, max_length=60)
    links: list[str] = Field(min_length=1, max_length=80)
    withdraw: bool = False


class Follow(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: str = Field("", max_length=36)
    leave: bool = False
    keep: bool = True


def find(db, key):
    return db.scalar(
        select(DockRecord)
        .join(User)
        .where(
            DockRecord.key == prefix + key, User.active.is_(True), User.role == "admin"
        )
        .with_for_update()
    )


def reconcile(db, user, record, bundle, leave=False, keep=False):
    allowed = allowed_link_ids(db, user)
    links = bundle.get("links", [])
    category = db.get(Category, record.data["category"])
    previous = record.data.get("placements", {})
    current = {}
    for key, value in previous.items():
        b = db.get(Bookmark, value["id"], with_for_update=True)
        place = db.get(SharedPlacement, b.id) if b and b.user_id == user.id else None
        if not place or place.link_id != key:
            continue
        source = db.get(SharedLink, key)
        if leave or key not in links:
            if keep and source and key in allowed:
                b.url = source.url
                db.delete(place)
            else:
                erase(db, dict(bookmarks=[{"id": b.id}], categories=[], tabs=[]))
            continue
        if source and key in allowed:
            for field in ("name", "icon", "icon_color"):
                if getattr(b, field) == value[field]:
                    setattr(b, field, getattr(source, field))
            b.url = source.url
            current[key] = metadata(b, source)
        else:
            current[key] = value
    if leave:
        db.delete(record)
        return
    if category and category.user_id == user.id:
        addresses = {
            url_key(url)
            for url in db.scalars(
                select(Bookmark.url).where(Bookmark.user_id == user.id)
            )
        }
        n = (
            db.scalar(
                select(func.max(Bookmark.position)).where(
                    Bookmark.category_id == category.id
                )
            )
            or 0
        ) + 1
        for key in links:
            if key not in allowed or key in current:
                continue
            source = db.get(SharedLink, key)
            if not source or url_key(source.url) in addresses:
                continue
            b = Bookmark(
                user_id=user.id,
                category_id=category.id,
                name=source.name,
                url=source.url,
                icon=source.icon,
                icon_color=source.icon_color,
                position=n,
            )
            db.add(b)
            db.flush()
            db.add(SharedPlacement(bookmark_id=b.id, link_id=key))
            addresses.add(url_key(b.url))
            current[key] = metadata(b, source)
            n += 1
    record.data = dict(category=record.data["category"], placements=current)


def metadata(b, s):
    return dict(id=b.id, name=s.name, icon=s.icon, icon_color=s.icon_color)


def refresh_shared(db, link):
    # Match the original values only. A private alias is never overwritten.
    for r in db.scalars(
        select(DockRecord).where(DockRecord.key.startswith(sub)).with_for_update()
    ):
        entries = r.data.get("placements", {})
        v = entries.get(link.id)
        if not v:
            continue
        b = db.get(Bookmark, v["id"])
        account = db.get(User, r.user_id)
        placement = db.get(SharedPlacement, v["id"])
        if (
            not b
            or b.user_id != r.user_id
            or not placement
            or placement.link_id != link.id
            or link.id not in allowed_link_ids(db, account)
        ):
            continue
        for field in ("name", "icon", "icon_color"):
            if getattr(b, field) == v[field]:
                setattr(b, field, getattr(link, field))
        b.url = link.url
        r.data = {**r.data, "placements": {**entries, link.id: metadata(b, link)}}


@router.get("/library/collections")
def collections(user: User = Depends(require_user)):
    with SessionLocal() as db:
        allowed = allowed_link_ids(db, user)
        active = {
            r.key[len(sub) :]: r.data
            for r in db.scalars(
                select(DockRecord).where(
                    DockRecord.user_id == user.id, DockRecord.key.startswith(sub)
                )
            )
        }
        items = []
        for r in db.scalars(
            select(DockRecord)
            .join(User)
            .where(
                DockRecord.key.startswith(prefix),
                User.active.is_(True),
                User.role == "admin",
            )
            .order_by(DockRecord.at.desc())
        ):
            key = r.key[len(prefix) :]
            mine = r.user_id == user.id and user.role == "admin"
            included = [k for k in r.data["links"] if mine or k in allowed]
            if not included and key not in active:
                continue
            items.append(
                dict(
                    id=key,
                    name=r.data["name"] if included else "접근 종료된 모음",
                    revision=r.data["revision"],
                    mine=mine,
                    links=included,
                    category=active.get(key, {}).get("category", ""),
                )
            )
            active.pop(key, None)
        for key, d in active.items():
            items.append(
                dict(
                    id=key,
                    name="종료된 모음",
                    mine=False,
                    links=[],
                    category=d["category"],
                )
            )
        return items


@router.post("/admin/library/collections", dependencies=write)
def publish(p: Collection, user: User = Depends(require_admin)):
    with SessionLocal.begin() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        key = p.id or new_id()
        row = db.get(DockRecord, (user.id, prefix + key), with_for_update=True)
        if p.id and (not row or p.revision != row.data["revision"]):
            raise HTTPException(409, "모음이 변경되었습니다.")
        if p.withdraw and not row:
            raise HTTPException(404, "모음이 없습니다.")
        if not row:
            if (
                db.scalar(
                    select(func.count())
                    .select_from(DockRecord)
                    .where(
                        DockRecord.user_id == user.id, DockRecord.key.startswith(prefix)
                    )
                )
                >= 30
            ):
                raise HTTPException(409, "모음은 30개까지 저장할 수 있습니다.")
            row = DockRecord(user_id=user.id, key=prefix + key)
            db.add(row)
        if not p.withdraw and not set(p.links) <= allowed_link_ids(db, user):
            raise HTTPException(422, "공개 중인 링크를 선택하세요.")
        row.data = dict(
            name=p.name, links=list(dict.fromkeys(p.links)), revision=new_id()
        )
        for r in db.scalars(
            select(DockRecord)
            .where(DockRecord.key == sub + key)
            .order_by(DockRecord.user_id)
            .with_for_update()
        ):
            member = db.get(User, r.user_id, with_for_update=True)
            reconcile(db, member, r, row.data, leave=p.withdraw)
        if p.withdraw:
            db.delete(row)
        return dict(id=key)


@router.post("/library/collections/{key}", dependencies=write)
def follow(key: str, p: Follow, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        bundle = find(db, key)
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        r = db.get(DockRecord, (user.id, sub + key), with_for_update=True)
        if p.leave:
            if not r:
                raise HTTPException(404, "구독을 찾지 못했습니다.")
            reconcile(db, user, r, {}, True, p.keep)
            return {"ok": True}
        if not bundle or not set(bundle.data["links"]) & allowed_link_ids(db, user):
            raise HTTPException(404, "볼 수 있는 모음이 아닙니다.")
        category = db.get(Category, p.category)
        if not category or category.user_id != user.id:
            raise HTTPException(404, "내 카테고리를 선택하세요.")
        if not r:
            r = DockRecord(user_id=user.id, key=sub + key, data={})
            db.add(r)
        r.data = {**r.data, "category": category.id}
        reconcile(db, user, r, bundle.data)
        return {"ok": True}


class PortalSection(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    title: str = Field(min_length=1, max_length=80)
    links: list[str] = Field(min_length=1, max_length=40)
    flexible: bool = False
    users: list[int] = Field(default_factory=list, max_length=128)


class Structure(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)
    revision: str = Field("", max_length=48)
    sections: list[PortalSection] = Field(max_length=20)


class PersonalView(BaseModel):
    model_config = ConfigDict(extra="forbid")
    accept: bool = False
    leave: bool = False
    revision: str = Field("", max_length=48)
    current: str = Field("", max_length=48)
    hidden: list[str] = Field(default_factory=list, max_length=200)
    aliases: dict[str, str] = Field(default_factory=dict, max_length=200)


def visible_sections(s, links, uid):
    result = []
    for v in s:
        if v["users"] and uid not in v["users"]:
            continue
        items = [links[k] for k in v["links"] if k in links]
        if items:
            result.append(
                dict(id=v["id"], title=v["title"], flexible=v["flexible"], links=items)
            )
    return result


def portal(db, admin, user, links, old):
    d = admin.data
    previous = old.data if old else {}
    latest = visible_sections(d["sections"], links, user.id)
    # Immediately remove revoked sections and grants, even before reviewing a new revision.
    current = {s["id"]: s for s in latest}
    applied = []
    for s in previous.get("sections", []):
        if s["id"] not in current:
            continue
        allowed = {v["id"] for v in current[s["id"]]["links"]}
        items = [links[k] for k in s["links"] if k in allowed]
        if items:
            applied.append(
                dict(
                    s,
                    links=items,
                    flexible=s["flexible"] and current[s["id"]]["flexible"],
                )
            )
    editable = {v["id"] for s in applied if s["flexible"] for v in s["links"]}
    return dict(
        owner=admin.user_id,
        name=d["name"],
        revision=d["revision"],
        sections=latest,
        applied=applied,
        accepted=previous.get("revision", ""),
        current=previous.get("current", ""),
        hidden=[v for v in previous.get("hidden", []) if v in editable],
        aliases={k: v for k, v in previous.get("aliases", {}).items() if k in editable},
    )


def approved(db, user):
    keys = allowed_link_ids(db, user)
    return {
        v.id: dict(id=v.id, name=v.name, url=v.url)
        for v in db.scalars(select(SharedLink).where(SharedLink.id.in_(keys)))
    }


@router.get("/admin/library/portal")
def structure(user: User = Depends(require_admin)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, "portal-release"))
        return row.data if row else dict(name="공용 독", revision="", sections=[])


@router.put("/admin/library/portal", dependencies=write)
def release(p: Structure, user: User = Depends(require_admin)):
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        row = db.get(DockRecord, (user.id, "portal-release"))
        if (row.data["revision"] if row else "") != p.revision:
            raise HTTPException(409, "공용 구조가 변경됐습니다.")
        keys = [k for s in p.sections for k in s.links]
        members = {i for s in p.sections for i in s.users}
        if (
            len({s.id for s in p.sections}) != len(p.sections)
            or len(keys) > 200
            or len(set(keys)) != len(keys)
            or set(keys) - allowed_link_ids(db, user)
            or members
            - set(
                db.scalars(
                    select(User.id).where(User.id.in_(members), User.active.is_(True))
                )
            )
        ):
            raise HTTPException(
                422, "공개 링크 중복, 수신자와 최대 200개 한도를 확인하세요."
            )
        if not row:
            row = DockRecord(user_id=user.id, key="portal-release")
            db.add(row)
        row.data = dict(p.model_dump(), revision=new_id())
        return row.data


@router.get("/library/portals")
def portals(user: User = Depends(require_user)):
    with SessionLocal() as db:
        rows = db.scalars(
            select(DockRecord)
            .join(User)
            .where(
                DockRecord.key == "portal-release",
                User.active.is_(True),
                User.role == "admin",
            )
        ).all()
        if not rows:
            return []
        links = approved(db, user)
        result = []
        for row in rows:
            old = db.get(DockRecord, (user.id, "portal-view:" + str(row.user_id)))
            v = portal(db, row, user, links, old)
            if v["sections"]:
                result.append(v)
        return result


@router.put("/library/portals/{owner}", dependencies=write)
def apply_view(owner: int, p: PersonalView, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        row = db.scalar(
            select(DockRecord)
            .join(User)
            .where(
                DockRecord.key == "portal-release",
                User.active.is_(True),
                User.role == "admin",
                User.id == owner,
            )
            .with_for_update(of=DockRecord)
        )
        if not row:
            raise HTTPException(404)
        name = "portal-view:" + str(owner)
        old = db.get(DockRecord, (user.id, name))
        links = approved(db, user)
        view = portal(db, row, user, links, old)
        if view["current"] != p.current or view["revision"] != p.revision:
            raise HTTPException(409, "공용 독에 변경이 있습니다. 다시 확인하세요.")
        if p.leave:
            if old:
                db.delete(old)
            return {"ok": True}
        sections = view["sections"] if p.accept else view["applied"]
        if not sections:
            raise HTTPException(404)
        editable = {v["id"] for s in sections if s["flexible"] for v in s["links"]}
        if (set(p.hidden) | set(p.aliases)) - editable or any(
            len(v) > 120 for v in p.aliases.values()
        ):
            raise HTTPException(403, "고정 영역은 변경할 수 없습니다.")
        if not old:
            old = DockRecord(user_id=user.id, key=name)
            db.add(old)
        old.data = dict(
            revision=view["revision"] if p.accept else view["accepted"],
            current=new_id(),
            hidden=p.hidden,
            aliases=p.aliases,
            sections=[dict(s, links=[v["id"] for v in s["links"]]) for s in sections],
        )
        return portal(db, row, user, links, old)
