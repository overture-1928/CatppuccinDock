from sqlalchemy import select

from . import footer, router
from app.db.models import FooterMetric
from app.modules.base import Module, Section, Widget
from app.services import monitoring as checks
from app.services.footer import run_due


def metrics(db, user):
    return {row.id: row.config['name'] for row in db.scalars(select(FooterMetric))
            if row.config['enabled'] and (row.config['audience'] == 'all' or user.role == 'admin')}


definition = Module(
    'monitoring', '모니터링', routers=(router.router, footer.router),
    jobs=(run_due,), start=checks.start, stop=checks.stop, settings=router.MonitorData,
    sections=(Section('footer', 20, True), Section('monitoring', 30, True)),
    widgets=(
        Widget('monitoring.status', '북마크 서비스 상태'),
        Widget('monitoring.metric', '모니터링 지표', sources=metrics),
    ),
)
