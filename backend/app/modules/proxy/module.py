from sqlalchemy import select

from . import router, sync
from app.db.models import ProxySource
from app.modules.base import Module, Section, Widget
from app.schemas.proxy import SourceData
from app.services.proxy_sync import run_due


def sources(db, user):
    if user.role != 'admin':
        return {}
    return dict(db.execute(select(ProxySource.id, ProxySource.name)).all())


definition = Module(
    'proxy', '프록시', routers=(router.router, sync.router), settings=SourceData, jobs=(run_due,),
    sections=(Section('sync', 40, True), Section('import', 60, True)),
    widgets=(Widget('proxy.changes', '프록시 변경 감지', sources=sources, admin_only=True),),
)
