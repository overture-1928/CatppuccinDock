import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import test_auth as legacy
from test_auth import HEADERS
from app.main import app
from app.modules.base import Module, Widget
from app.modules.registry import Registry, registry


class Registration(unittest.TestCase):
    def test_duplicate_and_incompatible_definitions(self):
        self.assertIn('proxmox.cpu', registry.widgets)
        for definitions in [
            [Module('demo', 'Demo')] * 2,
            [Module('demo', 'Demo', version=2)],
            [Module('demo', 'Demo', widgets=(Widget('demo.value', 'Value'),) * 2)],
            [Module('demo', 'Demo', widgets=(Widget('other.value', 'Value'),))],
        ]:
            with self.assertRaises(ValueError):
                Registry(definitions)


class DashboardTests(unittest.TestCase):
    tearDown = legacy.AuthenticationTests.tearDown
    setup_owner = legacy.AuthenticationTests.setup_owner

    def setUp(self):
        legacy.AuthenticationTests.setUp(self)
        self.setup_owner()
        self.tabs = self.client.get('/api/portal').json()['tabs']
        self.url = '/api/dashboard/tabs/' + self.tabs[0]['id']
        self.original = self.client.get(self.url).json()
        self.item = {'widget_type': 'weather.current', 'layout': {'x': 0, 'y': 0, 'w': 4, 'h': 3}}

    def save(self, *items, version=None, expected=200):
        result = self.client.put(self.url, headers=HEADERS, json={
            'revision': version or self.original['revision'], 'widgets': list(items)})
        self.assertEqual(result.status_code, expected, result.text)
        return result.json()

    def test_atomic_layout_conflicts_duplication_and_disabled_module(self):
        self.assertEqual(self.client.put(self.url, json=self.original).status_code, 403)
        self.save(self.item | {'config': {'password': 'invalid'}}, expected=422)
        self.save(self.item | {'config': {'refresh_interval': 0}}, expected=422)
        self.save(self.item | {'widget_type': 'bad.type'}, expected=422)
        self.save(self.item | {'layout': dict(self.item['layout'], x=10)}, expected=422)
        saved = self.save(self.item, self.item | {'title': '복제'})
        self.assertEqual(len({w['id'] for w in saved['widgets']}), 2)
        self.save(expected=409)
        row = saved['widgets'][0]
        row['layout']['w'] = 6
        with patch.object(registry, 'disabled', {'weather'}):
            self.assertNotIn('weather.current', self.client.get('/api/dashboard/catalog').json())
            self.save(self.item, expected=422, version=saved['revision'])
            latest = self.save(row, version=saved['revision'])
        self.assertEqual(latest['widgets'], [row])
        self.assertEqual(self.save(version=latest['revision'])['widgets'], [])

    def test_private_connections_tabs_and_widgets(self):
        login = {'username': 'member', 'password': 'member-pass-12345'}
        self.client.post('/api/admin/users', headers=HEADERS, json=login)
        server = self.client.post('/api/integrations/proxmox', headers=HEADERS, json={
            'name': 'Private', 'base_url': 'https://test.invalid', 'token_id': 'dock@pve!portal', 'token': 'private-test-token'
        }).json()
        widget = self.item | {'widget_type': 'proxmox.cpu', 'integration_id': server['id']}
        result = self.save(widget, widget | {'widget_type': 'proxmox.memory'})
        self.assertNotIn('private-test-token', self.client.get('/api/dashboard/catalog').text)
        with TestClient(app) as member:
            member.post('/api/auth/login', headers=HEADERS, json=login)
            self.assertEqual(member.get(self.url).status_code, 404)
            own_url = '/api/dashboard/tabs/' + member.get('/api/portal').json()['tabs'][0]['id']
            self.assertNotIn('proxy.changes', member.get('/api/dashboard/catalog').json())
            self.assertNotIn(server['id'], member.get('/api/dashboard/catalog').text)
            for foreign in [widget, self.item | {'id': result['widgets'][0]['id']}]:
                response = member.put(own_url, json=dict(self.original, widgets=[foreign]), headers=HEADERS)
                self.assertEqual(response.status_code, 404)
        self.client.delete('/api/integrations/proxmox/' + server['id'], headers=HEADERS)
        self.assertEqual([w['integration_id'] for w in self.client.get(self.url).json()['widgets']], [None, None])

    def test_restore_requires_owned_deletion_and_current_revision(self):
        path = "/api/dashboard/layout/restore"
        made = self.client.put(self.url, headers=HEADERS, json=dict(self.original, widgets=[self.item])).json()
        removed = self.client.put(self.url, headers=HEADERS, json=dict(made, widgets=[])).json()
        body = dict(id=made["widgets"][0]["id"], revision=removed["revision"])
        for change, status in [({"id": "unknown"}, 404), ({"revision": made["revision"]}, 409),
                               ({"config": {}}, 422)]:
            self.assertEqual(self.client.post(path, headers=HEADERS, json=body | change).status_code, status)
        restored = self.client.post(path, headers=HEADERS, json=body)
        self.assertEqual(restored.json(), made)
        self.assertEqual(self.client.post(path, headers=HEADERS,
                         json=dict(body, revision=made["revision"])).status_code, 409)

    def test_disabled_settings_and_catalog(self):
        with patch.object(registry, 'disabled', {'proxy', 'proxmox'}):
            ids = self.client.get('/api/navigation').json()['order']
            self.assertFalse({'sync', 'import', 'proxmox'}.intersection(ids))
            self.assertIn('monitoring', ids)
            self.assertNotIn('proxmox.cpu', self.client.get('/api/dashboard/catalog').json())
        with patch.object(registry, 'disabled', {'weather', 'monitoring'}):
            footer = self.client.get('/api/footer').json()
            self.assertIn('weather', footer['hidden'])
            self.assertIn('edit', footer['order'])
            self.assertEqual(footer['metrics'], [])

    def test_trash_and_backup_round_trip(self):
        saved = self.save(self.item)
        trash = self.client.delete('/api/tabs/' + self.tabs[0]['id'], headers=HEADERS).json()
        self.client.post('/api/trash/' + trash['trash_id'] + '/restore', headers=HEADERS)
        self.assertEqual(self.client.get(self.url).json(), saved)
        document = self.client.post('/api/backups/export', headers=HEADERS, json={}).json()
        preview = self.client.post('/api/backups/import-preview', headers=HEADERS, json={'document': document}).json()
        with patch.object(registry, 'disabled', {'weather'}):
            result = self.client.post('/api/backups/import', headers=HEADERS, json={'preview_id': preview['preview_id'], 'mode': 'replace'})
        self.assertEqual(result.status_code, 200, result.text)
        tab = self.client.get('/api/portal').json()['tabs'][0]
        row = self.client.get('/api/dashboard/tabs/' + tab['id']).json()['widgets'][0]
        self.assertEqual(row['layout'], self.item['layout'])
        self.client.post('/api/trash/' + result.json()['undo_id'] + '/restore', headers=HEADERS)
        self.assertEqual(self.client.get(self.url).json(), saved)

    def test_personal_dashboard_survives_tab_deletion_and_legacy_backup(self):
        self.url = '/api/dashboard/layout'
        saved = self.save(self.item, self.item | {'title': '추가'})
        other = '/api/dashboard/tabs/' + self.tabs[1]['id']
        self.assertEqual(self.client.get(other).json(), saved)
        deletion = self.client.delete('/api/tabs/' + self.tabs[0]['id'], headers=HEADERS).json()
        self.assertEqual(self.client.get(self.url).json(), saved)
        self.client.post('/api/trash/' + deletion['trash_id'] + '/restore', headers=HEADERS)
        document = self.client.post('/api/backups/export', headers=HEADERS, json={}).json()
        self.assertEqual(len(document['widgets']), 2)
        self.assertNotIn('widgets', document['tabs'][0])
        document['version'] = 1
        for tab, widget in zip(document['tabs'], document.pop('widgets')):
            tab['widgets'] = [widget]
        plan = self.client.post('/api/backups/import-preview', headers=HEADERS, json={'document': document}).json()
        result = self.client.post('/api/backups/import', headers=HEADERS, json={'preview_id': plan['preview_id'], 'mode': 'replace'})
        self.assertEqual(result.status_code, 200, result.text)
        widgets = self.client.get(self.url).json()['widgets']
        self.assertEqual(sorted(row['layout']['y'] for row in widgets), [0, 3])
        self.assertEqual(sorted(row['title'] for row in widgets), ['', '추가'])

    def test_bookmark_grid_versions_references_and_atomic_creation(self):
        path = '/api/dashboard/bookmarks'
        empty = {'revision': '', 'tiles': []}
        self.assertEqual(self.client.get(path).json(), empty)
        self.assertEqual(self.client.put(path, json=empty).status_code, 403)
        app = dict(i='music', x=0, y=0, w=6, h=3)
        slot = dict(app, i='new-widget', x=6, footer=True)
        for invalid in [dict(app, i='unknown'), dict(app, x=9), dict(app, h=17), slot, dict(app, token='no')]:
            res = self.client.put(path, headers=HEADERS, json=dict(empty, tiles=[invalid]))
            self.assertEqual(res.status_code, 422, res.text)
        create = dict(empty, tiles=[app, slot], create=self.item)
        res = self.client.put(path, headers=HEADERS, json=create)
        self.assertEqual(res.status_code, 200, res.text)
        grid = res.json()
        dashboard = grid.pop('dashboard')
        ref = 'widget-' + dashboard['widgets'][0]['id']
        self.assertEqual(grid['tiles'], [app, dict(slot, i=ref)])
        self.assertEqual(self.client.get(path).json(), grid)
        self.assertEqual(self.client.put(path, headers=HEADERS, json=create).status_code, 409)
        self.assertEqual(self.client.get(self.url).json(), dashboard)
        removed = self.client.put(path, headers=HEADERS, json=dict(grid, tiles=[app]))
        self.assertEqual(removed.status_code, 200)
        self.assertEqual(self.client.get(self.url).json(), dashboard)
        restored = self.client.put(path, headers=HEADERS, json=dict(grid, revision=removed.json()['revision']))
        self.assertEqual(restored.status_code, 200)
        self.save(version=dashboard['revision'])
        self.assertEqual(self.client.get(path).json()['tiles'], [app])

    def test_independent_mobile_grid_can_follow_common_without_losing_versions(self):
        root = '/api/dashboard/bookmarks'
        phone = root + '?device=mobile'
        music = dict(i='music', x=0, y=0, w=6, h=3)
        wider = dict(music, w=12)

        def put(url, data, code=200):
            result = self.client.put(url, headers=HEADERS, json=data)
            self.assertEqual(result.status_code, code, result.text)
            return result.json()

        common = put(root, dict(revision='',tiles=[music]))
        inherited = self.client.get(phone).json()
        self.assertEqual(inherited['base_revision'],common['revision'])
        amended = put(root,dict(revision=common['revision'],tiles=[wider]))
        put(phone,dict(inherited,tiles=[]),409)
        saved = put(phone,dict(self.client.get(phone).json(),tiles=[]))
        self.assertEqual(self.client.get(phone).json()['tiles'],[])
        reset = dict(revision=saved['revision'],tiles=[],follow_common=True,base_revision=amended['revision'])
        put(root,dict(reset,revision=amended['revision']),422)
        put(phone,dict(reset,tiles=[music]),422)
        put(phone,dict(reset,revision=''),409)
        put(phone,dict(reset,base_revision=common['revision']),409)
        restored = put(phone,reset)
        self.assertEqual(restored['tiles'],[wider])
        self.assertEqual(restored['revision'],'')
        put(root,dict(revision=amended['revision'],tiles=[music]))
        self.assertEqual(self.client.get(phone).json()['tiles'],[music])
        history = self.client.get('/api/hub/ops').json()['layouts']['mobile']
        self.assertEqual([x['tiles'] for x in history], [[],[wider]])

    def test_bookmark_grid_cannot_attach_a_different_users_widget(self):
        login = {'username': 'member', 'password': 'member-pass-12345'}
        self.client.post('/api/admin/users', headers=HEADERS, json=login)
        path = '/api/dashboard/bookmarks'
        wid = self.save(self.item)['widgets'][0]['id']
        pin = {'revision': '', 'tiles': [dict(self.item['layout'], i='widget-' + wid)]}
        self.assertEqual(self.client.put(path, headers=HEADERS, json=pin).status_code, 200)
        with TestClient(app) as member:
            member.post('/api/auth/login', headers=HEADERS, json=login)
            self.assertEqual(member.get(path).json()['tiles'], [])
            self.assertEqual(member.put(path, headers=HEADERS, json=pin).status_code, 422)
            pin['tiles'][0]['i'] = 'new-widget'
            pin['create'] = dict(self.item, widget_type='proxmox.cpu', integration_id='missing')
            self.assertEqual(member.put(path, headers=HEADERS, json=pin).status_code, 404)
            self.assertEqual(member.get(path).json()['tiles'], [])
            self.assertEqual(member.get('/api/dashboard/layout').json()['widgets'], [])
