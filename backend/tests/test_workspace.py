import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient

import test_auth
from test_auth import HEADERS
from app.main import app
from app.modules.personal.workspace import FORMATS, articles

PATH = '/api/workspace'


class WorkspaceTests(unittest.TestCase):
    setUp = test_auth.AuthenticationTests.setUp
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner

    def test_scope_revision_validation_summary_and_deletion(self):
        path = PATH + '/habits'
        self.assertEqual(self.client.get(path).status_code, 401)
        self.setup_owner()
        self.assertEqual(len(FORMATS), 25)
        self.assertEqual(self.client.get(PATH + '/unknown').status_code, 404)
        self.assertEqual(self.client.get(PATH).json(), {})
        old = {'revision': '', 'records': [{'id': 'a', 'title': '산책', 'days': ['2026-07-01'], 'target': 4}]}
        self.assertEqual(self.client.put(path, json=old).status_code, 403)
        current = self.client.put(path, headers=HEADERS, json=old).json()
        self.assertEqual(self.client.get(path).json(), current)
        self.assertEqual(current['records'], old['records'])
        self.assertEqual(self.client.put(path, headers=HEADERS, json=old).status_code, 409)
        self.assertEqual(self.client.get(PATH).json()['habits']['count'], 1)
        self.assertEqual(self.client.get(PATH+'/goals').json()['records'], [])
        account = {'username': 'other', 'password': 'an-independent-password'}
        self.client.post('/api/admin/users', json=account, headers=HEADERS).raise_for_status()
        other = TestClient(app)
        other.post('/api/auth/login', json=account, headers=HEADERS).raise_for_status()
        self.assertEqual(other.get(path).json(), {'revision': '', 'records': []})
        self.assertEqual(other.put(path, json=current, headers=HEADERS).status_code, 409)
        invalid = [dict(old['records'][0], days=['2025-02-29'])]
        for entries in (invalid, old['records'] * 2, [{'id': 'b', 'title': 'x', 'target': 8}]):
            result = self.client.put(path, headers=HEADERS, json=dict(current, records=entries))
            self.assertEqual(result.status_code, 422)
        self.assertEqual(self.client.get(path).json(), current)
        self.assertEqual(self.client.put(path, headers=HEADERS, json=dict(current, records=[])).json()['records'], [])

    def test_subscriptions(self):
        self.setup_owner()
        url = 'https://news.example.test/feed'
        xml = b'<rss><channel><item><title>A</title><link>/1</link></item></channel></rss>'
        atom = b'<feed xmlns="urn:test"><entry><title>Test</title><link href="https://ok.example/"/></entry><entry><link href="javascript:bad()"/></entry></feed>'
        self.assertEqual(len(articles(atom, url)), 1)
        with self.assertRaises(ValueError):
            articles(b'<!DOCTYPE rss><rss/>', url)
        path = PATH + '/feeds'
        self.client.put(path, json={'revision': '', 'records': [{'title': 'News', 'id': 'one', 'url': url}]}, headers=HEADERS).raise_for_status()
        with patch('app.modules.personal.workspace.public_document', return_value=(xml, url)) as load:
            self.assertEqual(self.client.post(path+'/no/refresh', headers=HEADERS).status_code, 404)
            result = self.client.post(path+'/one/refresh', headers=HEADERS).json()
            load.assert_called_once_with(url, feed=True)
            self.assertEqual(result[0]['url'], 'https://news.example.test/1')
        with patch('app.services.bookmark_metadata.safe_addresses', side_effect=ValueError('invalid')):
            self.assertEqual(self.client.post(path+'/one/refresh', headers=HEADERS).status_code, 422)
