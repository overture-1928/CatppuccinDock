from pydantic import Field

from app.integrations.readings import Connection, number, service
from app.modules.base import Options, Widget


class StatusPage(Connection):
    slug: str = Field(default='default', pattern='^[a-zA-Z0-9_-]{1,100}$')

    def authenticated(self):
        return False


class Monitors(Options):
    limit: int = Field(6, ge=1, le=100, title='최대 표시 서비스 수')
    issues_only: bool = Field(False, title='정상 이외 상태만 표시')
    show_uptime: bool = Field(True, title='24시간 가동률 표시')


def collect(client, config, options):
    slug = config['slug']
    page = client.get('/api/status-page/' + slug)
    history = client.get('/api/status-page/heartbeat/' + slug)
    beats, uptime = history['heartbeatList'], history['uptimeList']
    rows = []
    for group in page['publicGroupList']:
        for monitor in group['monitorList']:
            key = str(monitor['id'])
            samples = beats.get(key, [])
            state = samples[-1]['status'] if samples else None
            rate = uptime.get(key + '_24')
            rows.append({'name': str(monitor['name'])[:100],
                         'status': {0: 'down', 1: 'up', 2: 'pending', 3: 'maintenance'}.get(state, 'unknown'),
                         'uptime': None if rate is None else number(rate) * 100})
            if len(rows) > 300:
                raise ValueError('too many monitors')
    return {'monitors': rows}


definition = service('kuma', 'Uptime Kuma', StatusPage, collect, (
    Widget('kuma.status', '서비스 가동 현황', Monitors, requires_integration=True, size=(6, 5)),
), position=73)
