"""Portable configuration backups, password encryption and owned import plans."""
import base64
import hashlib
import json
import secrets
import time
from threading import BoundedSemaphore
from datetime import datetime, timezone

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import delete, func, select

from app.core.security import cipher
from app.db.models import BackgroundImage, Bookmark, SavedBookmark, TodayTask, Category, OperationPreview, PersonalPreference, Setting, SharedLink, SharedPlacement, Tab, User, UploadedIcon, WidgetInstance
from app.schemas.backups import BackupDocument
from app.dashboard.layouts import stack_groups
from app.dashboard.schemas import MAX_NEW_WIDGETS, MAX_SAVED_WIDGETS, SavedWidget
from app.services.media.backgrounds import MAX_FILES, inspect_gif
from app.services.media import media_policy, storage, uploaded_icons
from app.services.icons import validate_icon
from app.services.library import allowed_link_ids
from app.services.proxy import url_key
from app.services.trash import erase, remember, snapshot

MAX_DOCUMENT = 384*1024*1024
crypto_slots = BoundedSemaphore(1)
AAD = b'CatppuccinDock.backup.v1/AES-256-GCM/scrypt-131072-8-1'

def encode(data): return base64.b64encode(data).decode('ascii')
def decode(data): return base64.b64decode(data, validate=True)
def serialized(data): return json.dumps(data, ensure_ascii=False, separators=(',',':')).encode()

def password_key(password, salt):
    with crypto_slots:
        return Scrypt(salt=salt, length=32, n=131072, r=8, p=1).derive(password.encode('utf-8'))

def encrypt_document(document, password):
    salt, nonce = secrets.token_bytes(16), secrets.token_bytes(12)
    body = AESGCM(password_key(password,salt)).encrypt(nonce,serialized(document),AAD)
    return {'format':'CatppuccinDock.encrypted','version':1,'cipher':'AES-256-GCM','kdf':'scrypt-131072-8-1','salt':encode(salt),'nonce':encode(nonce),'ciphertext':encode(body)}

def unseal(document, password):
    if not isinstance(document,dict): raise HTTPException(422,'올바른 백업 JSON을 선택해 주세요.')
    if document.get('format')=='CatppuccinDock.encrypted':
        try:
            if not password or len(password)>256 or document.get('version')!=1 or document.get('cipher')!='AES-256-GCM' or document.get('kdf')!='scrypt-131072-8-1':
                raise ValueError('Invalid envelope')
            salt,nonce = decode(document['salt']),decode(document['nonce'])
            if len(salt)!=16 or len(nonce)!=12: raise ValueError('Invalid envelope')
            document = json.loads(AESGCM(password_key(password,salt)).decrypt(nonce,decode(document['ciphertext']),AAD))
        except (ValueError,TypeError,KeyError,InvalidTag,RecursionError) as error:
            raise HTTPException(422,'암호가 올바르지 않거나 백업 파일이 손상되었습니다.') from error
    return document

def open_document(document,password):
    document=unseal(document,password)
    try:
        validated = BackupDocument.model_validate(document)
        for tab in validated.tabs:
            for category in tab.categories:
                for link in category.links: validate_icon(link.icon, uploaded_keys={icon.key for icon in validated.icons})
        for image in validated.images: inspect_gif(decode(image.data))
        for icon in validated.icons:
            uploaded_icons.icon_id(icon.key)
            uploaded_icons.inspect(decode(icon.data))
        result = validated.model_dump(mode='json')
        if validated.workspace:
            from app.modules.personal.workspace import known,validate
            if validated.workspace.bundle is not None:
                from app.modules.hub.workspace.workbench import Bundle
                result["workspace"]["bundle"]=Bundle.model_validate(validated.workspace.bundle).model_dump(mode="json")
            if len(validated.workspace.widget_ids)!=len(validated.widgets):
                raise ValueError("Invalid widget index")
            for name,records in validated.workspace.apps.items():
                known(name)
                result["workspace"]["apps"][name]=validate(name,records)
        if not result['widgets']:
            result['widgets'] = list(stack_groups(tab['widgets'] for tab in result['tabs']))
        for tab in result['tabs']:
            tab.pop('widgets', None)
        return result
    except (ValueError, TypeError, OSError, SyntaxError, ValidationError, RecursionError) as error:
        raise HTTPException(422,'지원하는 CatppuccinDock 백업 형식인지 확인해 주세요.') from error

