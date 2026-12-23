"""Private, content-addressed restore points in the second object store."""

from copy import deepcopy
from contextlib import contextmanager
from hashlib import sha256
import json
import time
from typing import Literal
from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select

from app.core.security import cipher
from app.api.dependencies import require_user
from app.db.models import DockRecord, User, new_id
from app.db.session import SessionLocal
from app.services import backups
from app.services.media import storage
from ..portability.rehearse import archive, listed, enabled, BUCKET
from ..automation.flows import locked, write
from ..schemas import Key, Strict
from ..worker import event

router = APIRouter(prefix="/api/hub/archive")
STATE = "archive-points"
DAY = 86400


def separate(doc):
    pieces = {}

    def keep(obj, kind, label):
        raw = json.dumps(
            obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")
        ).encode()
        key = sha256(raw).hexdigest()
        pieces[key] = (raw, kind, str(label)[:160])
        return key

    core = deepcopy(doc)
    core.pop("created_at", None)
    for field, kind in [("images", "배경"), ("icons", "아이콘"), ("tabs", "북마크")]:
        core[field] = [keep(item, kind, item["name"]) for item in core[field]]
    workspace = core["workspace"]
    workspace["apps"] = {
        app: [
            keep(r, "앱 기록", app + " · " + str(r.get("title", r.get("id", ""))))
            for r in rows
        ]
        for app, rows in workspace["apps"].items()
    }
    bundle = workspace["bundle"]
    bundle["files"] = [keep(f, "파일", f["name"]) for f in bundle.get("files", [])]
    desk = bundle["desk"]
    if "apps" in desk:
        desk["apps"] = [keep(a, "내 앱", a["name"]) for a in desk["apps"]]
    root = keep(core, "구성", "배치와 환경 설정")
    return root, pieces


def assemble(manifest, read):
    core = read(manifest["root"])
    core["created_at"] = manifest["created"]
    for field in ("images", "icons", "tabs"):
        core[field] = [read(key) for key in core[field]]
    workspace = core["workspace"]
    workspace["apps"] = {
        app: [read(key) for key in keys] for app, keys in workspace["apps"].items()
    }
    bundle = workspace["bundle"]
    bundle["files"] = [read(key) for key in bundle["files"]]
    if "apps" in bundle["desk"]:
        bundle["desk"]["apps"] = [read(key) for key in bundle["desk"]["apps"]]
    return core


@contextmanager
def checked():
    try:
        yield
    except (*storage.ERRORS, InvalidToken, KeyError, TypeError) as e:
        raise HTTPException(
            503, "보조 저장소의 연결, 암호화 키와 파일 무결성을 확인하세요."
        ) from e


class Store:
    def __init__(self, state):
        self.client = archive()
        self.prefix = "points/" + state["namespace"] + "/"
        self.f = cipher()

    def put(self, key, raw):
        path = self.prefix + key
        encrypted = self.f.encrypt(path.encode() + b"\n" + raw)
        self.client.put_object(Bucket=BUCKET, Key=path, Body=encrypted)
        return len(encrypted)

    def read(self, key):
        path = self.prefix + key
        stream = self.client.get_object(Bucket=BUCKET, Key=path)["Body"]
        try:
            name, raw = self.f.decrypt(stream.read(160 * 1024**2)).split(b"\n", 1)
        finally:
            stream.close()
        if name != path.encode() or (
            not key.startswith("index-") and sha256(raw).hexdigest() != key
        ):
            raise ValueError("archive identity")
        return json.loads(raw)

    def keys(self):
        return {
            path[len(self.prefix) :]: n
            for path, n in listed(self.client, self.prefix).items()
        }


def point(row, key):
    if not row or not any(v["id"] == key for v in row.data.get("points", [])):
        raise HTTPException(404, "이 계정의 복구 시점이 아닙니다.")
    store = Store(row.data)
    return store, store.read("index-" + key)


