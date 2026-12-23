from base64 import b64encode
from typing import Literal

from pydantic import Field

from app.integrations.readings import Connection, number, service
from app.modules.base import Options, Widget


class AdGuard(Connection):
    username: str = Field(min_length=1, max_length=128, pattern=r'^[^:\x00-\x1f]+$')


class Dns(Options):
    metric: Literal['ratio', 'queries', 'blocked', 'latency'] = Field('ratio', title='대표 지표')
    show_trend: bool = Field(True, title='DNS 요청 추이 표시')


def collect(client, config, options):
    credentials = b64encode((config['username'] + ':' + client.secret).encode()).decode()
    stats = client.get('/control/stats', auth='Basic ' + credentials)
    total = number(stats['num_dns_queries'])
    blocked = number(stats['num_blocked_filtering'])
    return {'queries': total, 'blocked': blocked, 'ratio': blocked * 100 / total if total else 0,
            'latency': number(stats['avg_processing_time']) * 1000,
            'trend': [number(v) for v in stats.get('dns_queries', [])[-96:]]}


definition = service('adguard', 'AdGuard Home', AdGuard, collect, (
    Widget('adguard.dns', 'DNS 요청과 차단 비율', Dns, requires_integration=True, size=(4, 4)),
), identity=('username',), position=71)
