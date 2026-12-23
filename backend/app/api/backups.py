from app.core.payload import read_payload
import asyncio
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool
from app.api.dependencies import require_mutation_header, require_user
from app.db.models import Bookmark, Category, Tab, User
from app.db.session import SessionLocal
from app.schemas.backups import ExportData, ImportApply
from app.services import backups
from app.services.browser_bookmarks import parse_bookmarks
from app.services.library import allowed_link_ids
from app.services.proxy import url_key

router=APIRouter(prefix='/api',dependencies=[Depends(require_user)])
upload_slots = asyncio.Semaphore(1)

@router.post('/backups/export',dependencies=[Depends(require_mutation_header)])
def export(payload:ExportData,user:User=Depends(require_user)):
    if payload.include_settings and user.role!='admin':raise HTTPException(403,'공통 설정은 관리자만 내보낼 수 있습니다.')
    with SessionLocal() as db:
        document=backups.export_document(db,user,payload.include_images,payload.include_settings,payload.include_today,payload.include_apps,payload.include_files)
    if payload.encrypted:document=backups.encrypt_document(document,payload.password)
    data=backups.serialized(document)
    if len(data)>backups.MAX_DOCUMENT:raise HTTPException(413,'백업이 너무 큽니다. GIF 포함을 해제한 뒤 다시 시도해 주세요.')
    return Response(data,media_type='application/json',headers={'Content-Disposition':'attachment; filename="catppuccindock'+('-encrypted' if payload.encrypted else '')+'.json"'})

class PreviewData(BaseModel):
    model_config=ConfigDict(extra='forbid')
    document:dict
    password:str=Field(default='',max_length=256)

class BrowserData(BaseModel):
    model_config=ConfigDict(extra='forbid')
    html:str=Field(max_length=5*1024*1024)


def preview(user,payload,kind):
    if kind=='backup':document=backups.open_document(payload.document,payload.password);skipped=0
    else:
        document,skipped=parse_bookmarks(payload.html)
        document=backups.open_document(document,'')
    options = {}
    with SessionLocal.begin() as db:
        if kind == "browser":
            from app.services.browser_bookmarks import existing_urls
            existing = existing_urls(db, user)
            options["destinations"] = [
                {"id": category_id, "name": name, "tab": tab_name}
                for category_id, name, tab_name in db.execute(
                    select(Category.id, Category.name, Tab.name).join(Tab, Category.tab_id == Tab.id)
                    .where(Category.user_id == user.id, Tab.user_id == user.id)
                    .order_by(Tab.position, Tab.id, Category.position, Category.id)
                )
            ]
        else:
            existing = {url_key(url) for url in db.scalars(select(Bookmark.url).where(Bookmark.user_id==user.id))}
        rows=backups.entries(document,existing,allowed_link_ids(db,user))
        preview_id=backups.stage(db,user,kind,document)
    seen=set();duplicates=0
    for row in rows:
        key=url_key(row['url'])
        row['duplicate_in_file']=key in seen
        if row['duplicate_in_file'] or row['existing']:duplicates+=1
        seen.add(key)
    incoming = {url_key(row['url']) for row in rows if not row['restricted']}
    later_count = sum(link.get('later_position') is not None for tab in document['tabs']
                      for category in tab['categories'] for link in category['links'])
    bundle=(document.get("workspace") or {}).get("bundle")
    return {**options,'sections':dict(apps=len(bundle["desk"]["apps"]),boards=len(bundle["desk"]["boards"]),flows=len(bundle["graphs"]),files=len(bundle["files"]),**({"personal":sum(len(v) for k,v in bundle["personal"]["prefs"].items() if k=="feature_pins" or isinstance(v,dict) and k not in ("scene","briefing","utility"))} if bundle.get("personal") else {})) if bundle else None,'tasks':len(document['tasks']) if document.get('tasks') is not None else None,
        'apps':{k:len(v) for k,v in document['workspace']['apps'].items()} if document.get('workspace') else None,
        'saved':later_count, 'widgets':len(document.get('widgets', [])),
        'changes':{'new':len(incoming-existing), 'kept':len(existing & incoming), 'missing':len(existing-incoming)},
        'preview_id':preview_id,'kind':kind,'tabs':len(document['tabs']),'categories':sum(len(tab['categories']) for tab in document['tabs']),
        'bookmarks':len(rows),'images':len(document['images']),'icons':len(document.get('icons', [])),'has_settings':bool(document['settings']),'duplicates':duplicates,
        'restricted':sum(row['restricted'] for row in rows),'skipped':skipped,'entries':rows}

