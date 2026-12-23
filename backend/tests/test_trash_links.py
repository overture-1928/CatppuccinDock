import time
import unittest

import test_auth
import test_today
from test_auth import HEADERS
from app.db.models import Bookmark, SharedLink, SharedPlacement, TrashItem
from app.db.session import SessionLocal


class LinkRecoveryTests(unittest.TestCase):
    setUp = test_auth.AuthenticationTests.setUp
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner
    member = test_today.TodayTests.member
    path = '/api/trash/links'

    def seed(self):
        self.setup_owner()
        tabs = self.client.get('/api/portal').json()['tabs']
        self.origin = tabs[0]['categories'][0]
        self.tab = tabs[0]['id']
        self.target = tabs[1]['categories'][0]['id']
        self.origins = {l['id']: cat['id'] for cat in tabs[0]['categories'] for l in cat['links']}
        self.keys = list(self.origins)[:3]

    def items(self):
        return self.client.get(self.path).json()['rows']

    def batch(self, action, **extra):
        response = self.client.post('/api/bookmark-tools/bulk', headers=HEADERS,
                                    json={'action': action, 'ids': self.keys, **extra})
        response.raise_for_status()
        return response.json()['undo_id']

    def recover(self, pairs, mode='deleted', client=None, headers=HEADERS, target=None):
        return (client or self.client).post(self.path + '/restore', headers=headers, json={
            'mode': mode, 'category_id': target,
            'picks': [{'entry': entry, 'id': key} for entry, key in pairs]})

    def restore(self, key):
        return self.client.post('/api/trash/' + key + '/restore', headers=HEADERS)

    def test_bulk_saved_dates_and_remaining_expiry(self):
        self.seed()
        a, b, c = self.keys
        for key in self.keys:
            self.client.put('/api/today/later/' + key, headers=HEADERS).raise_for_status()
        url = '/api/today?reading_version=true'
        before = self.client.get(url).json()
        with SessionLocal.begin() as db:
            db.get(Bookmark, a).url = 'https://docs.example/path?private=123'
        entry = self.batch('delete')
        expiry = self.items()[0]['expires']
        self.assertNotIn('private', self.client.get(self.path).text)
        self.assertEqual(self.recover([(entry, b), (entry, a)]).json()['count'], 2)
        self.assertEqual(self.client.get(url).json()['saved'], [b, a])
        self.assertEqual([(r['id'], r['expires']) for r in self.items()], [(c, expiry)])
        self.assertEqual(self.recover([(entry, a), (entry, c)]).status_code, 409)
        self.restore(entry).raise_for_status()
        self.assertEqual(self.client.get(url).json(), before)

    def test_extract_without_recreating_a_deleted_tab_or_consuming_its_structure(self):
        self.seed()
        entry = self.client.delete('/api/tabs/' + self.tab, headers=HEADERS).json()['trash_id']
        self.assertFalse(self.items()[0]['original'])
        self.assertEqual(self.recover([(entry, self.keys[0])]).status_code, 409)
        self.recover([(entry, i) for i in self.keys], target=self.target).raise_for_status()
        self.assertNotIn(self.tab, [t['id'] for t in self.client.get('/api/portal').json()['tabs']])
        self.restore(entry).raise_for_status()
        with SessionLocal() as db:
            self.assertEqual(db.get(Bookmark, self.keys[0]).category_id, self.target)
        tabs = self.client.get('/api/portal').json()['tabs']
        self.assertIn(self.tab, [t['id'] for t in tabs])

    def test_ownership_invalid_and_expired_selection_are_atomic(self):
        self.seed()
        a, b, _ = self.keys
        first, second = [self.client.delete('/api/bookmarks/' + i, headers=HEADERS).json()['trash_id'] for i in (a,b)]
        both = [(first, a), (second, b)]
        member = self.member()
        target = member.get('/api/portal').json()['tabs'][0]['categories'][0]['id']
        self.assertFalse(member.get(self.path).json()['rows'])
        self.assertEqual(self.recover(both, client=member).status_code, 409)
        self.assertEqual(self.recover(both, target=target).status_code, 409)
        self.assertEqual(self.recover(both, headers={}).status_code, 403)
        self.assertEqual(self.recover(both * 2).status_code, 422)
        self.assertEqual(self.recover(both, 'read').status_code, 409)
        with SessionLocal.begin() as db:
            db.get(TrashItem, second).expires_at = time.time() - 1
        self.assertEqual(self.recover(both).status_code, 409)
        self.assertEqual([r['id'] for r in self.items()], [a])

    def test_only_unchanged_moves_can_be_reversed(self):
        self.seed()
        a, b, c = self.keys
        entry = self.batch('move', category_id=self.target)
        self.assertEqual({r['mode'] for r in self.items()}, {'moved'})
        with SessionLocal.begin() as db:
            db.get(Bookmark, a).name = 'edited after move'
        self.assertEqual(self.recover([(entry, a), (entry, b)], 'moved').status_code, 409)
        self.recover([(entry, b)], 'moved').raise_for_status()
        with SessionLocal() as db:
            self.assertEqual(db.get(Bookmark, b).category_id, self.origins[b])
            self.assertEqual(db.get(Bookmark, c).category_id, self.target)
            self.assertEqual(db.get(Bookmark, a).name, 'edited after move')
        self.assertEqual({r['id'] for r in self.items()}, {a, c})

    def test_reading_selection_preserves_new_saves(self):
        self.seed()
        a, b, c = self.keys
        for key in self.keys:
            self.client.put('/api/today/later/' + key, headers=HEADERS).raise_for_status()
        revision = self.client.get('/api/today?reading_version=true').json()['later_revision']
        entry = self.client.post('/api/today/later/read', headers=HEADERS,
                                 json={'ids': self.keys, 'revision': revision}).json()['read_undo_id']
        self.client.put('/api/today/later/' + b, headers=HEADERS).raise_for_status()
        self.assertEqual(self.recover([(entry, b)], 'read').status_code, 409)
        self.recover([(entry, a)], 'read').raise_for_status()
        self.assertEqual(self.client.get('/api/today').json()['saved'], [b, a])
        self.restore(entry).raise_for_status()
        self.assertEqual(self.client.get('/api/today').json()['saved'], [b, c, a])

    def test_shared_link_filtered_at_preview_and_rechecked_on_commit(self):
        self.seed()
        with SessionLocal.begin() as db:
            source = SharedLink(name='Private feed', url='https://shared.example/', source_name='Fixture', published=True)
            db.add(source)
            db.flush()
            shared = source.id
        key = self.client.post('/api/library/' + shared + '/add', headers=HEADERS,
                               json={'category_id': self.origin['id']}).json()['id']
        entry = self.client.delete('/api/bookmarks/' + key, headers=HEADERS).json()['trash_id']
        self.assertTrue(self.items()[0]['managed'])
        with SessionLocal.begin() as db:
            db.get(SharedLink, shared).published = False
        self.assertEqual(self.items(), [])
        self.assertEqual(self.recover([(entry, key)]).status_code, 409)
        with SessionLocal.begin() as db:
            db.get(SharedLink, shared).published = True
        self.recover([(entry, key)], target=self.target).raise_for_status()
        with SessionLocal() as db:
            self.assertEqual(db.get(SharedPlacement, key).link_id, shared)

    def test_multiple_deletions_in_one_order_and_no_intermediate_undo(self):
        self.seed()
        entries = [self.client.delete('/api/bookmarks/' + i, headers=HEADERS).json()['trash_id'] for i in self.keys]
        pairs = list(zip(entries, self.keys))[::-1]
        self.recover(pairs, target=self.target).raise_for_status()
        self.assertFalse(self.items())
        tabs = self.client.get('/api/portal').json()['tabs']
        target = next(c for t in tabs for c in t['categories'] if c['id'] == self.target)
        self.assertEqual([l['id'] for l in target['links'][-3:]], self.keys[::-1])
        self.assertEqual(self.recover(pairs, target=self.target).status_code, 409)

    def test_cannot_treat_an_edit_with_annotations_as_a_simple_move(self):
        self.seed()
        key = self.keys[0]
        result = self.client.put('/api/bookmarks/' + key, headers=HEADERS, json={
            'category_id': self.target, 'name': 'Different title', 'url': 'https://private.test/',
            'annotation': {'before': {'tags': [], 'note': ''}, 'after': {'tags': [], 'note': 'private note'}},
        })
        result.raise_for_status()
        entry = result.json()['undo_id']
        self.assertFalse(self.items())
        self.assertEqual(self.recover([(entry, key)], 'moved').status_code, 409)
        self.restore(entry).raise_for_status()
