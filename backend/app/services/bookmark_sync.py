"""Compare an authenticated user's last browser import with a staged file and their current bookmarks."""

import hashlib
import json
import time
from collections import Counter, defaultdict
from fastapi import HTTPException
from sqlalchemy import select, func
from app.core.security import cipher
from app.db.models import (
    Bookmark,
    Tab,
    Category,
    DockRecord,
    SharedPlacement,
    OperationPreview,
    User,
    new_id,
)
from .proxy import url_key
from .backups import fingerprint

KEY = "browser:baseline"


def mark(value):
    return hashlib.sha256(value.encode()).hexdigest()


def state(db, uid):
    row = db.get(DockRecord, (uid, KEY))
    return row.data if row else {}


def existing(db, uid):
    return db.execute(
        select(Bookmark, Category, Tab, SharedPlacement.link_id)
        .join(Category, Category.id == Bookmark.category_id)
        .join(Tab, Tab.id == Category.tab_id)
        .outerjoin(SharedPlacement, SharedPlacement.bookmark_id == Bookmark.id)
        .where(Bookmark.user_id == uid, Category.user_id == uid, Tab.user_id == uid)
    ).all()


def source(doc):
    return [
        (url_key(str(l["url"])), l["name"], g["name"])
        for t in doc["tabs"]
        for g in t["categories"]
        for l in g["links"]
    ]


def identity(row):
    b, c, t, _ = row
    return dict(
        id=b.id,
        name=mark(b.name),
        path=mark(t.id + "." + c.id + "." + t.name + "." + c.name),
    )


def capture(db, uid, doc):
    incoming = source(doc)
    if not incoming or all(path == "붙여넣은 링크" for _, _, path in incoming):
        return
    counts = Counter(url for url, _, _ in incoming)
    local = defaultdict(list)
    rows = existing(db, uid)
    for r in rows:
        local[url_key(r[0].url)].append(r)
    pairs = {}
    for url, name, path in incoming:
        if counts[url] == 1 and len(local[url]) == 1 and not local[url][0][3]:
            pairs[mark(url)] = dict(
                **identity(local[url][0]), file_name=mark(name), file_path=mark(path)
            )
    row = db.get(DockRecord, (uid, KEY))
    if not row:
        row = DockRecord(user_id=uid, key=KEY)
        db.add(row)
    row.data = dict(
        revision=new_id(),
        at=time.time(),
        pairs=pairs,
        ids=[r[0].id for r in rows if not r[3]],
    )


def plan(db, user, request):
    uid = user.id
    db.scalar(select(User).where(User.id == uid).with_for_update())
    preview = db.get(OperationPreview, request.preview_id, with_for_update=True)
    if (
        not preview
        or preview.user_id != uid
        or preview.kind != "browser"
        or preview.expires_at < time.time()
        or preview.fingerprint != fingerprint(db, uid)
    ):
        raise HTTPException(409, "미리 보기를 다시 실행하세요.")
    baseline = state(db, uid)
    if not baseline:
        return dict(available=False)
    if request.apply and request.revision != baseline["revision"]:
        raise HTTPException(409, "이전 비교 기준이 변경됐습니다.")
    doc = json.loads(cipher().decrypt(preview.payload_encrypted.encode()))
    incoming = source(doc)
    counts = Counter(url for url, _, _ in incoming)
    rows = existing(db, uid)
    byurl = defaultdict(list)
    for r in rows:
        byurl[url_key(r[0].url)].append(r)
    pairs = baseline["pairs"]
    changes = []
    actions = []
    for i, (url, name, path) in enumerate(incoming):
        local = byurl[url]
        old = pairs.get(mark(url))
        if counts[url] > 1 or len(local) > 1 or (local and local[0][3]):
            changes.append(dict(index=i, title=name, skip="중복 주소 또는 관리 링크"))
            continue
        if not local:
            if old:
                changes.append(
                    dict(
                        index=i,
                        title=name,
                        skip="독에서 삭제 또는 주소 변경 · 복원 안 함",
                    )
                )
            else:
                changes.append(dict(index=i, title=name, add=True, path=path))
                actions.append((None, name, url, path))
            continue
        b, c, t, _ = r = local[0]
        if not old or b.id != old["id"]:
            changes.append(
                dict(index=i, title=name, skip="기존 주소 · 다음 비교부터 추적")
            )
            continue
        current = identity(r)
        delta = {}
        patch = {}
        for key, fresh, mine in [("name", name, b.name), ("path", path, c.name)]:
            left = old[key] != current[key]
            right = old["file_" + key] != mark(fresh)
            if not (left or right) or mine == fresh:
                continue
            conflict = left and right
            choice = str(i) + "." + key
            delta[key] = dict(
                mine=(t.name + " / " if key == "path" else "") + mine,
                file=fresh,
                conflict=conflict,
                remote=right,
            )
            if conflict and request.apply and choice not in request.choices:
                raise HTTPException(422, "충돌한 항목마다 유지할 값을 선택하세요.")
            if right and (not conflict or request.choices.get(choice)):
                patch[key] = fresh
        if delta:
            changes.append(dict(index=i, title=b.name, delta=delta))
        if patch:
            actions.append((b, patch.get("name"), url, patch.get("path")))
    previous = set(baseline["ids"])
    for r in rows:
        b, c, t, shared = r
        if (
            not shared
            and url_key(b.url) not in counts
            and (b.id not in previous or mark(url_key(b.url)) in pairs)
        ):
            changes.append(
                dict(
                    index="dock-" + b.id,
                    title=b.name,
                    skip="독에 추가"
                    if b.id not in previous
                    else "파일에서 빠짐 · 독에 유지",
                )
            )
    if not request.apply:
        return dict(
            available=True,
            at=baseline["at"],
            revision=baseline["revision"],
            changes=changes,
        )
    tab = db.scalar(
        select(Tab)
        .where(Tab.user_id == uid, Tab.name == "브라우저 북마크")
        .order_by(Tab.position)
    )
    categories = (
        {
            c.name: c
            for c in db.scalars(
                select(Category).where(
                    Category.user_id == uid, Category.tab_id == tab.id
                )
            )
        }
        if tab
        else {}
    )
    positions = {}
    for b, name, url, path in actions:
        if path:
            if not tab:
                bottom = db.scalar(
                    select(func.max(Tab.position)).where(Tab.user_id == uid)
                )
                tab = Tab(
                    user_id=uid, name="브라우저 북마크", position=(bottom or 0) + 1
                )
                db.add(tab)
                db.flush()
            if path not in categories:
                c = Category(
                    user_id=uid,
                    tab_id=tab.id,
                    name=path,
                    position=max((v.position for v in categories.values()), default=-1)
                    + 1,
                )
                db.add(c)
                db.flush()
                categories[path] = c
            category = categories[path]
            if path not in positions:
                positions[path] = (
                    db.scalar(
                        select(func.max(Bookmark.position)).where(
                            Bookmark.category_id == category.id
                        )
                    )
                    or 0
                ) + 1
            if b is None:
                b = Bookmark(user_id=uid, url=url, name=name)
                db.add(b)
            b.category_id = category.id
            b.position = positions[path]
            positions[path] += 1
        if name:
            b.name = name
    db.flush()
    capture(db, uid, doc)
    db.delete(preview)
    return dict(applied=len(actions))
