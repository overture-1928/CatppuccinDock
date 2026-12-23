import unittest
from fastapi.testclient import TestClient
from app.main import app
import test_auth
from test_auth import HEADERS


class TodayTests(unittest.TestCase):
    setUp = test_auth.AuthenticationTests.setUp
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner

    def member(self):
        account = {'username': 'reader', 'password': 'a-member-password'}
        self.client.post('/api/admin/users', json=account, headers=HEADERS).raise_for_status()
        client = TestClient(app)
        client.post('/api/auth/login', json=account, headers=HEADERS).raise_for_status()
        return client

    def test_tasks_are_private_and_validate_input(self):
        self.assertEqual(self.client.get('/api/today').status_code, 401)
        self.setup_owner()
        other = self.member()
        path = '/api/today/tasks'
        self.assertEqual(self.client.post(path, json={'name': 'test'}).status_code, 403)
        for name in ['   ', 'x' * 161, 'abc\x00def']:
            self.assertEqual(self.client.post(path, headers=HEADERS, json={'name': name}).status_code, 422)
        task = self.client.post(path, json={'name': ' 테스트 '}, headers=HEADERS).json()['tasks'][0]
        self.assertEqual(task['name'], '테스트')
        target = path + '/' + task['id']
        self.assertEqual(other.get('/api/today').json()['tasks'], [])
        self.assertEqual(other.put(target, headers=HEADERS, json={'done': True}).status_code, 404)
        self.assertEqual(other.delete(target, headers=HEADERS).status_code, 404)
        for value in [True, False]:
            self.client.put(target, headers=HEADERS, json={'done': value}).raise_for_status()
            self.assertEqual(self.client.get('/api/today').json()['tasks'][0]['done'], value)
        self.assertEqual(self.client.delete(target, headers=HEADERS).json()['tasks'], [])

    def test_later_references_only_visible_owned_bookmarks(self):
        self.setup_owner()
        other = self.member()
        key = self.client.get('/api/portal').json()['tabs'][0]['categories'][0]['links'][0]['id']
        path = '/api/today/later/' + key
        self.assertEqual(self.client.put(path).status_code, 403)
        self.assertEqual(other.put(path, headers=HEADERS).status_code, 404)
        for _ in range(2):
            self.assertEqual(self.client.put(path, headers=HEADERS).json()['saved'], [key])
        self.assertEqual(other.delete(path, headers=HEADERS).json()['saved'], [])
        self.assertEqual(self.client.get('/api/today').json()['saved'], [key])
        self.assertEqual(self.client.delete(path, headers=HEADERS).json()['saved'], [])
        self.client.put(path, headers=HEADERS).raise_for_status()
        self.client.delete('/api/bookmarks/' + key, headers=HEADERS).raise_for_status()
        self.assertEqual(self.client.get('/api/today').json()['saved'], [])

    def test_bulk_undo_keeps_saved_bookmarks(self):
        self.setup_owner()
        key = self.client.get('/api/portal').json()['tabs'][0]['categories'][0]['links'][0]['id']
        self.client.put('/api/today/later/'+key, headers=HEADERS).raise_for_status()
        deleted = self.client.post('/api/bookmark-tools/bulk', headers=HEADERS,
                                   json={'ids':[key], 'action':'delete'}).json()
        self.assertEqual(self.client.get('/api/today').json()['saved'], [])
        self.client.post('/api/trash/'+deleted['undo_id']+'/restore', headers=HEADERS).raise_for_status()
        self.assertEqual(self.client.get('/api/today').json()['saved'], [key])

    def test_edit_deadline_clear_completed_and_restore(self):
        self.setup_owner()
        path = '/api/today/tasks'
        def post(name):
            return self.client.post(path, json={'name':name}, headers=HEADERS).json()['tasks'][0]
        task = post('기존')
        post('남겨둘 일')
        target = path + '/' + task['id']
        update = {'name':'마감 확인', 'due':'2028-02-29', 'important':True}
        self.assertEqual(self.client.put(target, json=dict(update, due='2027-02-29'), headers=HEADERS).status_code,422)
        self.client.put(target, json=update, headers=HEADERS).raise_for_status()
        self.client.put(target, json={'done':True}, headers=HEADERS).raise_for_status()
        deletion = self.client.delete(path, headers=HEADERS).json()
        self.assertEqual([row['name'] for row in deletion['tasks']], ['남겨둘 일'])
        self.client.post('/api/trash/'+deletion['undo_id']+'/restore',headers=HEADERS).raise_for_status()
        self.assertIn(dict(update, id=task['id'], done=True), self.client.get('/api/today').json()['tasks'])

    def test_backup_today_merge_replace_and_undo(self):
        self.setup_owner()
        def post(path, **data):
            response = self.client.post('/api/'+path, headers=HEADERS, json=data)
            response.raise_for_status()
            return response.json()
        key = self.client.get('/api/portal').json()['tabs'][0]['categories'][0]['links'][0]['id']
        later = '/api/today/later/' + key
        self.client.put(later, headers=HEADERS).raise_for_status()
        old = post('today/tasks', name='오늘', important=True, due='2027-01-01')['tasks'][0]
        self.assertNotIn('tasks', post('backups/export'))
        backup = post('backups/export', include_today=True, encrypted=True, password='secure-backup-pass')
        def restore(mode):
            preview = post('backups/import-preview', document=backup, password='secure-backup-pass')
            self.assertEqual((preview['tasks'],preview['saved']), (1,1))
            return post('backups/import',preview_id=preview['preview_id'],mode=mode)
        self.client.delete(later,headers=HEADERS).raise_for_status()
        restore('merge')
        self.assertEqual(self.client.get('/api/today').json(),{'tasks':[old],'saved':[key]})
        before = post('today/tasks', name='다른 할 일')
        undo_id = restore('replace')['undo_id']
        current = self.client.get('/api/today').json()
        self.assertEqual(len(current['tasks']), 1)
        self.assertEqual(current['tasks'][0]['due'], '2027-01-01')
        self.assertEqual(len(current['saved']), 1)
        post('trash/'+undo_id+'/restore')
        self.assertEqual(self.client.get('/api/today').json(),before)

    def test_monitor_records_only_last_thirty_and_resets_for_new_target(self):
        from unittest.mock import patch
        from app.services import monitoring
        self.setup_owner()
        path = '/api/admin/monitors'
        data = {'name':'check', 'link_url':'https://test.example', 'check_url':'https://test.example'}
        row = self.client.post(path,headers=HEADERS,json=data).json()
        with patch.object(monitoring, 'check_url',return_value={'state':'up','http_status':200,'detail':'OK'}):
            for _ in range(32):
                monitoring.run_check(row['id'],force=True)
        checks = self.client.get(path).json()[0]['history']
        self.assertEqual(len(checks),30)
        self.assertGreaterEqual(checks[-1]['ms'],0)
        updated = self.client.put(path+'/'+row['id'],headers=HEADERS,json=dict(data,check_url='https://other.example'))
        self.assertEqual(updated.json()['history'], [])
