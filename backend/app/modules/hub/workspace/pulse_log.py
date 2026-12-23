"""Change metadata only. Never duplicate URL contents, text, tokens or service credentials."""

from collections import defaultdict
import json
import time
from sqlalchemy import event, inspect
from app.db.session import SessionLocal
from app.db.models import (
    Bookmark,
    WidgetInstance,
    DockRecord,
    AppDocument,
    DockHub,
    BookmarkLayout,
    DeviceGrid,
    new_id,
)


def size(rows):
    return len(json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode())


def values(obj, name):
    hist = inspect(obj).attrs[name].history
    return hist.deleted[0] if hist.deleted else None, getattr(obj, name)


def compare(old, new):
    before = {r["id"]: r for r in old or [] if "id" in r}
    after = {r["id"]: r for r in new or [] if "id" in r}
    added = len(after.keys() - before.keys())
    removed = len(before.keys() - after.keys())
    modified = sum(before[i] != after[i] for i in before.keys() & after.keys())
    return f"추가 {added} · 수정 {modified} · 삭제 {removed}"


def details(row, action):
    if isinstance(row, (WidgetInstance, Bookmark)):
        bookmark = isinstance(row, Bookmark)
        fields = (
            (
                ("이름", "name"),
                ("주소", "url"),
                ("위치", "position"),
                ("분류", "category_id"),
                ("아이콘", "icon"),
                ("색상", "icon_color"),
                ("즐겨찾기", "favorite"),
            )
            if bookmark
            else (
                ("제목", "title"),
                ("구성", "config"),
                ("연결", "integration_id"),
                ("위치", "layout"),
                ("표시", "enabled"),
                ("데이터", "source_id"),
            )
        )
        changes = []
        for label, f in fields:
            if action == "수정" and inspect(row).attrs[f].history.has_changes():
                old, new = values(row, f)
                if f in ("position", "enabled", "favorite"):
                    label += f" {old} → {new}"
                if f == "config":
                    # Field names only, and only from the configuration schema.
                    keys = [
                        k
                        for k in [
                            "query",
                            "refresh_interval",
                            "blocks",
                            "columns",
                            "window",
                            "field",
                        ]
                        if (old or {}).get(k) != (new or {}).get(k)
                    ]
                    if keys:
                        label += " (" + ", ".join(keys) + ")"
                changes.append(label)
        if action == "수정" and not changes:
            return
        return dict(
            kind="북마크" if bookmark else "위젯",
            title=((row.name if bookmark else row.title or row.widget_type) or "항목")[
                :120
            ],
            detail=" · ".join(changes),
        )
    if isinstance(row, AppDocument):
        old, new = values(row, "records")
        if action == "삭제":
            old, new = new, []
        if old == new:
            return
        return dict(
            kind="앱",
            title=row.app,
            detail=compare(old, new),
            before=size(old or []),
            after=size(new or []),
        )
    if isinstance(row, (BookmarkLayout, DeviceGrid)):
        old, new = values(row, "tiles")
        return dict(
            kind="위젯",
            title=getattr(row, "device", "공통") + " 배치",
            detail=f"{len(old or [])}개 → {len(new or [])}개",
        )
    if isinstance(row, (DockHub, DockRecord)):
        if isinstance(row, DockRecord) and row.key not in ("graphs", "forge"):
            return
        old, new = values(row, "settings" if isinstance(row, DockHub) else "data")
        if isinstance(row, DockHub):
            old, new = (old or {}).get("extra", {}), (new or {}).get("extra", {})
        changes = []
        for key, kind in (
            ("graphs", "자동화"),
            ("apps", "내 앱"),
            ("boards", "대시보드"),
            ("flows", "자동화"),
        ):
            if (old or {}).get(key, []) != (new or {}).get(key, []):
                changes.append(
                    dict(
                        kind=kind,
                        title={
                            "graphs": "흐름",
                            "flows": "감시 규칙",
                            "boards": "보드",
                            "apps": "앱 구성",
                        }[key],
                        detail=compare(
                            (old or {}).get(key, []), (new or {}).get(key, [])
                        ),
                    )
                )
        return changes


@event.listens_for(SessionLocal, "before_flush")
def changed(db, context, instances):
    from app.modules.registry import registry

    if "hub" in registry.disabled:
        return
    groups = defaultdict(list)
    for action, rows in (("추가", db.new), ("삭제", db.deleted), ("수정", db.dirty)):
        for r in rows:
            if (
                not isinstance(
                    r,
                    (
                        Bookmark,
                        WidgetInstance,
                        DockRecord,
                        AppDocument,
                        BookmarkLayout,
                        DeviceGrid,
                        DockHub,
                    ),
                )
                or not r.user_id
            ):
                continue
            description = details(r, action)
            if description:
                for item in (
                    description if isinstance(description, list) else [description]
                ):
                    groups[r.user_id].append(dict(action=action, **item))
    for uid, rows in groups.items():
        if len(rows) > 100:
            rows = rows[:99] + [
                dict(
                    kind="일괄",
                    title="추가 변경",
                    detail=f"{len(rows) - 99}건",
                    action="일괄",
                )
            ]
        db.add(
            DockRecord(
                user_id=uid,
                key="changes:" + new_id(),
                data={"rows": rows},
                at=time.time(),
            )
        )