def global_settings(config):
    return {'search_engine':config['search']['default'],'search_open_mode':config['search'].get('openMode','same_tab'),'clock_format':config['clock']['format'],
        'timezone':config['clock'].get('timezone','Asia/Seoul'),'weather_location':config['temperature']['location'],
        'temperature_scale':config['temperature']['scale'],'tab_animation':config.get('tabAnimation',True),
        'bookmark_shelf_display':config.get('bookmarkShelfDisplay','labels')}

def export_document(db,user,include_images=True,include_settings=False,include_today=False,include_apps=False,include_files=False):
    data = snapshot(db, user.id, include_tasks=include_today)
    saved = sorted(data['saved'], key=lambda row: (-row['saved_at'], row['bookmark_id']))
    rank = {item['bookmark_id']: index for index, item in enumerate(saved)} if include_today else {}
    shared = {row['bookmark_id']:row['link_id'] for row in data['placements']}
    allowed = allowed_link_ids(db,user)
    images = list(db.scalars(select(BackgroundImage).where(BackgroundImage.user_id==user.id).order_by(BackgroundImage.created_at,BackgroundImage.id))) if include_images else []
    image_ids = {row.id for row in images}
    personal = db.get(PersonalPreference,user.id)
    shared_rows = {row.id:row for row in db.scalars(select(SharedLink).where(SharedLink.id.in_(allowed)))}
    link_ids = []
    def links(category_id):
        output = []
        for row in sorted((item for item in data['bookmarks'] if item['category_id']==category_id),key=lambda item:(item['position'],item['id'])):
            ref = shared.get(row['id'])
            if ref and ref not in allowed: continue
            link_ids.append(row['id'])
            output.append({key:row[key] for key in ('name','url','icon','icon_color','favorite')} | {'url':shared_rows[ref].url if ref else row['url'],'shared_link_id':ref,
                'icon': 'world' if not include_images and row['icon'].startswith('upload:') else row['icon']})
            if row['id'] in rank:
                output[-1]['later_position'] = rank[row['id']]
        return output
    document = {'format':'CatppuccinDock','version':2,'created_at':datetime.now(timezone.utc).isoformat(),
        'widgets':[{key:row[key] for key in SavedWidget.model_fields} for row in data['widgets']],
        'tabs':[{'name':tab['name'],'banner':tab['banner'],'background_key':tab['background_id'] if tab['background_id'] in image_ids else None,
            'categories':[{'name':category['name'],'links':links(category['id'])} for category in sorted(data['categories'],key=lambda row:(row['position'],row['id'])) if category['tab_id']==tab['id']]}
            for tab in sorted(data['tabs'],key=lambda row:(row['position'],row['id']))],
        'images':[{'key':row.id,'name':row.name,'data':encode(storage.read(row)),'source':row.source} for row in images],
        'settings':global_settings(db.get(Setting,'portal').value) if include_settings and user.role=='admin' else None,
        'preferences':personal.values if personal else {}}
    if include_today:
        document['version'] = 3
        document['tasks'] = [{key: task[key] for key in ('name', 'done', 'important', 'due')}
                             for task in sorted(data['tasks'], key=lambda row: (-row['created_at'], row['id']))]
    document['icons'] = []
    if include_images:
        needed = {link['icon'][7:] for tab in document['tabs'] for cat in tab['categories'] for link in cat['links'] if link['icon'].startswith('upload:')}
        own = set(db.scalars(select(UploadedIcon.id).where(UploadedIcon.user_id == user.id)))
        if len(own | needed) > uploaded_icons.MAX_FILES:
            raise HTTPException(409, '백업에 포함할 업로드 아이콘이 100개를 초과합니다. 사용하지 않는 아이콘을 정리하거나 이미지 포함을 해제해 주세요.')
        for identifier in sorted(own | needed):
            icon = uploaded_icons.find(db, 'upload:'+identifier, user)
            document['icons'].append({'key':'upload:'+icon.id, 'name':icon.name, 'data':encode(storage.read(icon))})
    if include_apps:
        from app.db.models import AppDocument, BookmarkLayout, DeviceGrid
        grids={r.device:{"revision":"","tiles":r.tiles} for r in db.scalars(select(DeviceGrid).where(DeviceGrid.user_id==user.id))}
        common=db.get(BookmarkLayout,user.id)
        grids["default"]={"revision":"","tiles":common.tiles if common else []}
        from app.modules.hub.workspace.workbench import pack
        document["workspace"]={"bundle":pack(db,user.id,include_files),"grids":grids,"widget_ids":[r["id"] for r in data["widgets"]],
            "apps":{r.app:r.records for r in db.scalars(select(AppDocument).where(AppDocument.user_id==user.id))}}
        from app.modules.hub.portability.portable import include
        include(db,user.id,document,data,link_ids)
    return document

