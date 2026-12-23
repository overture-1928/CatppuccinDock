import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import test_auth as legacy
from test_auth import HEADERS
from app.main import app
from app.db.models import ServiceIntegration
from app.db.session import SessionLocal
from app.integrations.transport import Client
from app.modules.registry import registry


class ServiceWidgets(unittest.TestCase):
    tearDown = legacy.AuthenticationTests.tearDown
    setup_owner = legacy.AuthenticationTests.setup_owner

    def setUp(self):
        legacy.AuthenticationTests.setUp(self)
        self.setup_owner()
        self.tab = '/api/dashboard/tabs/' + self.client.get('/api/portal').json()['tabs'][0]['id']
        self.base = {'name': 'Media', 'base_url': 'https://media.example.test'}
        self.secret = 'fixture-key-not-returned'

    def create(self, provider, **kwargs):
        root = '/api/integrations/' + provider
        response = self.client.post(root, headers=HEADERS, json=self.base | kwargs)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn(self.secret, response.text)
        return root + '/' + response.json()['id']

    def save(self, path, kind, options, status=200):
        snapshot = self.client.get(self.tab).json()
        item = {'widget_type': kind, 'integration_id': path.split('/')[-1], 'config': options,
                'layout': {'x': 0, 'y': 0, 'w': 4, 'h': 3}}
        response = self.client.put(self.tab, json=dict(snapshot, widgets=[item]), headers=HEADERS)
        self.assertEqual(response.status_code, status, response.text)
        if status == 200:
            return response.json()['widgets'][0]['id']

    def refresh(self, path):
        result = self.client.post(path + '/refresh', headers=HEADERS)
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()

    def test_provider_and_owner_boundaries_and_token_replacement(self):
        root = '/api/integrations/jellyfin'
        self.assertEqual(self.client.post(root, json=self.base).status_code, 403)
        self.assertEqual(self.client.post(root, headers=HEADERS, json=self.base).status_code, 422)
        path = self.create('jellyfin', token=self.secret)
        key = path.split('/')[-1]
        with SessionLocal() as db:
            row = db.get(ServiceIntegration, key)
            self.assertNotIn(self.secret, str(row.config))
            self.assertTrue(row.token_encrypted and self.secret not in row.token_encrypted)
        self.assertNotIn(self.secret, self.client.get(root).text)
        self.assertNotIn(self.secret, self.client.get('/api/dashboard/catalog').text)
        self.assertEqual(self.client.put(path, headers=HEADERS, json=self.base).status_code, 200)
        changed = self.base | {'base_url': 'https://changed.example.test'}
        self.assertEqual(self.client.put(path, headers=HEADERS, json=changed).status_code, 422)
        login = {'username': 'member', 'password': 'member-pass-12345'}
        self.client.post('/api/admin/users', headers=HEADERS, json=login)
        with TestClient(app) as member:
            member.post('/api/auth/login', headers=HEADERS, json=login)
            self.assertNotIn(key, member.get('/api/dashboard/catalog').text)
            self.assertEqual(member.post(path + '/refresh', headers=HEADERS).status_code, 404)
            self.assertEqual(member.delete(path, headers=HEADERS).status_code, 404)
        self.save(path, 'adguard.dns', {}, 404)
        self.save(path, 'jellyfin.library', {'metric': 'movies'})
        self.client.delete(path, headers=HEADERS)
        self.assertIsNone(self.client.get(self.tab).json()['widgets'][0]['integration_id'])

    def test_bound_query_keeps_series_labels_and_rejects_multiple_expressions(self):
        path = self.create('prometheus') + '/evaluate'
        params = dict(series=True, window="instant", queries=['up{vmid="307"}'])
        values = [{'metric': {'job': name}, 'value': [1, '1']} for name in ('A', 'B')]
        with patch.object(Client, 'get', return_value={'status': 'success', 'data': {'resultType': 'vector', 'result': values}}) as fetch:
            result = self.client.post(path, headers=HEADERS, json=params)
            self.assertEqual([row['label'] for row in result.json()['series']], ['A', 'B'])
            self.assertEqual(fetch.call_args.kwargs['query']['query'], params['queries'][0])
            self.assertNotIn("labels", result.json()["series"][0])
            labeled = self.client.post(path, headers=HEADERS, json={**params,"labels":True})
            self.assertEqual([r["labels"]["job"] for r in labeled.json()["series"]],["A","B"])
            self.assertEqual(fetch.call_args.kwargs["query"]["limit"],200)
            params['queries'].append('up')
            self.assertEqual(self.client.post(path, headers=HEADERS, json=params).status_code, 422)

    def test_prometheus_uses_saved_query_and_bounds_data(self):
        path = self.create('prometheus')
        self.save(path, 'prometheus.query', {'query': ' ', 'window': '24h'}, 422)
        self.save(path, 'prometheus.query', {'query': 'up', 'window': '2y'}, 422)
        widget = self.save(path, 'prometheus.query', {'query': 'avg(up)', 'window': '6h'})
        url = path + '/refresh?widget_id=' + widget
        payload = {'status': 'success', 'data': {'resultType': 'matrix', 'result': [
            {'metric': {'job': 'dock', 'private': self.secret}, 'values': [[1, 'NaN'], [2, '0.75']]}]}}
        with patch.object(Client, 'get', return_value=payload) as fetch:
            for _ in range(2):
                result = self.client.post(url, headers=HEADERS)
                self.assertEqual(result.json(), {'series': [{'label': 'dock', 'values': [None, .75]}]})
            fetch.assert_called_once()
            self.assertEqual(fetch.call_args.args[0], '/api/v1/query_range')
            self.assertEqual(fetch.call_args.kwargs['query']['query'], 'avg(up)')
            self.assertEqual(fetch.call_args.kwargs['query']['step'], 360)
        self.assertEqual(self.client.post(url + 'missing', headers=HEADERS).status_code, 404)

    def test_overview_validation_and_defaults(self):
        path = self.create('prometheus')
        valid = {'name': 'CPU', 'query': 'sum(up)'}
        for metrics in [[], [valid] * 7, [dict(valid, name=' ')], [dict(valid, query=' ')],
                        [dict(valid, decimals=6)], [dict(valid, secret='x')], [dict(valid, unit='\n')]]:
            self.save(path, 'prometheus.overview', {'metrics': metrics}, 422)
        self.save(path, 'prometheus.overview', {})
        options = self.client.get(self.tab).json()['widgets'][0]['config']
        self.assertEqual([row['name'] for row in options['metrics']], ['CPU', '메모리', '디스크'])
        pve = self.create('proxmox', token_id='dock@pve!portal', token=self.secret)
        for metrics in [[], ['cpu', 'cpu'], ['invalid']]:
            self.save(pve, 'proxmox.overview', {'metrics': metrics}, 422)
        self.save(pve, 'proxmox.overview', {'metrics': ['vm', 'cpu']})
        self.assertEqual(self.client.get(self.tab).json()['widgets'][0]['config']['metrics'], ['vm', 'cpu'])

    def test_prometheus_overview_partial_errors_order_deduplication_and_cache(self):
        path = self.create('prometheus', bearer=True, token=self.secret)
        metrics = [{'name': str(i), 'query': expr} for i, expr in enumerate(
            ['sum(up)', 'bad', 'up', 'absent_metric', 'sum(up)', 'vector(2)'])]
        widget = self.save(path, 'prometheus.overview', {'metrics': metrics, 'window': 'instant'})
        url = path + '/refresh?widget_id=' + widget

        def vector(*values):
            return {'status': 'success', 'data': {'resultType': 'vector',
                    'result': [{'value': [1, str(n)]} for n in values]}}

        with patch.object(Client, 'get', side_effect=[
                vector(0), OSError(self.secret), vector(1, 2), vector(), vector(2)]) as fetch:
            for _ in range(2):
                response = self.client.post(url, headers=HEADERS)
                self.assertEqual(response.status_code, 200, response.text)
                self.assertNotIn(self.secret, response.text)
                result = response.json()['metrics']
                self.assertEqual(result[0], {'values': [0]})
                self.assertIn('error', result[1])
                self.assertIn('여러 시계열', result[2]['error'])
                self.assertEqual(result[3]['error'], '데이터 없음')
                self.assertEqual(result[4], result[0])
                self.assertEqual(result[5], {'values': [2]})
            self.assertEqual(fetch.call_count, 5)
            self.assertEqual(len({call.kwargs['query']['time'] for call in fetch.call_args_list}), 1)
            self.assertEqual(fetch.call_args.kwargs['auth'], 'Bearer ' + self.secret)

        changed = self.save(path, 'prometheus.overview', {'metrics': [metrics[-1]], 'window': '6h'})
        matrix = {'status': 'success', 'data': {'resultType': 'matrix', 'result': [
            {'values': [[1, '0.25'], [2, '2']]}]}}
        with patch.object(Client, 'get', return_value=matrix) as fetch:
            response = self.client.post(path + '/refresh?widget_id=' + changed, headers=HEADERS)
            self.assertEqual(response.json(), {'metrics': [{'values': [.25, 2]}]})
            self.assertEqual(fetch.call_args.args[0], '/api/v1/query_range')
            self.assertEqual(fetch.call_args.kwargs['query']['step'], 360)

    def test_custom_canvas_sources_and_restore(self):
        from app.dashboard.service import validate
        from app.dashboard.schemas import SavedWidget
        from app.db.models import User
        from sqlalchemy import select
        source = self.create('prometheus', bearer=True, token=self.secret)
        media = self.create('jellyfin', token=self.secret)
        first = {'kind': 'prometheus', 'label': 'CPU', 'field': 'query', 'content': 'avg(up)',
                 'server': source.split('/')[-1], 'display': 'trend'}
        second = {'kind': 'jellyfin', 'label': '보기', 'field': 'playing', 'server': media.split('/')[-1]}
        blocks = [first, second, {'kind':'text', 'label':'공지', 'content':'점검'},
                  {'kind':'number', 'label':'목표', 'amount':4, 'maximum':9, 'display':'bar'},
                  {'kind':'app', 'label':'일정', 'field':'calendar'}]
        item = {'widget_type':'custom.canvas', 'layout':{'x':0,'y':0,'w':6,'h':4}}
        def save(rows, expected=422):
            response = self.client.put(self.tab, json=dict(self.client.get(self.tab).json(), widgets=[
                item | {'config':{'blocks':rows}}]), headers=HEADERS)
            self.assertEqual(response.status_code, expected, response.text)
            self.assertNotIn(self.secret, response.text)
            return response.json()
        for rows in [[], blocks*2, [dict(first, content=' ')], [dict(first, kind='any')],
                     [dict(first, maximum=0)], [dict(first, token='x')], [dict(blocks[3], display='trend')],
                     [dict(second, field='cpu')], [dict(blocks[-1], field='bad')]]:
            save(rows)
        save([dict(first, server=second['server'])], 404)
        saved = save(blocks, 200)['widgets'][0]
        self.assertEqual([b['label'] for b in saved['config']['blocks']], [b['label'] for b in blocks])
        with patch.object(registry, 'disabled', {'prometheus'}):
            save(blocks, 404)
        login = {'username': 'member', 'password': 'member-pass-12345'}
        self.client.post('/api/admin/users', headers=HEADERS, json=login)
        with TestClient(app) as member:
            member.post('/api/auth/login', headers=HEADERS, json=login)
            path = '/api/dashboard/layout'
            res = member.put(path, json=dict(member.get(path).json(),widgets=[item | {'config':{'blocks':blocks}}]), headers=HEADERS)
            self.assertEqual(res.status_code, 404)
            self.assertEqual(member.post(source+'/evaluate', json={'queries':['avg(up)'], 'window':'1h'}, headers=HEADERS).status_code, 404)
        with SessionLocal() as db:
            other = db.scalar(select(User).where(User.username=='member'))
            restored = validate(db, other, SavedWidget(**item, config={'blocks':blocks}), restoring=True)
            self.assertEqual([b['server'] for b in restored['config']['blocks'][:2]], ['', ''])

    def test_custom_sources_follow_native_catalog_permissions(self):
        from app.dashboard.schemas import SavedWidget
        from app.dashboard.service import validate
        from app.db.models import FooterMetric, ProxySource, User
        from app.modules.personal.module import AppShortcut
        from sqlalchemy import select

        def block(kind, field, **opts):
            return dict(kind=kind, field=field, label=kind, **opts)

        def save(rows, status=200):
            payload = dict(self.client.get(self.tab).json(), widgets=[{
                'widget_type': 'custom.canvas', 'layout': {'x': 0, 'y': 0, 'w': 6, 'h': 4},
                'config': {'blocks': rows},
            }])
            response = self.client.put(self.tab, json=payload, headers=HEADERS)
            self.assertEqual(response.status_code, status, response.text)
            if status == 200:
                return response.json()['widgets'][0]

        with SessionLocal() as db:
            db.add(FooterMetric(id='metric', config={'enabled': True, 'audience': 'admin', 'name': 'CPU'},
                                revision='one'))
            db.add(ProxySource(id='proxy', name='proxy', provider='npm', base_url='https://example.test',
                               token_encrypted='', revision='one'))
            db.commit()
        rows = [block('metric', 'value', server='metric', display='trend'),
                block('proxy', 'added', server='proxy'), block('status', 'ratio', display='bar'),
                block('weather', 'location'), block('clock', 'time', content='Asia/Seoul'),
                block('countdown', 'distance', content='2027-01-01')]
        saved = save(rows)
        for invalid in [dict(rows[3], display='bar'), dict(rows[4], content='Somewhere'),
                        dict(rows[5], content='2026-02-29'), dict(rows[2], server='proxy'),
                        block('app', 'music', view='count'), block('prometheus', 'query', content='a'*1025)]:
            save([invalid], 422)
        save([dict(rows[0], server='proxy')], 404)
        with patch.object(registry, 'disabled', {'weather'}):
            save([rows[3]], 422)
        apps = AppShortcut.model_json_schema()['properties']['target_app']['enum']
        for i in range(0, len(apps), 6):
            save([block('app', name) for name in apps[i:i+6]])
        login = {'username': 'member', 'password': 'member-pass-12345'}
        self.client.post('/api/admin/users', headers=HEADERS, json=login)
        with SessionLocal() as db:
            member = db.scalar(select(User).where(User.username == 'member'))
            saved.pop('id')
            widget = SavedWidget(**saved)
            restored = validate(db, member, widget, restoring=True)
            self.assertEqual([b['server'] for b in restored['config']['blocks'][:2]], ['', ''])
            from fastapi import HTTPException
            for source, status in zip(rows[:2], [404, 422]):
                widget.config['blocks'] = [source]
                with self.assertRaises(HTTPException) as caught:
                    validate(db, member, widget)
                self.assertEqual(caught.exception.status_code, status)

    def test_custom_query_preview_uses_connection_cache_and_does_not_create_a_widget(self):
        path = self.create('prometheus') + '/evaluate'
        def preview(queries):
            return self.client.post(path, headers=HEADERS, json={'queries':queries, 'window':'1h'})
        with patch.object(Client, 'get', return_value={'status':'success','data':{
                'resultType':'matrix','result':[{'values':[[1,'4'], [2,'8']]}]}}) as fetch:
            for queries in [[], ['abc']*7, [''], [' '], ['a' * 1025]]:
                self.assertEqual(preview(queries).status_code, 422)
            self.assertEqual(self.client.post(path, json={'queries':['up'], 'window':'1h'}).status_code, 403)
            for _ in range(2):
                self.assertEqual(preview(['avg(up)']).json(), {'metrics':[{'values':[4,8]}]})
            fetch.assert_called_once()
            self.assertEqual(fetch.call_args.args[0], '/api/v1/query_range')
            chart = self.client.post(path, headers=HEADERS, json={
                'queries': ['avg(up)'], 'window': '7d', 'timestamps': True})
            self.assertEqual(chart.json(), {'metrics': [{'values': [4, 8], 'times': [1, 2]}]})
            bounds = fetch.call_args.kwargs['query']
            self.assertEqual(bounds['end'] - bounds['start'], 7 * 86400)
        self.assertEqual(self.client.get(self.tab).json()['widgets'], [])

    def test_aggregate_only_providers(self):
        path = self.create('adguard', username='admin', token=self.secret)
        with patch.object(Client, 'get', return_value={'num_dns_queries': 80, 'num_blocked_filtering': 20,
                          'avg_processing_time': .003, 'dns_queries': [1, 5], 'top_clients': [self.secret]}) as fetch:
            self.assertEqual(self.refresh(path), {'queries': 80, 'blocked': 20, 'ratio': 25, 'latency': 3, 'trend': [1, 5]})
            self.assertTrue(fetch.call_args.kwargs['auth'].startswith('Basic '))
        path = self.create('jellyfin', token=self.secret)
        media = {'MovieCount': 12, 'SeriesCount': 4, 'EpisodeCount': 60, 'SongCount': 40}
        sessions = [{'NowPlayingItem': {'Name': self.secret}}, {'NowPlayingItem': {'Id': '2'}, 'PlayState': {'IsPaused': True}}]
        with patch.object(Client, 'get', side_effect=[media, sessions]):
            result = self.refresh(path)
            self.assertEqual((result['movies'], result['playing'], result['paused']), (12, 1, 1))
            self.assertNotIn(self.secret, str(result))
        path = self.create('kuma', slug='home')
        page = {'publicGroupList': [{'monitorList': [{'id': 1, 'name': 'NAS'}]}]}
        history = {'heartbeatList': {'1': [{'status': 0}, {'status': 1}]}, 'uptimeList': {'1_24': .98}}
        with patch.object(Client, 'get', side_effect=[page, history]):
            self.assertEqual(self.refresh(path), {'monitors': [{'name': 'NAS', 'status': 'up', 'uptime': 98}]})

    def test_diagnostics_use_local_messages_and_retry_after_the_negative_cache(self):
        import json
        import socket
        import ssl

        root = '/api/integrations/jsonapi'
        config = dict(self.base, scope='value', token=self.secret, bearer=True)
        path = self.create('jsonapi', **config)
        for error, issue in [
            (ValueError('내부 주소 상태 확인을 허용해 주세요.'), 'private'),
            (ValueError('이 주소는 상태 확인 대상으로 허용되지 않습니다.'), 'blocked'),
            (socket.gaierror(self.secret), 'dns'),
            (ssl.SSLCertVerificationError(self.secret), 'certificate'),
            (ConnectionRefusedError(self.secret), 'refused'),
            (TimeoutError(self.secret), 'timeout'),
            (json.JSONDecodeError('invalid',self.secret,0), 'json'),
            (ValueError(self.secret), 'format'),
        ]:
            with self.subTest(issue=issue), patch.object(Client, 'get', side_effect=error) as get:
                self.assertEqual(self.client.put(path, headers=HEADERS, json=config).status_code, 200)
                for _ in range(2):
                    result = self.client.post(path + '/refresh', headers=HEADERS)
                    self.assertEqual(result.status_code, 502)
                    self.assertEqual(result.headers['X-Dock-Issue'], issue)
                    self.assertIn(int(result.headers['Retry-After']), range(1,9))
                    self.assertNotIn(self.secret, result.text)
                get.assert_called_once()
                status = self.client.get(root).json()['integrations'][0]
                self.assertEqual(status['diagnosis']['kind'],issue)
                self.assertNotIn(self.secret,str(status))
        with SessionLocal.begin() as db:
            row = db.get(ServiceIntegration,path.split('/')[-1])
            row.result = {k:dict(v, until=0) for k,v in row.result.items()}
        with patch.object(Client, 'get', return_value={'value':19}):
            self.assertEqual(self.refresh(path)['metrics']['value'],19)
        self.assertNotIn('diagnosis',self.client.get(root).json()['integrations'][0])

    def test_diagnostics_http_status_and_last_good(self):
        from unittest.mock import MagicMock
        path = self.create('jsonapi',scope='value')
        for status,issue in [(301,'redirect'),(401,'auth'),(403,'permission'),(404,'path'),
                             (429,'rate'),(503,'upstream')]:
            self.client.put(path, headers=HEADERS, json=dict(self.base, scope='value'))
            response = MagicMock(status=status)
            with patch.object(Client, 'response') as client:
                client.return_value.__enter__.return_value = response
                result = self.client.post(path + '/refresh', headers=HEADERS)
                self.assertEqual(result.headers['X-Dock-Issue'], issue)
                response.read.assert_not_called()
        self.client.put(path, headers=HEADERS, json=dict(self.base, scope='value'))
        widget = self.save(path, 'jsonapi.summary', {})
        url = path+'/refresh?widget_id='+widget+'&last_good=true'
        with patch.object(Client, 'get', return_value={'value':27}):
            self.assertEqual(self.client.post(url,headers=HEADERS).status_code,200)
        with SessionLocal.begin() as db:
            row = db.get(ServiceIntegration,path.split('/')[-1])
            row.result = {k:dict(v, until=0) for k,v in row.result.items()}
        with patch.object(Client,'get',side_effect=TimeoutError(self.secret)):
            stale = self.client.post(url, headers=HEADERS).json()
            self.assertEqual(stale['_issue'],'timeout')
            self.assertEqual(stale['metrics']['value'],27)
            self.assertNotIn(self.secret,str(stale))

    def test_network_limits_failure_redaction_and_disabling(self):
        root = '/api/integrations/kuma'
        for bad in ('http://user:pwd@host', 'https://host/test?token=a', 'http://host/#private'):
            self.assertEqual(self.client.post(root, headers=HEADERS, json=dict(self.base, base_url=bad)).status_code, 422)
        path = self.create('kuma', base_url='http://127.0.0.1:8080', allow_private=True)
        with patch('app.integrations.transport.socket.create_connection') as connect:
            self.assertEqual(self.client.post(path + '/refresh', headers=HEADERS).status_code, 502)
            connect.assert_not_called()
        self.client.put(path, headers=HEADERS, json=self.base)
        with patch.object(Client, 'get', side_effect=OSError(self.secret)):
            response = self.client.post(path + '/refresh', headers=HEADERS)
            self.assertEqual(response.status_code, 502)
            self.assertNotIn(self.secret, response.text)
        self.client.put(path, headers=HEADERS, json=dict(self.base, enabled=False))
        self.assertEqual(self.client.post(path + '/refresh', headers=HEADERS).status_code, 409)
        with patch.object(registry, 'disabled', {'kuma'}):
            self.assertNotIn('kuma.status', self.client.get('/api/dashboard/catalog').json())
            self.assertNotIn('kuma', self.client.get('/api/navigation').json()['order'])

    def test_local_note_settings_and_validation(self):
        snapshot = self.client.get(self.tab).json()
        item = {'widget_type': 'personal.note', 'layout': {'x': 0, 'y': 0, 'w': 4, 'h': 3}}
        for config in ({'text': ' '}, {'text': 'a' * 2001}, {'text': 'a', 'color': 'other'}, {'text': 'a\0b'}):
            payload = dict(snapshot, widgets=[dict(item, config=config)])
            self.assertEqual(self.client.put(self.tab, headers=HEADERS, json=payload).status_code, 422)
        for fields in [['text'] * 3, ['<text>'], [123]]:
            payload = dict(snapshot, widgets=[dict(item, config={'text':'본문', 'summary_fields':fields})])
            self.assertEqual(self.client.put(self.tab, headers=HEADERS, json=payload).status_code, 422)
        item['config'] = {'text': '첫 줄\n둘째 줄', 'color': 'peach', 'summary_fields':['first', 'length']}
        response = self.client.put(self.tab, headers=HEADERS, json=dict(snapshot, widgets=[item]))
        self.assertEqual(response.status_code, 200)
        saved = self.client.get(self.tab).json()['widgets'][0]
        self.assertEqual(saved['config']['text'], item['config']['text'])
        self.assertEqual(saved['config']['color'], 'peach')
        self.assertEqual(saved['config']['summary_fields'], ['first', 'length'])
        self.assertIsNone(saved['integration_id'])

    def test_discard_read_if_connection_has_changed(self):
        path = self.create('prometheus', bearer=True, token=self.secret)

        def change_connection(*args, **kwargs):
            self.assertEqual(kwargs['auth'], 'Bearer ' + self.secret)
            result = self.client.put(path, headers=HEADERS, json=self.base)
            self.assertFalse(result.json()['has_token'])
            return {'status': 'success', 'data': {'resultType': 'scalar', 'result': [1, '1']}}

        with patch.object(Client, 'get', side_effect=change_connection):
            self.assertEqual(self.client.post(path + '/refresh', headers=HEADERS).status_code, 409)
        with SessionLocal() as db:
            row = db.get(ServiceIntegration, path.split('/')[-1])
            self.assertIsNone(row.checked_at)
            self.assertEqual(row.result, {})
            self.assertFalse(row.token_encrypted)

    def test_dual_stack_retries_only_validated_addresses_before_sending(self):
        client = Client({'base_url': 'https://media.example.test', 'allow_private': True}, '')
        addresses = ['fd00::a', '10.10.0.5']
        sock = object()
        with patch('app.integrations.transport.socket.create_connection', side_effect=[ConnectionRefusedError(), sock]) as connect:
            self.assertIs(client.connect(addresses, 443), sock)
            self.assertEqual([call.args[0] for call in connect.call_args_list], [(ip, 443) for ip in addresses])
        client.deadline = 0
        with patch('app.integrations.transport.socket.create_connection') as connect:
            with self.assertRaises(OSError):
                client.connect(addresses, 443)
            connect.assert_not_called()
