import unittest

import test_auth
import test_today
from test_auth import HEADERS
from app.db.models import SharedLink
from app.db.session import SessionLocal


class ReadingQueueTests(unittest.TestCase):
    setUp = test_auth.AuthenticationTests.setUp
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner
    member = test_today.TodayTests.member
    path = '/api/today/later/'

    def seed(self):
        self.setup_owner()
        tabs = self.client.get('/api/portal').json()['tabs']
        keys = [b['id'] for t in tabs for c in t['categories'] for b in c['links']][:4]
        for key in keys:
            self.client.put(self.path + key, headers=HEADERS).raise_for_status()
        return self.current()

    def current(self):
        return self.client.get('/api/today?reading_version=true').json()

    def read(self, doc, ids, client=None, headers=HEADERS):
        return (client or self.client).post(self.path + 'read', headers=headers,
            json={'revision': doc['later_revision'], 'ids': ids})

    def test_restore_exact_order_once_and_never_delete_a_bookmark(self):
        before = self.seed()
        a, b, c, d = before['saved']
        result = self.read(before, [c, a]).json()
        self.assertEqual(result['saved'], [b, d])
        self.assertEqual(result['read_count'], 2)
        restore = '/api/trash/' + result['read_undo_id'] + '/restore'
        self.assertEqual(self.member().post(restore, headers=HEADERS).status_code, 404)
        self.client.post(restore, headers=HEADERS).raise_for_status()
        self.assertEqual(self.current(), before)
        self.assertEqual(self.client.post(restore, headers=HEADERS).status_code, 404)

    def test_conflicts_and_invalid_selection_are_atomic(self):
        before = self.seed()
        keys = before['saved']
        self.assertEqual(self.read(before, keys, headers={}).status_code, 403)
        self.assertEqual(self.read(before, []).status_code, 422)
        self.assertEqual(self.read(before, [keys[0], keys[0]]).status_code, 422)
        self.assertEqual(self.read(before, keys + ['unknown']).status_code, 409)
        other = self.member()
        self.assertEqual(self.read(other.get('/api/today?reading_version=true').json(), keys, client=other).status_code, 409)
        self.assertEqual(self.current(), before)
        self.client.delete(self.path + keys[0], headers=HEADERS).raise_for_status()
        self.client.put(self.path + keys[0], headers=HEADERS).raise_for_status()
        self.assertEqual(self.read(before, keys).status_code, 409)
        self.assertEqual(self.current()['saved'], keys)

    def test_undo_preserves_a_newer_save_and_unrelated_changes(self):
        before = self.seed()
        a, b, c, d = before['saved']
        result = self.read(before, [b, d]).json()
        self.client.put(self.path + d, headers=HEADERS).raise_for_status()
        self.client.delete(self.path + c, headers=HEADERS).raise_for_status()
        restore = '/api/trash/' + result['read_undo_id'] + '/restore'
        self.client.post(restore, headers=HEADERS).raise_for_status()
        self.assertEqual(self.current()['saved'], [d, a, b])

    def test_missing_source_does_not_partially_restore(self):
        before = self.seed()
        a, b, c, d = before['saved']
        result = self.read(before, [b, d]).json()
        self.client.delete('/api/bookmarks/' + d, headers=HEADERS).raise_for_status()
        restore = '/api/trash/' + result['read_undo_id'] + '/restore'
        self.assertEqual(self.client.post(restore, headers=HEADERS).status_code, 409)
        self.assertEqual(self.current()['saved'], [a, c])

    def test_bulk_save_keeps_order_dates_and_legacy_response(self):
        before = self.seed()
        a, b, c, d = before['saved']
        for key in (a, c):
            self.client.delete(self.path + key, headers=HEADERS).raise_for_status()
        payload = {'revision': self.current()['later_revision'], 'ids': [c, d, a]}
        saved = self.client.post(self.path + 'save', headers=HEADERS, json=payload).json()
        self.assertEqual(saved['saved'], [c, a, b, d])
        self.assertGreater(saved['later_saved_at'][c], saved['later_saved_at'][a])
        self.assertEqual(saved['later_saved_at'][d], before['later_saved_at'][d])
        self.assertEqual(self.client.post(self.path + 'save', headers=HEADERS, json=payload).status_code, 409)
        payload['revision'] = saved['later_revision']
        self.assertEqual(self.client.post(self.path + 'save', headers=HEADERS, json=payload).json(), saved)
        self.assertEqual(set(self.client.get('/api/today').json()), {'tasks', 'saved'})

    def test_bulk_save_all_or_nothing(self):
        a, b, *_ = self.seed()['saved']
        self.client.delete(self.path + a, headers=HEADERS).raise_for_status()
        before = self.current()
        def save(client, ids, headers=HEADERS):
            revision = client.get('/api/today?reading_version=true').json()['later_revision']
            return client.post(self.path + 'save', headers=headers, json={'revision': revision, 'ids': ids})
        self.assertEqual(save(self.client, [a], {}).status_code, 403)
        self.assertEqual(save(self.client, []).status_code, 422)
        self.assertEqual(save(self.client, [a, a]).status_code, 422)
        self.assertEqual(save(self.client, [str(i) for i in range(501)]).status_code, 422)
        self.assertEqual(save(self.client, [a, 'missing', b]).status_code, 409)
        self.assertEqual(save(self.member(), [a]).status_code, 409)
        self.assertEqual(self.current(), before)

    def test_hidden_shared_bookmark_has_no_date_and_blocks_bulk_save(self):
        self.setup_owner()
        group = self.client.get('/api/portal').json()['tabs'][0]['categories'][0]
        owned = group['links'][0]['id']
        with SessionLocal.begin() as db:
            source = SharedLink(name='Shared', url='https://reading.test/', source_name='Reading', published=True)
            db.add(source)
            db.flush()
            shared_id = source.id
        placed = self.client.post('/api/library/' + shared_id + '/add',
                                  json={'category_id': group['id']}, headers=HEADERS).json()['id']
        doc = self.current()
        self.client.post(self.path + 'save', headers=HEADERS,
                         json={'revision': doc['later_revision'], 'ids': [placed]}).raise_for_status()
        self.assertIn(placed, self.current()['later_saved_at'])
        with SessionLocal.begin() as db:
            db.get(SharedLink, shared_id).published = False
        self.assertEqual(self.current(), doc)
        failed = self.client.post(self.path + 'save', headers=HEADERS,
                                  json={'revision': doc['later_revision'], 'ids': [owned, placed]})
        self.assertEqual(failed.status_code, 409)
        self.assertEqual(self.current(), doc)