@router.post('/backups/import-preview',dependencies=[Depends(require_mutation_header)])
async def backup_preview(request:Request,user:User=Depends(require_user)):
    async with upload_slots:
        try:payload=PreviewData.model_validate(await read_payload(request,backups.MAX_DOCUMENT+1024))
        except ValidationError as error:raise HTTPException(422,'백업 파일과 암호를 확인해 주세요.') from error
        return await run_in_threadpool(preview,user,payload,'backup')

@router.post('/browser-bookmarks/preview',dependencies=[Depends(require_mutation_header)])
async def browser_preview(request:Request,user:User=Depends(require_user)):
    async with upload_slots:
        try:payload=BrowserData.model_validate(await read_payload(request,7*1024*1024))
        except ValidationError as error:raise HTTPException(422,'브라우저 북마크 HTML 파일을 확인해 주세요.') from error
        return await run_in_threadpool(preview,user,payload,'browser')

@router.post('/backups/import',dependencies=[Depends(require_mutation_header)])
def backup_import(payload:ImportApply,user:User=Depends(require_user)):
    return imported(user,payload,"backup")

def imported(user,payload,kind):
    from app.modules.hub.portability.bundles import capture,record
    with SessionLocal.begin() as db:
        before=capture(db,user.id)
        result=backups.apply(db,user,payload,kind)
        record(db,user.id,before,"브라우저 가져오기" if kind=="browser" else "백업 가져오기")
        return result

class BrowserImport(ImportApply):
    category_id: str | None = Field(None, min_length=1, max_length=36)


@router.post('/browser-bookmarks/import',dependencies=[Depends(require_mutation_header)])
def browser_import(payload:BrowserImport,user:User=Depends(require_user)):
    if payload.mode!='merge' or payload.apply_settings or payload.apply_apps:raise HTTPException(422,'브라우저 북마크는 선택한 항목을 병합하여 가져옵니다.')
    return imported(user,payload,"browser")

@router.get('/browser-bookmarks/export')
def browser_export(user:User=Depends(require_user)):
    from html import escape
    with SessionLocal() as db:document=backups.export_document(db,user,False,False)
    lines=['<!DOCTYPE NETSCAPE-Bookmark-file-1>','<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">','<TITLE>CatppuccinDock</TITLE>','<H1>CatppuccinDock</H1>','<DL><p>']
    for tab in document['tabs']:
        lines.extend(['<DT><H3>'+escape(tab['name'])+'</H3>','<DL><p>'])
        for category in tab['categories']:
            lines.extend(['<DT><H3>'+escape(category['name'])+'</H3>','<DL><p>'])
            for link in category['links']:lines.append('<DT><A HREF="'+escape(link['url'],quote=True)+'">'+escape(link['name'])+'</A>')
            lines.append('</DL><p>')
        lines.append('</DL><p>')
    lines.append('</DL><p>')
    return Response('\n'.join(lines),media_type='text/html',headers={'Content-Disposition':'attachment; filename="bookmarks.html"','Content-Security-Policy':"default-src 'none'; sandbox"})

class BrowserComparison(BaseModel):
    preview_id: str = Field(min_length=1,max_length=64)
    revision: str = Field("",max_length=64)
    apply: bool = False
    choices: dict[str,bool] = Field(default_factory=dict,max_length=20000)


@router.post("/browser-bookmarks/compare",dependencies=[Depends(require_mutation_header)])
def browser_compare(payload:BrowserComparison,user:User=Depends(require_user)):
    from app.services.bookmark_sync import plan
    with SessionLocal.begin() as db:
        return plan(db,user,payload)