def fingerprint(db,user_id):
    return hashlib.sha256(serialized(snapshot(db,user_id,include_tasks=True))).hexdigest()

def workspace_versions(db, user_id):
    from app.db.models import AppDocument, BookmarkLayout, DeviceGrid,DockRecord
    from app.modules.hub.content.forge import file_meta
    return {
        "workbench":{r.key:r.data.get("revision") for r in db.scalars(select(DockRecord).where(DockRecord.user_id==user_id,DockRecord.key.in_(["forge","graphs","desk","study","attachments"])))},
        "files":file_meta(db,user_id),
        "apps": dict(db.execute(select(AppDocument.app, AppDocument.revision).where(
            AppDocument.user_id == user_id)).all()),
        "devices": dict(db.execute(select(DeviceGrid.device, DeviceGrid.revision).where(
            DeviceGrid.user_id == user_id)).all()),
        "default": db.scalar(select(BookmarkLayout.revision).where(BookmarkLayout.user_id == user_id)),
    }


def stage(db,user,kind,document):
    if document.get("workspace"):
        # This snapshot stays inside the encrypted server-side preview, never in the export.
        document = {**document, "_versions": workspace_versions(db, user.id)}
    db.execute(delete(OperationPreview).where(OperationPreview.expires_at < time.time()))
    db.execute(delete(OperationPreview).where(OperationPreview.user_id==user.id, OperationPreview.kind==kind))
    row = OperationPreview(id=secrets.token_urlsafe(24),user_id=user.id,kind=kind,payload_encrypted=cipher().encrypt(serialized(document)).decode(),fingerprint=fingerprint(db,user.id),expires_at=time.time()+600)
    db.add(row);db.flush()
    return row.id

def entries(document, existing=None, allowed=None):
    result=[]
    for tab in document['tabs']:
        for category in tab['categories']:
            for link in category['links']:
                ref=link.get('shared_link_id')
                result.append({'id':str(len(result)),'name':link['name'],'url':link['url'],'path':tab['name']+' / '+category['name'],
                    'existing':url_key(link['url']) in (existing or set()),'restricted':bool(ref and ref not in (allowed or set()))})
    return result

