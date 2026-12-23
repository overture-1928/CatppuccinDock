"""Write private annotations within the bookmark's owner-locked transaction."""

from fastapi import HTTPException
from pydantic import ValidationError

from app.db.models import DockHub, new_id
from app.modules.hub.schemas import Extensions
from app.schemas.portal import AnnotationChange


def update_annotation(db, user_id, bookmark_id, change: AnnotationChange | None):
    if not change:
        return None

    hub = db.get(DockHub, user_id)
    settings = (hub.settings if hub else {}) or {}
    extra = dict(settings.get("extra", {}))
    before, after = change.before, change.after
    updated = False
    for field, key, default in (("tags", "tags", []), ("note", "notes", "")):
        old, new = getattr(before, field), getattr(after, field)
        if old == new:
            continue
        values = dict(extra.get(key, {}))
        if values.get(bookmark_id, default) != old:
            raise HTTPException(
                409, "같은 항목을 다른 화면에서 수정했습니다. 태그와 메모를 확인해 주세요.",
                headers={"X-Dock-Issue": "annotation-conflict"},
            )
        if new:
            values[bookmark_id] = new
        else:
            values.pop(bookmark_id, None)
        extra[key] = values
        updated = True
    if not updated:
        return None

    try:
        Extensions.model_validate(extra)
    except ValidationError as exc:
        raise HTTPException(422, "태그나 메모의 길이와 저장 가능한 항목 수를 확인하세요.") from exc
    if not hub:
        hub = DockHub(user_id=user_id)
        db.add(hub)
    hub.settings = {**settings, "extra": extra}
    hub.revision = new_id()
    # Only fields that changed participate in subsequent undo and redo checks.
    return change.model_dump()
