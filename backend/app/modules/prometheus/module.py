import http.client
import math
import time
from typing import Annotated, Literal

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.api.dependencies import require_mutation_header, require_user
from app.db.models import User
from app.integrations.store import IntegrationStore
from app.integrations.readings import Connection, read, service
from app.integrations.transport import ServiceError
from app.modules.base import Options, Widget


class Prometheus(Connection):
    bearer: bool = False

    @field_validator('token')
    @classmethod
    def bearer_token(cls, value):
        if value and (not value.isascii() or ' ' in value):
            raise ValueError('invalid bearer token')
        return value

    def authenticated(self):
        return self.bearer


Window = Literal['instant', '1h', '6h', '24h']
PromQL = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1024)]


class Expression(BaseModel):
    model_config = ConfigDict(strict=True, extra='forbid')
    query: PromQL = Field('sum(up)', title='PromQL')
    unit: str = Field('', max_length=16, title='단위')
    decimals: int = Field(1, ge=0, le=5, title='소수 자릿수')

    @field_validator('query')
    @classmethod
    def query_text(cls, value):
        if not value.strip() or not value.isprintable():
            raise ValueError('invalid query')
        return value.strip()


class Query(Expression, Options):
    window: Window = Field('1h', title='표시 기간')
    limit: int = Field(3, ge=1, le=12, title='최대 시계열 수')


class Metric(Expression):
    name: str = Field(min_length=1, max_length=32, title='지표 이름')
    query: PromQL = Field(title='PromQL')

    @field_validator('name', 'unit')
    @classmethod
    def label(cls, value, info):
        if (info.field_name == 'name' and not value.strip()) or not value.isprintable():
            raise ValueError('invalid label')
        return value.strip()


class Overview(Options):
    window: Window = Field('1h', title='표시 기간')
    metrics: list[Metric] = Field([
        Metric(name='CPU', query='100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))', unit='%'),
        Metric(name='메모리', query='100 * (1 - avg(node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes))', unit='%'),
        Metric(name='디스크', query='100 * (1 - avg(node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"}))', unit='%'),
    ], min_length=1, max_length=6, title='표시 지표')


def parameters(config):
    # Cache only the ordered expressions and time window. Labels and formatting are local to the card.
    if 'metrics' in config:
        return {'queries': [metric['query'] for metric in config['metrics']], 'window': config['window']}
    return {'query': config['query'], 'window': config['window']}


def fetch(client, config, expression, window, end, *, single=False, timestamps=False, labels=False):
    query = {'query': expression, 'timeout': '5s', 'limit': 2 if single else 200 if labels else 12}
    endpoint = '/api/v1/query'
    if window != 'instant':
        duration = {'1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800}[window]
        endpoint += '_range'
        query.update(start=end - duration, end=end, step=duration // 60)
    elif single:
        query['time'] = end
    payload = client.get(endpoint, auth='Bearer ' + client.secret if config['bearer'] else None, query=query)
    if payload['status'] != 'success':
        raise ServiceError('PromQL 식과 조회 범위를 확인하세요.')
    result = payload['data']['result']
    kind = payload['data']['resultType']
    if kind == 'scalar':
        result = [{'value': result}]
    elif kind not in ('matrix', 'vector'):
        raise ServiceError('숫자를 반환하는 PromQL 식을 사용하세요.')
    if single and len(result) > 1:
        raise ServiceError('여러 시계열이 반환됐습니다. 대상을 지정하거나 sum 또는 avg로 집계하세요.')
    series = []
    for row in result[:200 if labels else 12]:
        metric = row.get('metric', {})
        samples = row['values'] if kind == 'matrix' else [row['value']]
        values = [float(pair[1]) for pair in samples[-64:]]
        if values and math.isfinite(values[-1]):
            label = metric.get('instance') or metric.get('job') or metric.get('__name__') or ''
            series.append({'label': str(label)[:100], 'values': [v if math.isfinite(v) else None for v in values]})
            if labels:
                series[-1]['labels'] = {
                    str(k)[:80]: str(v)[:160] for k,v in list(metric.items())[:48]
                    if isinstance(v,(int,str,float))
                }
            if timestamps:
                times = [float(pair[0]) for pair in samples[-64:]]
                if not all(math.isfinite(t) for t in times):
                    raise ServiceError('시계열 시각을 확인하세요.')
                series[-1]['times'] = times
    return series


def collect(client, config, options):
    window = options.get('window', 'instant')
    end = int(time.time())
    if 'queries' not in options:
        return {'series': fetch(client, config, options.get('query', 'vector(1)'), window, end, labels=options.get('labels',False))}
    # One transport deadline for the whole card. A missing exporter or bad expression
    # should never hide the other metrics or shift the labels by one position.
    results = {}
    for expression in dict.fromkeys(options['queries']):
        try:
            if time.monotonic() >= client.deadline:
                raise ServiceError('전체 조회 시간을 초과했습니다.')
            series = fetch(client, config, expression, window, end, single=True, timestamps=options.get('timestamps'))
            results[expression] = {k: v for k, v in series[0].items() if k != 'label'} if series else {'error': '데이터 없음'}
        except ServiceError as exc:
            results[expression] = {'error': str(exc)}
        except (OSError, http.client.HTTPException, KeyError, IndexError, ValueError, TypeError,
                AttributeError, OverflowError, RecursionError):
            results[expression] = {'error': '서버 연결과 응답 형식을 확인하세요.'}
    return {'metrics': [results[q] for q in options['queries']]}


definition = service('prometheus', 'Prometheus', Prometheus, collect, (
    Widget('prometheus.overview', '종합 위젯', Overview, requires_integration=True, size=(6, 4)),
    Widget('prometheus.query', 'PromQL 시계열', Query, requires_integration=True, size=(6, 4)),
), identity=('bearer',), parameters=parameters, position=70)


class Evaluation(BaseModel):
    model_config = ConfigDict(strict=True, extra='forbid')
    timestamps: bool = False
    series: bool = False
    labels: bool = False
    queries: list[PromQL] = Field(min_length=1, max_length=6)
    window: Literal['instant', '1h', '6h', '24h', '7d']

    @field_validator('queries')
    @classmethod
    def printable(cls, values):
        if not all(value.isprintable() for value in values):
            raise ValueError('invalid query')
        return values


@definition.routers[0].post('/{key}/evaluate', dependencies=[Depends(require_mutation_header)])
def evaluate(key: str, payload: Evaluation, user: User = Depends(require_user),canvas_id: str | None = None):
    """Evaluate just the PromQL blocks of a custom card, including an unsaved preview."""
    if payload.series and len(payload.queries) != 1:
        raise HTTPException(422, '시계열은 하나의 쿼리만 지정하세요.')
    if payload.labels and not payload.series:
        raise HTTPException(422, '레이블은 시계열 조회에서만 사용할 수 있습니다.')
    options = ({'query': payload.queries[0], 'window': payload.window, **({'labels': True} if payload.labels else {})} if payload.series
               else payload.model_dump(exclude_defaults=True))
    return read(IntegrationStore('prometheus'), user, key, None, collect, None, options=options,canvas_id=canvas_id)
