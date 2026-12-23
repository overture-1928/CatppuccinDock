"""Owner-only operations on existing bookmark rows, using the regular undo stack."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, HttpUrl
from sqlalchemy import select
from app.api.dependencies import require_mutation_header, require_user
from app.db.session import SessionLocal
from app.db.models import Bookmark, DockHub, User, new_id
from app.services.aliases import alias_rows
from app.services.library import shared_links_for_bookmarks
from app.services.trash import columns, remember
from ..schemas import Strict, Key

router = APIRouter(
    prefix="/api/hub/sites", dependencies=[Depends(require_mutation_header)]
)


class Destination(Strict):
    before: str = Field(min_length=1, max_length=2048)
    after: HttpUrl = Field(max_length=2048)


class Relocation(Strict):
    changes: dict[Key, Destination] = Field(min_length=1, max_length=500)


@router.post("/relocate")
def relocate(payload: Relocation, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        ids = set(payload.changes)
        rows = list(
            db.scalars(
                select(Bookmark)
                .where(Bookmark.user_id == user.id, Bookmark.id.in_(ids))
                .order_by(Bookmark.id)
                .with_for_update()
            )
        )
        if len(rows) != len(ids) or shared_links_for_bookmarks(db, list(ids)):
            raise HTTPException(409, "변경할 수 있는 개인 북마크를 다시 확인하세요.")
        if any(row.id not in ids for row in alias_rows(db, user.id, list(ids))):
            raise HTTPException(409, "연결된 별칭도 함께 선택하세요.")
        hub = db.get(DockHub, user.id)
        aliases = hub.settings.get("aliases", {}) if hub else {}
        targets = {}
        before = [columns(row) for row in rows]
        for row in rows:
            change = payload.changes[row.id]
            if row.url != change.before:
                raise HTTPException(
                    409, "미리보기 후 주소가 변경되었습니다. 새로고침하세요."
                )
            if change.after.username is not None or change.after.password is not None:
                raise HTTPException(422, "인증정보가 포함된 주소는 사용할 수 없습니다.")
            url = str(change.after)
            group = aliases.get(row.id)
            if group and targets.setdefault(group, url) != url:
                raise HTTPException(409, "같은 별칭 그룹에는 같은 주소를 지정하세요.")
            row.url = url
        db.flush()
        undo = remember(
            db,
            user.id,
            "bookmark-edit",
            f"북마크 {len(rows)}개 주소 이전",
            dict(before=before, after=[columns(row) for row in rows]),
        )
        return dict(changed=len(rows), undo_id=undo)


class Detach(Strict):
    group: Key


@router.post("/{key}/detach")
def detach(key: Key, payload: Detach, user: User = Depends(require_user)):
    with SessionLocal.begin() as db:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        hub = db.get(DockHub, user.id, with_for_update=True)
        aliases = dict(hub.settings.get("aliases", {})) if hub else {}
        if not hub or aliases.get(key) != payload.group:
            raise HTTPException(409, "이미 분리되었거나 별칭이 변경되었습니다.")
        del aliases[key]
        remaining = [k for k, v in aliases.items() if v == payload.group]
        if len(remaining) == 1:
            del aliases[remaining[0]]
        hub.settings = dict(hub.settings, aliases=aliases)
        hub.revision = new_id()
        return {"ok": True}


def attach_template(db, bookmark, url):
    """Keep the new bookmark and its optional prompt in one transaction."""
    from pydantic import ValidationError
    from .desk import Desk, STATE, active, persist
    from ..automation.flows import locked

    if not active() or "{value}" not in url:
        raise HTTPException(422, "입력 주소에는 {value}가 필요합니다.")
    row = locked(db, bookmark.user_id, STATE)
    data = dict(row.data)
    utility = dict(data.get("utility", {}))
    sites = dict(utility.get("sites", {}))
    sites[bookmark.id] = [dict(primary=True, name=bookmark.name[:80], url=url)]
    data["utility"] = dict(utility, sites=sites)
    try:
        prefs = Desk.model_validate(data)
    except ValidationError:
        raise HTTPException(422, "입력 주소 형식과 바로가기 개수를 확인하세요.")
    persist(row, prefs)
