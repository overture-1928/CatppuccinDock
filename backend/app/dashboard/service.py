import hashlib
import json

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from app.db.models import DockRecord, WidgetInstance
from app.modules.registry import registry
from .schemas import MAX_NEW_WIDGETS, SavedWidget


def rows_for(db, user_id):
    return list(db.scalars(select(WidgetInstance).where(
        WidgetInstance.user_id == user_id
    ).order_by(WidgetInstance.id)))


def snapshot(rows):
    widgets = [{'id': row.id, **{key: getattr(row, key) for key in SavedWidget.model_fields}} for row in rows]
    revision = hashlib.sha256(json.dumps(widgets, sort_keys=True).encode()).hexdigest()
    return {'widgets': widgets, 'revision': revision}


def catalog(db, user):
    items = {}
    for module in registry.active():
        connections = module.connections(db, user) if module.connections else {}
        for widget in module.widgets:
            if not registry.allowed(widget.type, user):
                continue
            items[widget.type] = {
                'name': widget.name, 'module': module.id, 'module_name': module.name,
                'version': module.version, 'schema_version': widget.schema_version,
                'options': widget.options.model_json_schema(), 'size': widget.size,
                'connections': connections if widget.requires_integration else None,
                'sources': widget.sources(db, user) if widget.sources else None,
            }
    return items


def validate(db, user, item, *, restoring=False, choices=None):
    definition = registry.allowed(item.widget_type, user)
    if restoring and not definition:
        # Keep known, disabled types restorable without granting access to them.
        candidate = registry.widgets.get(item.widget_type)
        if candidate and (not candidate.admin_only or user.role == 'admin'):
            definition = candidate
    if not definition or definition.schema_version != item.schema_version:
        raise HTTPException(422, '사용할 수 없는 위젯 또는 설정 버전입니다.')
    module = registry.modules[item.widget_type.split('.')[0]]
    data = item.model_dump(include=set(SavedWidget.model_fields))
    try:
        data['config'] = definition.options.model_validate(item.config).model_dump(mode='json')
    except ValidationError as error:
        raise HTTPException(422, '위젯 설정을 확인하세요.') from error
    if choices is None:
        choices = {}
    if definition.bind:
        definition.bind(db, user, data['config'], choices, restoring)
    for key, lookup in [('integration_id', module.connections if definition.requires_integration else None),
                        ('source_id', definition.sources)]:
        if lookup and lookup not in choices:
            choices[lookup] = lookup(db, user)
        if lookup and data[key] not in choices[lookup]:
            if restoring:
                # A portable backup never grants access to a server or metric.
                data[key] = None
            else:
                raise HTTPException(404, '사용 가능한 데이터 소스를 선택하세요.')
        elif not lookup and data[key] is not None:
            raise HTTPException(422, '이 위젯은 해당 연결을 지원하지 않습니다.')
    return data


def restore_widget(db, user, request):
    rows = rows_for(db, user.id)
    if snapshot(rows)["revision"] != request.revision:
        raise HTTPException(409, '위젯 구성이 변경되었습니다. 새로고침 후 확인하세요.')
    record = db.get(DockRecord, (user.id, "versions:deleted:widgets"))
    # Only an existing deletion record for this owner can supply the ID and data.
    entries = record.data.get("items", []) if record else []
    saved = next((v for v in entries if v.get("widget_id") == request.id), None)
    if not saved:
        raise HTTPException(404, '최근 삭제 기록을 찾을 수 없습니다.')
    if db.get(WidgetInstance, request.id) or len(rows) >= MAX_NEW_WIDGETS:
        raise HTTPException(409, '이미 복원했거나 위젯을 더 추가할 수 없습니다.')
    try:
        item = SavedWidget.model_validate(saved["data"])
    except ValidationError as error:
        raise HTTPException(422, '현재 지원하지 않는 위젯입니다.') from error
    values = validate(db, user, item)
    db.add(WidgetInstance(id=saved["widget_id"], user_id=user.id, **values))
    db.flush()
    return snapshot(rows_for(db, user.id))


def replace(db, user, request):
    rows = rows_for(db, user.id)
    if request.revision != snapshot(rows)['revision']:
        raise HTTPException(409, '다른 화면에서 위젯을 변경했습니다. 최신 구성을 불러온 뒤 다시 시도하세요.')
    # Existing large layouts can still be edited and reduced after consolidation.
    if len(request.widgets) > MAX_NEW_WIDGETS and any(item.id is None for item in request.widgets):
        raise HTTPException(422, '위젯이 48개 이상이면 새 위젯을 추가할 수 없습니다.')
    remaining = {row.id: row for row in rows}
    choices = {}
    for item in request.widgets:
        row = remaining.pop(item.id, None) if item.id else None
        if item.id and (not row or row.widget_type != item.widget_type):
            raise HTTPException(404, '내 대시보드에서 위젯을 찾을 수 없습니다.')
        # Allow layout-only saves even when a renderer, server or module is gone.
        if row and all(getattr(row, key) == getattr(item, key) for key in SavedWidget.model_fields if key != 'layout'):
            row.layout = item.layout.model_dump()
            continue
        values = validate(db, user, item, choices=choices)
        if row:
            if any(values.get(k)!=getattr(row,k) for k in ("config","title","source_id","integration_id","enabled")):
                from app.modules.hub.workspace.studio import version
                version(db,user.id,"widget",row.id,{k:getattr(row,k) for k in ("config","source_id","integration_id","title","enabled","widget_type")})
            for key, value in values.items():
                setattr(row, key, value)
        else:
            db.add(WidgetInstance(user_id=user.id, **values))
    if remaining:
        from app.modules.hub.workspace.studio import version
        for row in remaining.values():
            version(db, user.id, "deleted", "widgets",
                    {k: getattr(row, k) for k in SavedWidget.model_fields}, widget_id=row.id)
            db.flush()
        from sqlalchemy import delete
        db.execute(delete(DockRecord).where(DockRecord.user_id == user.id,
                    DockRecord.key.in_([prefix+k for k in remaining for prefix in ('versions:widget:','baseline:')])))
    for row in remaining.values():
        db.delete(row)
    db.flush()
    return snapshot(rows_for(db, user.id))
