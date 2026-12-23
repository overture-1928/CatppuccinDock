"""Apply a reviewed, additive dock manifest in one user-scoped transaction."""

import hashlib, json, re
import yaml
from fastapi import Depends, HTTPException
from pydantic import Field, ValidationError
from sqlalchemy import select
from app.api.dependencies import require_user
from app.db.models import User, Category, Bookmark, ServiceIntegration
from app.db.session import SessionLocal
from app.dashboard.schemas import Dashboard, WidgetInput
from app.schemas.portal import BookmarkData
from ..schemas import Strict, Name, Key
from ..workspace.wave import router, write, Dock, FrameStyle
from ..automation.flows import locked


class Link(Strict):
    name: Name
    category: Key
    url: str = Field(min_length=1, max_length=2048)


class Service(Strict):
    id: Key
    name: Name
    enabled: bool


class Manifest(Strict):
    skin: FrameStyle | None = None
    bookmarks: list[Link] = Field(default_factory=list, max_length=100)
    services: list[Service] = Field(default_factory=list, max_length=80)
    widgets: list[WidgetInput] = Field(default_factory=list, max_length=48)


class Plan(Strict):
    source: str = Field(min_length=1, max_length=128000)
    digest: str = Field("", max_length=64)


def _check_keys(node):
    if isinstance(node, yaml.MappingNode):
        seen = set()
        for key, value in node.value:
            if not isinstance(key, yaml.ScalarNode) or key.tag != "tag:yaml.org,2002:str" or key.value in seen:
                raise ValueError()
            seen.add(key.value)
            _check_keys(value)
    elif isinstance(node, yaml.SequenceNode):
        for child in node.value:
            _check_keys(child)


def load_safe(raw):
    depth = 0
    try:
        for i, e in enumerate(yaml.parse(raw, Loader=yaml.SafeLoader)):
            if isinstance(e, yaml.events.CollectionStartEvent):
                depth += 1
            if isinstance(e, yaml.events.CollectionEndEvent):
                depth -= 1
            if (
                i > 8000
                or depth > 16
                or getattr(e, "anchor", None)
                or getattr(e, "tag", None)
            ):
                raise ValueError()
        # Check duplicate keys before safe_load converts mappings to dicts.
        _check_keys(yaml.compose(raw, Loader=yaml.SafeLoader))
        return yaml.safe_load(raw)
    except (yaml.YAMLError,ValueError,TypeError,OverflowError,RecursionError):
        raise HTTPException(422,"YAML 구조와 중복 키를 확인하세요.") from None


def parse(raw):
    try:
        doc=Manifest.model_validate(load_safe(raw))
        if re.search(
            r'"(?:token|password|secret|authorization|api[ _-]?key)"\s*:',
            doc.model_dump_json(),
            re.I,
        ):
            raise ValueError()
        if any(not w.title or w.id for w in doc.widgets):
            raise ValueError()
        for row in doc.bookmarks:
            link = BookmarkData(category_id=row.category, name=row.name, url=row.url)
            if link.url.username or link.url.password:
                raise ValueError()
        for keys in (
            [(v.category, v.name) for v in doc.bookmarks],
            [v.id for v in doc.services],
            [v.title for v in doc.widgets],
        ):
            if len(keys) != len(set(keys)):
                raise ValueError()
        return doc
    except (yaml.YAMLError, ValueError, TypeError, OverflowError, RecursionError):
        raise HTTPException(
            422, "YAML 구조, 중복, 이름, 주소와 비밀 정보 포함 여부를 확인하세요."
        ) from None


@router.post("/manifest", dependencies=write)
def manifest(body: Plan, user: User = Depends(require_user)):
    from app.dashboard.service import rows_for, snapshot, replace

    doc = parse(body.source)
    with SessionLocal() as db:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        old = snapshot(rows_for(db, user.id))
        dashboard = Dashboard.model_validate(old)
        diff = []
        versions = [old["revision"]]
        for v in doc.bookmarks:
            category = db.scalar(
                select(Category).where(
                    Category.id == v.category, Category.user_id == user.id
                )
            )
            if not category:
                raise HTTPException(404, "내 카테고리 ID를 확인하세요.")
            url = str(BookmarkData(category_id=v.category, name=v.name, url=v.url).url)
            prev = db.scalar(
                select(Bookmark).where(
                    Bookmark.user_id == user.id,
                    Bookmark.category_id == v.category,
                    Bookmark.url == url,
                )
            )
            if prev:
                continue
            db.add(
                Bookmark(
                    user_id=user.id,
                    **{
                        **BookmarkData(
                            category_id=v.category, name=v.name, url=v.url
                        ).model_dump(exclude={"annotation", "url"}),
                        "url": url,
                    },
                )
            )
            diff.append("북마크 추가 · " + category.name + " / " + v.name + " · " + url)
        for v in doc.services:
            s = db.scalar(
                select(ServiceIntegration)
                .where(
                    ServiceIntegration.user_id == user.id, ServiceIntegration.id == v.id
                )
                .with_for_update()
            )
            if not s:
                raise HTTPException(404, "내 서비스 ID를 확인하세요.")
            versions.append(s.revision)
            if (s.config["name"], s.config.get("enabled")) == (v.name, v.enabled):
                continue
            diff.append(
                "연동 · "
                + s.config["name"]
                + " → "
                + v.name
                + (" 켜기" if v.enabled else " 끄기")
            )
            s.config = {**s.config, "name": v.name, "enabled": v.enabled}
            import secrets

            s.revision = secrets.token_hex(16)
            s.result, s.error, s.checked_at, s.next_check = {}, "", None, 0
        if doc.skin:
            from app.db.models import new_id
            import time

            record = locked(db, user.id, "wave:dock")
            dock = Dock.model_validate(record.data)
            versions.append(dock.revision)
            if dock.skin != doc.skin:
                diff.append("독 테두리와 모서리 · 테마 적용")
                dock.skin = doc.skin
                dock.revision = new_id()
                record.data = dock.model_dump()
                record.at = time.time()
        if doc.widgets:
            for w in doc.widgets:
                matches = [
                    i
                    for i, item in enumerate(dashboard.widgets)
                    if item.title == w.title
                ]
                if len(matches) > 1:
                    raise HTTPException(409, "같은 이름의 위젯을 먼저 정리하세요.")
                if matches:
                    i = matches[0]
                    prev = dashboard.widgets[i]
                    w.id = prev.id
                    if w == prev:
                        continue
                    dashboard.widgets[i] = w
                else:
                    dashboard.widgets.append(w)
                diff.append(
                    ("위젯 변경 · " if matches else "위젯 추가 · ")
                    + w.title
                    + " · "
                    + w.widget_type
                )
            try:
                replace(db, user, dashboard)
            except ValidationError:
                raise HTTPException(422, "위젯 구성을 확인하세요.") from None
        digest = hashlib.sha256(
            json.dumps([user.id, body.source, versions, diff]).encode()
        ).hexdigest()
        if body.digest:
            if digest != body.digest:
                raise HTTPException(409, "구성이 달라졌습니다. 다시 검토하세요.")
            db.commit()
        else:
            db.rollback()
        return dict(digest=digest, diff=diff)
