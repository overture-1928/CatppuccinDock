import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

import test_auth
from app.main import app
from app.db.models import Setting
from app.db.session import SessionLocal
from test_auth import HEADERS

KEY = 'private-test-key-for-music'
CONFIG = '/api/music/youtube'
SEARCH = '/api/music/search'


class MusicTests(unittest.TestCase):
    setUp = test_auth.AuthenticationTests.setUp
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner

    def test_scoped_credential(self):
        self.assertEqual(self.client.get(CONFIG).status_code, 401)
        self.setup_owner()
        self.assertEqual(self.client.put(CONFIG, json={'key': KEY}).status_code, 403)
        self.assertEqual(self.client.put(CONFIG, headers=HEADERS, json={'key': 'bad'}).status_code, 422)
        self.assertEqual(self.client.put(CONFIG, headers=HEADERS, json={'key': KEY}).json(), {'connected': True})
        self.assertEqual(self.client.get(CONFIG).json(), {'connected': True})
        with SessionLocal() as db:
            self.assertNotIn(KEY, str(db.query(Setting).filter(Setting.key.like('youtube:%')).one().value))
        account = {'username': 'other', 'password': 'an-independent-password'}
        self.client.post('/api/admin/users', json=account, headers=HEADERS).raise_for_status()
        other = TestClient(app)
        other.post('/api/auth/login', json=account, headers=HEADERS).raise_for_status()
        self.assertEqual(other.get(CONFIG).json(), {'connected': False})
        self.assertEqual(other.post(SEARCH, json={'query': 'music'}, headers=HEADERS).status_code, 409)
        self.assertEqual(self.client.delete(CONFIG, headers=HEADERS).json(), {'connected': False})
        self.assertEqual(self.client.get(CONFIG).json(), {'connected': False})

    @patch('app.modules.personal.music.httpx.get')
    def test_lengths(self, get):
        self.setup_owner()
        self.client.put(CONFIG, headers=HEADERS, json={'key': KEY}).raise_for_status()
        get.return_value = httpx.Response(200, request=httpx.Request('GET', 'https://example.test'),
            json={"items": [{"id": "abc123_-456", "contentDetails": {"duration": "PT1H3M4S"}}]})
        url = "/api/music/durations"
        self.assertEqual(self.client.post(url, headers=HEADERS, json={"ids": ["oops"]}).status_code, 422)
        self.assertEqual(self.client.post(url, headers=HEADERS, json={"ids": ["abc123_-456"]}).json(), {"abc123_-456": 3784})

    @patch('app.modules.personal.music.httpx.get')
    def test_search(self, get):
        self.setup_owner()
        self.client.put(CONFIG, headers=HEADERS, json={'key': KEY}).raise_for_status()
        item = {'id': {'videoId': 'abc123_-456'}, 'snippet': {'title': 'Here &amp; now', 'channelTitle': 'Artist'}}
        get.return_value = httpx.Response(200, request=httpx.Request('GET', 'https://example.test'),
                                          json={'items': [item, {**item, 'id': {'videoId': 'bad/url'}}]})
        data = {'query': '음악'}
        self.assertEqual(self.client.post(SEARCH, json=data).status_code, 403)
        self.assertEqual(self.client.post(SEARCH, headers=HEADERS, json={'query': ' '}).status_code, 422)
        self.assertEqual(self.client.post(SEARCH, headers=HEADERS, json=data).json(),
                         [{'id': 'abc123_-456', 'title': 'Here & now', 'artist': 'Artist'}])
        self.assertEqual(get.call_args.kwargs['headers']['X-Goog-Api-Key'], KEY)
        self.assertEqual(get.call_args.kwargs['params']['q'], '음악')
        get.return_value = httpx.Response(403, text=KEY)
        error = self.client.post(SEARCH, headers=HEADERS, json=data)
        self.assertEqual(error.status_code, 422)
        self.assertNotIn(KEY, error.text)
        get.side_effect = httpx.TimeoutException(KEY)
        self.assertEqual(self.client.post(SEARCH, headers=HEADERS, json=data).status_code, 502)
        for _ in range(12):
            self.client.post(SEARCH, headers=HEADERS, json=data)
        self.assertEqual(self.client.post(SEARCH, headers=HEADERS, json=data).status_code, 429)