def import_tasks(db, user_id, tasks):
    # Keep deliberately repeated tasks, but make repeated merges idempotent.
    from collections import defaultdict
    existing = defaultdict(list)
    for row in db.scalars(select(TodayTask).where(TodayTask.user_id==user_id).order_by(TodayTask.created_at,TodayTask.id.desc())):
        existing[(row.name,row.done,row.important,row.due)].append(row)
    count = sum(map(len, existing.values()))
    result = []
    now = time.time()
    for index, task in enumerate(tasks):
        key = tuple(task[field] for field in ('name', 'done', 'important', 'due'))
        if existing[key]:
            result.append(existing[key].pop())
            continue
        count += 1
        if count > 200:
            raise HTTPException(409, '가져오면 할 일이 200개를 넘습니다. 기존 목록을 먼저 정리해 주세요.')
        result.append(TodayTask(user_id=user_id, created_at=now-index/1000, **task))
        db.add(result[-1])
    db.flush()
    return [r.id for r in result]


def apply(db,user,payload,kind):
    media_config=media_policy.policy(db,locked=True)
    db.scalar(select(User).where(User.id==user.id).with_for_update())
    row=db.scalar(select(OperationPreview).where(OperationPreview.id==payload.preview_id,OperationPreview.user_id==user.id,OperationPreview.kind==kind).with_for_update())
    if not row or row.expires_at < time.time():raise HTTPException(409,'미리 보기가 만료되었습니다. 파일을 다시 선택해 주세요.')
    if row.fingerprint!=fingerprint(db,user.id):raise HTTPException(409,'북마크 목록이 변경되었습니다. 다시 미리 보기를 실행해 주세요.')
    document=json.loads(cipher().decrypt(row.payload_encrypted.encode()))
    if (payload.apply_apps or payload.sections) and document.get("workspace") and document.get("_versions") != workspace_versions(db, user.id):
        raise HTTPException(409, "앱 기록이나 위젯 배치가 변경되었습니다. 미리 보기를 다시 실행하세요.")
    if payload.sections and (kind not in ("backup","passage") or not (document.get("workspace") or {}).get("bundle")):
        raise HTTPException(422,"통합 백업 파일을 선택하세요.")
    from app.modules.hub.portability.portable import restore
    if payload.sections_only:
        if not payload.sections:raise HTTPException(422,"복원할 항목을 선택하세요.")
        from app.modules.hub.workspace.workbench import unpack
        unpack(db,user,document["workspace"],payload.sections,payload.mode,{})
        restore(db,user,document,payload)
        db.delete(row)
        return {"added":0,"duplicates":0,"restricted":0,"undo_id":None}
    if payload.apply_settings and (user.role!='admin' or not document.get('settings')):raise HTTPException(403,'공통 포털 설정은 관리자만 복원할 수 있습니다.')
    valid_ids={item['id'] for item in entries(document)}
    chosen=set(payload.selected_ids) if payload.selected_ids is not None else valid_ids
    if not chosen.issubset(valid_ids):raise HTTPException(422,'미리 보기에 없는 항목이 선택되었습니다.')
    if kind == "browser":
        from .browser_bookmarks import apply_selection
        result = apply_selection(db, user, document, chosen, payload.category_id)
        db.delete(row)
        return result
    with_tasks = document.get('tasks') is not None
    previous=snapshot(db,user.id,include_tasks=with_tasks) if payload.mode=='replace' else None
    if previous:erase(db,previous)
    task_ids=import_tasks(db, user.id, document['tasks']) if with_tasks else None
    tab_ids,link_ids=[],{}
    inserted=[]
    widgets = document.get('widgets', [])
    if widgets:
        # Hub modules load backups during registry discovery. Widget validation needs
        # the completed registry and is only used when actually restoring widgets.
        from app.dashboard.service import validate as validate_widget
        existing_layouts = list(db.scalars(select(WidgetInstance.layout).where(WidgetInstance.user_id == user.id)))
        limit = MAX_NEW_WIDGETS if existing_layouts else MAX_SAVED_WIDGETS
        if len(existing_layouts) + len(widgets) > limit:
            raise HTTPException(409, '합치면 개인 대시보드의 위젯 한도를 초과합니다.')
        bottom = max((layout['y'] + layout['h'] for layout in existing_layouts), default=0)
        choices = {}
        for widget in stack_groups([widgets], bottom):
            values = validate_widget(db, user, SavedWidget.model_validate(widget), restoring=True, choices=choices)
            created=WidgetInstance(user_id=user.id, **values)
            db.add(created)
            inserted.append(created)
        db.flush()
    if payload.sections:
        from app.modules.hub.workspace.workbench import unpack
        unpack(db,user,document["workspace"],payload.sections,payload.mode,{k:w.id for k,w in zip(document["workspace"]["widget_ids"],inserted)})
    if payload.apply_apps:
        workspace=document.get("workspace")
        if kind not in ("backup","passage") or not workspace:
            raise HTTPException(422,"통합 백업 파일을 선택하세요.")
        restore_apps(db,user,workspace,inserted,payload.mode)
    custom_icons={}
    for icon in document.get('icons', []):
        raw = decode(icon['data'])
        current = uploaded_icons.store(db, user, raw, icon['name'])
        custom_icons[icon['key']] = 'upload:'+current.id
    images={}
    for image in document.get('images',[]):
        raw=decode(image['data']);digest=hashlib.sha256(raw).hexdigest()
        current=db.scalar(select(BackgroundImage).where(BackgroundImage.user_id==user.id,BackgroundImage.sha256==digest))
        if not current:
            if db.scalar(select(func.count()).select_from(BackgroundImage).where(BackgroundImage.user_id==user.id))>=MAX_FILES:
                raise HTTPException(409,'GIF 저장 한도를 초과합니다. 미사용 배경을 정리한 뒤 다시 시도해 주세요.')
            media_policy.check_storage(db,user,media_config,len(raw))
            width,height,frames=inspect_gif(raw)
            current=BackgroundImage(user_id=user.id,name=image['name'],sha256=digest,byte_size=len(raw),width=width,height=height,frames=frames,source=image.get('source'))
            storage.write(db,current,raw)
            db.add(current);db.flush()
        images[image['key']]=current.id
    existing = {}
    for link_id, url in db.execute(select(Bookmark.id, Bookmark.url).where(Bookmark.user_id == user.id).order_by(Bookmark.id)):
        existing.setdefault(url_key(url), link_id)
    pending_saved = {}
    already_saved = set(db.scalars(select(SavedBookmark.bookmark_id).where(SavedBookmark.user_id == user.id)))
    allowed=allowed_link_ids(db,user)
    added,duplicates,restricted,index=0,0,0,0
    tabs=list(db.scalars(select(Tab).where(Tab.user_id==user.id).order_by(Tab.position,Tab.id)))
    for item in document['tabs']:
        tab=next((value for value in tabs if value.name==item['name']),None) if payload.mode=='merge' else None
        if not tab:
            tab=Tab(user_id=user.id,name=item['name'],banner=item['banner'],background_id=images.get(item.get('background_key')),position=len(tabs))
            db.add(tab);db.flush();tabs.append(tab)
        tab_ids.append(tab.id)
        categories=list(db.scalars(select(Category).where(Category.tab_id==tab.id).order_by(Category.position,Category.id)))
        for group in item['categories']:
            category=next((value for value in categories if value.name==group['name']),None) if payload.mode=='merge' else None
            if not category:
                category=Category(user_id=user.id,tab_id=tab.id,name=group['name'],position=len(categories));db.add(category);db.flush();categories.append(category)
            position=db.scalar(select(func.max(Bookmark.position)).where(Bookmark.category_id==category.id))
            position=0 if position is None else position+1
            for link in group['links']:
                key=str(index);index+=1
                if key not in chosen:continue
                ref=link.get('shared_link_id')
                if ref and ref not in allowed:restricted+=1;continue
                url=db.get(SharedLink,ref).url if ref else str(link['url'])
                rank = link.get('later_position')
                if payload.mode=='merge' and url_key(url) in existing:
                    duplicates += 1
                    current = existing[url_key(url)]
                    link_ids[index-1] = current
                    if rank is not None and current not in already_saved:
                        pending_saved[current] = min(rank, pending_saved.get(current, rank))
                    continue
                bookmark=Bookmark(user_id=user.id,category_id=category.id,name=link['name'],url=url,icon=custom_icons.get(link['icon'], link['icon']),icon_color=link['icon_color'],favorite=link.get('favorite',False),position=min(position,10000))
                position+=1;db.add(bookmark);db.flush()
                link_ids[index-1] = bookmark.id
                existing[url_key(url)] = bookmark.id
                if rank is not None:
                    pending_saved[bookmark.id] = rank
                if ref:db.add(SharedPlacement(bookmark_id=bookmark.id,link_id=ref))
                added+=1
    now = time.time()
    for bookmark_id, rank in pending_saved.items():
        db.add(SavedBookmark(bookmark_id=bookmark_id, user_id=user.id, saved_at=now-rank/1000))
    previous_settings = None
    expected_settings = None
    if payload.apply_settings:
        from copy import deepcopy
        setting=db.scalar(select(Setting).where(Setting.key=='portal').with_for_update())
        previous_settings = deepcopy(setting.value)
        config=deepcopy(setting.value);source=document['settings']
        config['clock']['format']=source['clock_format'];config['clock']['timezone']=source['timezone']
        config['search']['default']=source['search_engine'];config['temperature']['location']=source['weather_location'];config['temperature']['scale']=source['temperature_scale']
        config['search']['openMode']=source.get('search_open_mode','same_tab')
        config['tabAnimation']=source['tab_animation']
        config['bookmarkShelfDisplay']=source.get('bookmark_shelf_display','labels')
        setting.value=config
        expected_settings = deepcopy(config)
    db.flush()
    previous_preferences = expected_preferences = None
    if document.get('preferences') is not None:
        personal=db.get(PersonalPreference,user.id)
        previous_preferences=dict(personal.values) if personal else {}
        expected_preferences={key:value for key,value in document['preferences'].items() if value is not None}
        if personal: personal.values=expected_preferences
        else: db.add(PersonalPreference(user_id=user.id,values=expected_preferences))
    changes=restore(db,user,document,payload,tab_ids,task_ids,link_ids,inserted)
    undo_id=remember(db,user.id,'replace','백업 복원 전 구성',{**changes,'previous':previous,'expected':snapshot(db,user.id,include_tasks=with_tasks),'previous_settings':previous_settings,'expected_settings':expected_settings,'previous_preferences':previous_preferences,'expected_preferences':expected_preferences}) if previous else None
    db.delete(row)
    return {'added':added,'duplicates':duplicates,'restricted':restricted,'undo_id':undo_id}

