import base64
import io
import struct
import unittest
from unittest.mock import MagicMock, patch
from xml.etree.ElementTree import fromstring

import test_auth as legacy
from app.integrations.transport import Client
from app.modules.sources.network import collect_network
from PIL import Image
from test_auth import HEADERS


class BridgeTests(unittest.TestCase):
    tearDown = legacy.AuthenticationTests.tearDown
    setup_owner = legacy.AuthenticationTests.setup_owner

    def setUp(self):
        legacy.AuthenticationTests.setUp(self)
        self.setup_owner()

    def req(self, path, data=None, code=200, method=None):
        r = self.client.request(
            method or ("POST" if data is not None else "GET"),
            "/api/" + path,
            headers=HEADERS,
            json=data,
        )
        self.assertEqual(r.status_code, code, r.text[:350])
        return r.json()

    def connect(self, kind, **kw):
        row = self.req(
            "integrations/" + kind,
            dict(
                name="테스트", base_url="https://host.test", token="fixture-only", **kw
            ),
        )
        self.assertNotIn("fixture-only", str(row))
        return row["id"]

    def test_archive_and_search(self):
        b = self.req("portal")["tabs"][0]["categories"][0]["links"][0]
        buf = io.BytesIO()
        Image.new("RGB", (30, 30)).save(buf, "PNG")
        path = "hub/pages/" + b["id"]
        self.req(
            path,
            dict(image=base64.b64encode(buf.getvalue()).decode(), text="보관 자료"),
        )
        self.assertEqual(
            self.req("hub/library", dict(q="자료"))["items"][0]["app"], "archive"
        )
        self.assertTrue(self.req(path)["images"][0])
        with patch(
            "app.modules.hub.content.library.public_document",
            return_value=(
                b"<p>visible</p><script>hidden</script>",
                "https://example.org",
            ),
        ):
            self.req(path, {})
        self.assertEqual(self.req(path)["text"], "visible")
        self.req(path, method="DELETE")
        self.req(path, code=404)
        self.req(
            "hub/continue",
            dict(app="wiki", item="article", device="d" * 24, offset=300),
        )
        self.assertEqual(self.req("hub/continue")[0]["offset"], 300)

    def test_docker_verify_then_act(self):
        key = self.connect("docker", bearer=True, manage=True)
        path = "hub/remote/" + key
        container = "a" * 64
        with (
            patch.object(
                Client,
                "get",
                return_value=[dict(Id=container, Names=["/demo"], State="running")],
            ),
            patch.object(Client, "exchange") as send,
        ):
            r = self.req(path, dict(action="containers"))
            req = dict(item=container, action="restart", revision=r["revision"])
            self.req(path, req, code=403)
            self.req(path, dict(req, item="b" * 64, confirm="demo"), code=409)
            self.assertFalse(send.called)
            self.req(path, dict(req, confirm="demo"))
            self.assertEqual(
                send.call_args.args[0], "/containers/" + container + "/restart"
            )
            send.return_value = struct.pack(">BxxxI", 1, 4) + b"done"
            self.assertEqual(
                self.req(path, dict(req, action="logs"))["content"], "done"
            )
        self.req("hub/remote/missing", dict(action="containers"), 404)

    def test_database_endpoints(self):
        self.req(
            "integrations/redis",
            dict(
                name="test",
                base_url="https://example.org:9000",
                allow_private=True,
                scope="reader",
                token="test",
            ),
            422,
        )
        for kind, port, scope in [
            ("redis", 6379, "reader"),
            ("postgresql", 5432, "reader/db"),
        ]:
            r = self.req(
                "integrations/" + kind,
                dict(
                    name=kind,
                    base_url=f"https://example.org:{port}",
                    allow_private=True,
                    scope=scope,
                    token="test",
                ),
            )
            self.assertIn("id", r)
        c = Client(
            dict(base_url="https://example.org:5432", allow_private=True), "secret"
        )
        with (
            patch("app.modules.sources.network.internal", return_value=["192.168.0.2"]),
            patch("psycopg.connect") as conn,
        ):
            conn.return_value.__enter__.return_value.execute.return_value.fetchone.return_value = [
                1,
                2,
                3,
                4,
                5,
                6,
                7,
            ]
            self.assertEqual(
                collect_network(c, dict(platform="postgresql", scope="reader/db"), {})[
                    "metrics"
                ]["active"],
                6,
            )
            self.assertIn("read_only=on", conn.call_args.kwargs["options"])
        c.url = c.url._replace(scheme="http", netloc="example.org:6379")
        sock = MagicMock()
        sock.__enter__.return_value = sock
        raw = b"keyspace_hits:7\r\nkeyspace_misses:3\r\nused_memory:0\r\nconnected_clients:8\r\nevicted_keys:0\r\n"
        sock.makefile.return_value = io.BytesIO(b"+OK\r\n$%d\r\n" % len(raw) + raw)
        with (
            patch("app.modules.sources.network.internal"),
            patch.object(c, "connect", return_value=sock),
        ):
            self.assertEqual(
                collect_network(c, dict(platform="redis", scope="reader"), {})[
                    "metrics"
                ]["ratio"],
                70,
            )

    def test_files(self):
        path = "hub/remote/" + self.connect("webdav", scope="reader")
        xml = fromstring(
            '<multistatus xmlns="DAV:"><response><href>/test.txt</href><getcontentlength>7</getcontentlength></response></multistatus>'
        )
        with patch.object(Client, "exchange", return_value=xml) as read:
            self.req(path, dict(action="preview", item="../other"), 422)
            self.assertFalse(read.called)
            self.assertEqual(
                self.req(path, dict(action="files"))["rows"][0]["name"], "test.txt"
            )
        path = "hub/remote/" + self.connect("minio", scope="reader/us-east-1/test")
        xml = fromstring(
            "<ListBucketResult><Contents><Key>doc.txt</Key><Size>7</Size></Contents></ListBucketResult>"
        )
        with patch.object(Client, "exchange", return_value=xml) as read:
            self.req(path, dict(action="files", bucket="other"), 502)
            self.assertFalse(read.called)
            self.assertEqual(
                self.req(path, dict(action="files", bucket="test"))["rows"][0]["key"],
                "doc.txt",
            )
            self.assertIn("Authorization", read.call_args.kwargs["headers"])

    def test_network(self):
        c = Client(dict(base_url="https://example.test", allow_private=False), "key")
        data = {
            "/api/v1/request": {"results": [], "pageInfo": {"results": 18}},
            "/api/v1/request/count": {"approved": 8, "pending": 10},
            "/library/sections": {"MediaContainer": {"Directory": []}},
            "/status/sessions": {
                "MediaContainer": {
                    "Metadata": [{"title": "Movie", "Player": {"state": "playing"}}]
                }
            },
            "/rest/getArtists.view": {
                "subsonic-response": {"status": "ok", "artists": {"index": []}}
            },
            "/rest/getAlbumList2.view": {
                "subsonic-response": {
                    "status": "ok",
                    "albumList2": {"album": [{"name": "track"}]},
                }
            },
            "/rest/getNowPlaying.view": {
                "subsonic-response": {"status": "ok", "nowPlaying": {}}
            },
            "/api/v1/repos/user/repo": {"open_issues_count": 3},
            "/api/v1/repos/user/repo/pulls": [],
            "/api/v1/repos/user/repo/actions/runs": {
                "workflow_runs": [{"conclusion": "failure"}]
            },
            "/api/stats": {"cameras": {"garage": {"process_fps": 10}}},
            "/api/events": [],
            "/api/v1/results": {
                "data": [
                    dict(
                        download=1,
                        upload=1,
                        download_bits=50000000,
                        upload_bits=4000000,
                        ping=8,
                    )
                ]
            },
            "/api/recipes": {"total": 5, "items": []},
            "/api/households/mealplans": {"total": 0, "items": []},
            "/api/households/shopping/lists": {"total": 0, "items": []},
            "/api/tags": {"models": [{"name": "one"}]},
            "/api/models": {"data": [{"id": "model"}]},
            "/api/http/routers": [
                dict(status="enabled", tls={}, service="one", name="route")
            ],
            "/api/http/services": [],
        }
        with patch.object(c, "exchange", side_effect=lambda path, **kw: data[path]):
            for kind, key, value in [
                ("jellyseerr", "pending", 10),
                ("plex", "playing", 1),
                ("navidrome", "albums", 1),
                ("gitea", "failed", 1),
                ("frigate", "fps", 10),
                ("speedtest", "down", 50),
                ("mealie", "recipes", 5),
                ("ollama", "models", 1),
                ("openwebui", "models", 1),
                ("traefik", "tls", 1),
            ]:
                self.assertEqual(
                    collect_network(c, dict(platform=kind, scope="user/repo"), {})[
                        "metrics"
                    ][key],
                    value,
                )

    def test_history(self):
        key = self.connect("traefik", bearer=True)
        with patch.object(Client, "get", return_value=[]):
            self.req("integrations/traefik/" + key + "/refresh", {})
        self.assertEqual(
            self.req("hub/observations")["series"][key][0][1]["routers"], 0
        )
        self.req("integrations/traefik/" + key, method="DELETE")
        self.assertNotIn(key, self.req("hub/observations")["series"])