def snapshot(db, user, row, state):
    store = Store(state)
    known = store.keys()
    # Remove only unreachable objects from previously committed retention changes.
    active = set()
    for old in state["points"]:
        key = "index-" + old["id"]
        active.add(key)
        active.update(store.read(key)["pieces"])
    for orphan in known.keys() - active:
        store.client.delete_object(Bucket=BUCKET, Key=store.prefix + orphan)
        known.pop(orphan)
    doc = backups.export_document(db, user, True, False, True, True, True)
    root, parts = separate(doc)
    if sum(len(raw) for raw, _, _ in parts.values()) > 128 * 1024**2:
        raise HTTPException(413, "통합 백업은 128 MiB까지 지원합니다.")
    changed = total = 0
    entries = {}
    for key, (raw, kind, name) in parts.items():
        if key not in known:
            known[key] = store.put(key, raw)
            total += known[key]
            changed += 1
        entries[key] = dict(size=known[key], kind=kind, name=name)
    key = new_id()
    manifest = dict(root=root, pieces=entries, created=doc["created_at"])
    total += store.put("index-" + key, backups.serialized(manifest))
    now = time.time()
    item = dict(id=key, at=now, count=len(parts), changed=changed, bytes=total)
    row.data = dict(
        state,
        points=[item, *state["points"]][: state["keep"]],
        error="",
        next=now + state["days"] * DAY if state["days"] else 0,
    )
    event(db, user.id, "activity", f"보조 저장소 · {changed}개 변경분 보관")
    return item


@router.get("")
def settings(user: User = Depends(require_user)):
    with SessionLocal() as db:
        row = db.get(DockRecord, (user.id, STATE))
        data = row.data if row else {}
        return dict(
            enabled=enabled(), **{k: v for k, v in data.items() if k != "namespace"}
        )


class Schedule(Strict):
    days: Literal[0, 1, 7, 30] = 0
    keep: int = Field(5, ge=1, le=30)
    run: bool = False


@router.put("", dependencies=write)
def save(p: Schedule, user: User = Depends(require_user)):
    with checked(), SessionLocal.begin() as db:
        if not enabled():
            raise HTTPException(503, "복구 저장소가 연결되지 않았습니다.")
        row = locked(db, user.id, STATE)
        state = dict(
            row.data or dict(namespace=new_id(), points=[]),
            days=p.days,
            keep=p.keep,
            next=time.time() + DAY * p.days if p.days else 0,
        )
        if p.run:
            return snapshot(db, user, row, state)
        row.data = state
        return {"ok": True}


@router.get("/{key}")
def report(key: Key, user: User = Depends(require_user)):
    with checked(), SessionLocal() as db:
        store, manifest = point(db.get(DockRecord, (user.id, STATE)), key)
        listing = store.keys()
        return [
            dict(**v, missing=listing.get(k) != v["size"])
            for k, v in manifest["pieces"].items()
        ]


class Download(Strict):
    password: str = Field(min_length=12, max_length=128)


def load(db, uid, key):
    store, manifest = point(db.get(DockRecord, (uid, STATE)), key)
    return backups.open_document(assemble(manifest, store.read), "")


@router.post("/{key}/download", dependencies=write)
def download(key: Key, p: Download, user: User = Depends(require_user)):
    with checked(), SessionLocal() as db:
        return backups.encrypt_document(load(db, user.id, key), p.password)


def tick():
    if not enabled():
        return
    with SessionLocal() as db:
        due = [
            uid
            for uid, state in db.execute(
                select(DockRecord.user_id, DockRecord.data).where(
                    DockRecord.key == STATE
                )
            )
            if 0 < state.get("next", 0) <= time.time()
        ]
    for uid in due[:2]:
        with SessionLocal.begin() as db:
            u = db.get(User, uid, with_for_update=True)
            row = db.get(DockRecord, (uid, STATE))
            if (
                not u
                or not u.active
                or not row
                or not 0 < row.data.get("next", 0) <= time.time()
            ):
                continue
            try:
                with db.begin_nested():
                    snapshot(db, u, row, row.data)
            except Exception:
                row.data = dict(
                    row.data,
                    error="증분 백업 실패 · 한 시간 뒤 재시도",
                    next=time.time() + 3600,
                )
                event(db, uid, "warning", row.data["error"])


