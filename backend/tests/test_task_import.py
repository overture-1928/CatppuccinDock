import unittest
import test_auth
from test_auth import HEADERS


class ImportTests(unittest.TestCase):
    setUp = test_auth.AuthenticationTests.setUp
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner

    def submit(self, *rows):
        return self.client.post('/api/today/tasks/import', headers=HEADERS, json={'tasks': rows})

    def restore(self, key):
        return self.client.post('/api/trash/' + key + '/restore', headers=HEADERS)

    def tasks(self):
        return self.client.get('/api/today').json()['tasks']

    def test_dedupe_within_batch_and_against_current_tasks_and_undo(self):
        self.setup_owner()
        item = {'name': '점검', 'due': '2028-02-29', 'important': True}
        first = self.submit(item, item)
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(first.json()['imported'], 1)
        self.assertEqual(self.submit(item).status_code, 409)
        batch = self.submit({**item, 'important': False}, {**item, 'due': '2028-03-01'})
        self.assertEqual(batch.json()['imported'], 1)
        self.assertEqual(self.restore(batch.json()['undo_id']).status_code, 200)
        self.assertEqual(self.tasks(), first.json()['tasks'])

    def test_bad_data_and_limits_are_atomic(self):
        self.assertEqual(self.submit({'name': 'a', 'due': '2028-02-28'}).status_code, 401)
        self.setup_owner()
        item = {'name': '유효한 제목', 'due': '2028-02-29'}
        for bad in [None, '2027-02-29', 'no date']:
            self.assertEqual(self.submit(item, {**item, 'due': bad}).status_code, 422)
        self.assertEqual(self.submit(item, {**item, 'url': 'https://test.invalid'}).status_code, 422)
        self.assertEqual(self.tasks(), [])
        self.submit(item).raise_for_status()
        self.assertEqual(self.submit(*[{**item, 'name': str(i)} for i in range(200)]).status_code, 422)
        self.assertEqual(len(self.tasks()), 1)

    def test_undo_rejects_changes_without_deleting_untouched_siblings(self):
        self.setup_owner()
        body = self.submit(*[{'name': str(i), 'due': '2029-09-05'} for i in range(3)]).json()
        self.client.put('/api/today/tasks/' + body['tasks'][0]['id'], headers=HEADERS,
                        json={'done': True}).raise_for_status()
        current = self.tasks()
        self.assertEqual(self.restore(body['undo_id']).status_code, 409)
        self.assertEqual(self.tasks(), current)