def restore_apps(db,user,workspace,inserted,mode):
    from app.db.models import AppDocument, new_id
    from app.modules.personal.workspace import validate
    from app.dashboard.bookmarks import write_grid, selected_grid
    from app.dashboard.schemas import BookmarkWrite
    for name,records in workspace["apps"].items():
        doc=db.get(AppDocument,(user.id,name))
        if doc and mode=="merge":
            ids={v["id"] for v in doc.records}
            records=doc.records+[r for r in records if r["id"] not in ids]
        if not doc:
            doc=AppDocument(user_id=user.id,app=name)
            db.add(doc)
        doc.records=validate(name,records)
        doc.count,doc.updated_at,doc.revision=len(records),time.time(),new_id()
    mapping={"widget-"+k:"widget-"+w.id for k,w in zip(workspace["widget_ids"],inserted)}
    for device,layout in workspace["grids"].items():
        key="" if device=="default" else device
        old=selected_grid(db,user,key)
        if mode=="merge" and old and old.tiles:
            continue
        tiles=[dict(t,i=mapping.get(t["i"],t["i"])) for t in layout["tiles"]
               if not t["i"].startswith("widget-") or t["i"] in mapping]
        try:
            write_grid(db,user,BookmarkWrite(revision=old.revision if old else "",tiles=tiles),key)
        except ValidationError as exc:
            raise HTTPException(422,"위젯 배치를 확인하세요.") from exc