def candidates(doc):
    workspace = doc["workspace"]
    bundle = workspace["bundle"]
    groups = (bundle.get("attachments") or {}).get("groups", {})
    for ti, tab in enumerate(doc["tabs"]):
        for ci, cat in enumerate(tab["categories"]):
            for i, link in enumerate(cat["links"]):
                if not link.get("shared_link_id"):
                    yield dict(
                        key=f"b-{ti}-{ci}-{i}",
                        title=link["name"],
                        detail=tab["name"] + " / " + cat["name"] + " · " + link["url"],
                        asset=link["icon"].startswith("upload:"),
                        source=link,
                    )
    for page in workspace["apps"].get("wiki", []):
        place = "wiki:" + page["id"]
        yield dict(
            key="w-" + page["id"],
            title=page["title"],
            detail="위키 · " + page["body"][:150],
            asset=any(place in g["places"] for g in groups.values()),
            source=page,
        )


@router.get("/{key}/items")
def items(key: Key, user: User = Depends(require_user)):
    from app.db.models import Category

    with checked(), SessionLocal() as db:
        doc = load(db, user.id, key)
        return dict(
            items=[
                {k: v for k, v in item.items() if k != "source"}
                for item in candidates(doc)
            ],
            categories=[
                dict(id=c.id, name=t.name + " / " + c.name)
                for c, t in db.execute(
                    select(Category, backups.Tab)
                    .join(backups.Tab)
                    .where(Category.user_id == user.id)
                    .order_by(backups.Tab.position, Category.position)
                )
            ],
        )


class Copy(Strict):
    item: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    category: Key | None = None
    files: bool = False


def copy_page(db, user, doc, source, p):
    from app.db.models import AppDocument
    from app.modules.personal.workspace import validate
    from ..workspace.workbench import unpack

    uid = user.id
    page = dict(source, id=new_id(), title=p.name, aliases=[])
    workspace = doc["workspace"]
    bundle = workspace["bundle"]
    d = db.get(AppDocument, (uid, "wiki"), with_for_update=True)
    if not d:
        d = AppDocument(user_id=uid, app="wiki", records=[])
        db.add(d)
    if p.files:
        groups = {}
        ids = {}
        place = "wiki:" + source["id"]
        for g in (bundle.get("attachments") or {}).get("groups", {}).values():
            if place not in g["places"]:
                continue
            versions = g["versions"]
            ids.update({fid: new_id() for fid in versions})
            groups[new_id()] = dict(
                name=g["name"],
                versions=[ids[v] for v in versions],
                places={"wiki:" + page["id"]: ids.get(g["places"][place])},
            )
        if groups:
            for k, v in ids.items():
                page["body"] = page["body"].replace(k, v)
            bundle["files"] = [
                dict(f, id=ids[f["id"]]) for f in bundle["files"] if f["id"] in ids
            ]
            bundle["attachments"] = dict(groups=groups)
    d.records = validate("wiki", [page, *d.records])
    d.count = len(d.records)
    d.revision = new_id()
    d.updated_at = time.time()
    db.flush()
    if p.files and groups:
        unpack(db, user, workspace, ["files"], "merge", {})
    return dict(id=page["id"], kind="wiki")


@router.post("/{key}/copy", dependencies=write)
def copy(key: Key, p: Copy, user: User = Depends(require_user)):
    from app.db.models import Bookmark, Category
    from app.services.media import uploaded_icons

    with checked(), SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        doc = load(db, user.id, key)
        item = next((it for it in candidates(doc) if it["key"] == p.item), None)
        if not item:
            raise HTTPException(404, "시점에서 항목을 찾지 못했습니다.")
        source = item["source"]
        if p.item.startswith("w-"):
            return copy_page(db, user, doc, source, p)
        if not db.scalar(
            select(Category).where(
                Category.user_id == user.id, Category.id == p.category
            )
        ):
            raise HTTPException(422, "현재 계정의 카테고리를 선택하세요.")
        icon = source["icon"]
        if icon.startswith("upload:"):
            asset = next(v for v in doc["icons"] if v["key"] == icon)
            icon = (
                "upload:"
                + uploaded_icons.store(
                    db, user, backups.decode(asset["data"]), asset["name"]
                ).id
                if p.files
                else "world"
            )
        item = Bookmark(
            user_id=user.id,
            category_id=p.category,
            name=p.name,
            url=source["url"],
            favorite=source["favorite"],
            icon=icon,
            icon_color=source["icon_color"],
            position=0,
        )
        db.add(item)
        db.flush()
        return dict(id=item.id, kind="bookmark")
