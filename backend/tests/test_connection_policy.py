import unittest
from unittest.mock import patch
from urllib.parse import parse_qs

from fastapi import HTTPException

from app.integrations.transport import Client, ServiceError
from app.modules.hub.infrastructure.gitplan import load_safe
from app.modules.personal.recordings import _fetch
from app.modules.sources.network import subsonic


class ConnectionPolicyTests(unittest.TestCase):
    @patch.object(Client, "exchange")
    def test_navidrome_uses_form_credentials_only_on_tls(self, exchange):
        config = {"base_url": "http://music.example", "allow_private": True}
        with self.assertRaises(ServiceError):
            subsonic(Client(config, "demo"), "listener", "ping")
        exchange.assert_not_called()
        config["base_url"] = "https://music.example"
        client = Client(config, "test & +")
        exchange.return_value = {"subsonic-response": {"status": "ok"}}
        subsonic(client, "listener", "ping")
        self.assertEqual(exchange.call_args.args, ("/rest/ping.view",))
        request = exchange.call_args.kwargs
        self.assertEqual(request["method"], "POST")
        self.assertNotIn("query", request)
        form = parse_qs(request["body"].decode())
        self.assertEqual(form["p"], [client.secret])
        self.assertEqual(form["u"], ["listener"])
        self.assertNotIn("apiKey", form)
        exchange.return_value = b"audio"
        self.assertEqual(subsonic(client, "", "stream", id="12"), b"audio")
        form = parse_qs(exchange.call_args.kwargs["body"].decode())
        self.assertEqual(form["apiKey"], [client.secret])
        self.assertEqual(form["id"], ["12"])
        self.assertFalse({"u", "p"} & form.keys())

    @patch("app.modules.personal.recordings.httpx.get")
    def test_music_lookup_uses_only_expected_endpoints(self, get):
        for host, path in [("other.example", "ws/2/recording"), ("api.listenbrainz.org", "other")]:
            with self.assertRaises(HTTPException):
                _fetch(host, path, {})
        get.assert_not_called()
        _fetch("api.listenbrainz.org", "1/user/test%20user/listens", {})
        self.assertEqual(str(get.call_args.args[0]), "https://api.listenbrainz.org/1/user/test%20user/listens")
        self.assertFalse(get.call_args.kwargs["follow_redirects"])

    def test_safe_yaml_rejects_nested_duplicates_and_nonstring_keys(self):
        self.assertEqual(load_safe("items: [{name: demo}]"), {"items": [{"name": "demo"}]})
        for raw in ["items: [{name: a, name: b}]", "key: {1: value}", "items: &a [*a]"]:
            with self.assertRaises(HTTPException):
                load_safe(raw)
