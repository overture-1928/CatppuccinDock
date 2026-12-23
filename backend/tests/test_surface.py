import unittest
from unittest.mock import MagicMock, patch
import test_auth as legacy
import test_bridge
from fastapi import HTTPException
from app.db.models import User
from app.db.session import SessionLocal
from app.integrations.transport import Client
from app.modules.hub.teams import collaboration as sharing
from app.modules.sources.catalog import collect_catalog
from app.modules.sources.adapters import ADAPTERS, FIELDS


class SurfaceTests(unittest.TestCase):
    tearDown = legacy.AuthenticationTests.tearDown
    setup_owner = legacy.AuthenticationTests.setup_owner
    setUp = test_bridge.BridgeTests.setUp
    req = test_bridge.BridgeTests.req
    connect = test_bridge.BridgeTests.connect

    def test_owner_and_granted_access_revision_and_revocation(self):
        with SessionLocal.begin() as db:
            member = User(username="reader", role="member")
            db.add(member)
            db.flush()
            db.expunge(member)
        room = self.req(
            "hub/rooms",
            {
                "title": "team",
                "members": {"reader": "view"},
                "entries": [
                    {"kind": "북마크", "title": "site", "url": "https://example.org"}
                ],
            },
        )
        key = room["key"]
        self.assertEqual(sharing.rooms(member)[0]["role"], "view")
        path = f"hub/rooms/{room['owner']}/{key}"
        body = dict(title="new", revision=room["revision"])
        with self.assertRaises(HTTPException) as ex:
            sharing.update(room["owner"], key, sharing.Space(**body), member)
        self.assertEqual(ex.exception.status_code, 403)
        result = self.req(path, dict(**body, members={"reader": "edit"}), method="PUT")
        self.req(path, body, 409, method="PUT")
        body.update(revision=result["revision"])
        with self.assertRaises(HTTPException):
            sharing.update(
                room["owner"], key, sharing.Space(**body, members={}), member
            )
        result = sharing.update(room["owner"], key, sharing.Space(**body), member)
        self.assertEqual(self.req("hub/rooms")[0]["title"], "new")
        self.req(
            path,
            dict(title="only me", revision=result["revision"], members={}),
            method="PUT",
        )
        self.assertEqual(sharing.rooms(member), [])
        self.req(
            "hub/rooms",
            dict(
                title="private",
                entries=[dict(kind="북마크", title="x", url="javascript:bad")],
            ),
            422,
        )

    def test_music_and_counts(self):
        key = "hub/personal/music"
        self.req(
            key,
            dict(id="12345678901", title="title", offset=50, device="dev"),
            method="PUT",
        )
        self.assertEqual(self.req(key)["offset"], 50)
        self.req(key, method="DELETE")
        self.assertEqual(self.req(key), {})
        for _ in range(2):
            self.req("hub/personal/usage", dict(kind="app", target="music"))
        self.assertEqual(
            sum(r["app:music"] for r in self.req("hub/personal/usage").values()), 2
        )

    def test_screen_rack_and_bookmark_bindings(self):
        config = self.req("hub")
        data = dict(settings=config["settings"], revision=config["revision"])
        extra = data["settings"]["extra"]
        extra.update(
            dynamic={"clock": {"servers": ["server"], "field": "cpu"}},
            bindings={"link": ["server"]},
            rack=[dict(rack="A", asset="a", height=2, start=2)],
        )
        updated = self.req("hub", data, method="PUT")
        self.assertEqual(updated["settings"]["extra"]["dynamic"], extra["dynamic"])
        data["revision"] = updated["revision"]
        extra["rack"].append(dict(rack="A", asset="b", height=1, start=3))
        self.req("hub", data, 422, method="PUT")

    def test_current_and_previous_comparison(self):
        b = self.req("portal")["tabs"][0]["categories"][0]["links"][0]
        key = "hub/pages/" + b["id"]
        with patch(
            "app.modules.hub.content.library.scrape",
            side_effect=[("first", []), ("second", []), ("third", [])],
        ):
            self.req(key, {})
            self.req(key, {})
            self.assertIn(
                "-first", self.req(key + "/compare?archived=true", {})["lines"]
            )
            self.assertIn("+third", self.req(key + "/compare", {})["lines"])
        self.req(key + "/watch", {}, 404)
        config = self.req("hub")
        config["settings"]["extra"]["watchPages"] = [b["id"]]
        self.req(
            "hub",
            dict(settings=config["settings"], revision=config["revision"]),
            method="PUT",
        )
        with patch("app.modules.hub.content.library.scrape", return_value=("new", [])) as fetch:
            self.assertTrue(self.req(key + "/watch", {})["changed"])
            self.assertFalse(self.req(key + "/watch", {})["changed"])
            fetch.assert_called_once()

    def test_sync_and_silence_require_expected_server(self):
        link = self.connect("vikunja", scope="1")
        key = "hub/remote/" + link
        with (
            patch.object(Client, "get", return_value=[]) as get,
            patch.object(Client, "exchange") as send,
        ):
            revision = self.req(key, {"action": "browse"})["revision"]
            req = dict(
                action="sync", question="title", confirm="테스트", revision=revision
            )
            self.req(key, dict(req, revision="bad"), 403)
            self.req(key, dict(req, item="10"), 422)
            send.assert_not_called()
            self.req(key, req)
            self.assertEqual(send.call_args.args[0], "/api/v1/projects/1/tasks")
            get.assert_called()
        alert = self.connect("alertmanager", bearer=True)
        key = "hub/remote/" + alert
        rows = [
            dict(
                fingerprint="abc",
                labels={"alertname": "CPU"},
                status={"state": "active"},
            )
        ]
        with (
            patch.object(Client, "get", return_value=rows),
            patch.object(Client, "exchange", return_value={"silenceID": "ack"}) as send,
        ):
            rev = self.req(key, dict(action="browse"))["revision"]
            self.req(
                key, dict(action="silence", confirm="테스트", revision=rev, item="abc")
            )
            self.assertEqual(send.call_args.args[0], "/api/v2/silences")
            self.assertIn(b'"isRegex": false', send.call_args.kwargs["body"])

    def test_api_readers(self):
        cases = {
            "alertmanager": ("", [[], []], []),
            "victoria": (
                "up",
                [{"data": {"resultType": "vector", "result": [{"value": [1, "2"]}]}}],
                [],
            ),
            "influxdb": (
                "org/home/sensors/temp",
                [],
                [b"#type\n_time,_value\n2026,4.5\n"],
            ),
            "opensearch": (
                "read/logs",
                [],
                [
                    {
                        "hits": {
                            "total": {"value": 1},
                            "hits": [{"_source": {"message": "ok"}}],
                        }
                    }
                ],
            ),
            "jaeger": (
                "api",
                [
                    {
                        "data": [
                            {
                                "spans": [
                                    dict(
                                        traceID="t", duration=2000, operationName="read"
                                    )
                                ]
                            }
                        ]
                    }
                ],
                [],
            ),
            "beszel": (
                "",
                [
                    dict(
                        totalItems=1,
                        items=[
                            dict(name="host", status="up", info={"cpu": 34, "mp": 50})
                        ],
                    )
                ],
                [],
            ),
            "tailscale": ("-", [dict(devices=[dict(name="host")])], []),
            "wireguard": (
                "",
                [],
                [
                    b'wireguard_sent_bytes_total{peer="x"} 100\nwireguard_latest_handshake_seconds 1\n'
                ],
            ),
            "cloudtunnel": ("a", [dict(result=[dict(status="healthy", name="t")])], []),
            "technitium": (
                "",
                [
                    {
                        "response": {
                            "stats": {
                                "totalQueries": 50,
                                "totalBlocked": 1,
                                "totalCached": 9,
                            }
                        }
                    }
                ],
                [],
            ),
            "harbor": ("u/p", [[dict(name="p/db", artifact_count=2)]], []),
            "renovate": (
                "a/b",
                [[dict(title="Dependency Dashboard", body="- [ ] update")]],
                [],
            ),
            "audiobookshelf": (
                "books",
                [
                    dict(
                        results=[
                            dict(
                                id="book",
                                media=dict(metadata={"title": "a"}, duration=3600),
                            )
                        ],
                        total=1,
                    )
                ],
                [],
            ),
            "kavita": ("", [[{}]], [dict(token="temporary"), [dict(name="s")]]),
            "homebox": ("", [dict(total=1, items=[dict(name="nut", quantity=2)])], []),
            "actual": (
                "a",
                [
                    {"data": [dict(id="bank", name="A", workingBalance=500)]},
                    {"data": [dict(amount=-50)]},
                ],
                [],
            ),
            "linkwarden": (
                "1",
                [
                    dict(
                        response=[dict(id=1, name="t", collectionId=1, url="https://x")]
                    )
                ],
                [],
            ),
            "freshrss": ("", [dict(subscriptions=[]), dict(unreadcounts=[])], []),
            "vikunja": ("1", [[dict(id=1, title="t", done=False, project_id=1)]], []),
            "matrix": (
                "",
                [{"rooms": {"join": {"r": {"timeline": {"events": []}}}}}],
                [],
            ),
        }
        self.assertEqual(
            set(cases), {k for k, v in ADAPTERS.items() if v is collect_catalog}
        )
        for kind, (scope, reads, writes) in cases.items():
            with self.subTest(provider=kind):
                c = MagicMock(secret="fixture-secret")
                c.get.side_effect = reads
                c.exchange.side_effect = writes
                result = collect_catalog(c, dict(platform=kind, scope=scope), {})
                self.assertTrue(set(result["metrics"]).issubset(FIELDS[kind]))
                self.assertNotIn(c.secret, str(result))

    def test_explorer_records_must_be_in_the_selected_library(self):
        path = "hub/remote/" + self.connect("audiobookshelf", scope="books")
        item = dict(
            libraryId="books",
            media=dict(
                tracks=[dict(index=0)],
                audioFiles=[dict(ino="223", metadata=dict(filename="chapter.m4b"))],
            ),
        )
        with (
            patch.object(Client, "get", return_value=item),
            patch.object(Client, "exchange", return_value=b"sound") as audio,
        ):
            rows = self.req(path, dict(action="browse", item="i"))["rows"]
            self.assertEqual(rows, [dict(id="223", title="chapter.m4b")])
            self.req(path, dict(action="listen", item="i", cursor="222"), 422)
            audio.assert_not_called()
            response = self.client.post(
                "/api/" + path,
                json=dict(action="listen", item="i", cursor="223"),
                headers=legacy.HEADERS,
            )
            self.assertEqual(response.content, b"sound")
            self.assertEqual(response.headers["content-type"], "audio/mp4")
            item["libraryId"] = "another"
            self.req(path, dict(action="listen", item="i", cursor="223"), 422)

    def test_import_and_write_boundaries(self):
        path = "hub/remote/" + self.connect("linkwarden", scope="2")
        link = dict(id=3, collectionId=2, url="https://safe.example", name="link")
        with (
            patch.object(
                Client,
                "get",
                return_value=dict(response=[link, dict(link, id=4, collectionId=4)]),
            ),
            patch.object(Client, "exchange") as put,
        ):
            result = self.req(path, dict(action="browse"))
            self.assertEqual([x["id"] for x in result["rows"]], ["3"])
            params = dict(
                action="sync",
                question="update",
                confirm="테스트",
                revision=result["revision"],
                context="https://valid.test",
            )
            self.req(path, dict(params, item="4"), 422)
            self.req(path, dict(params, context="javascript:bad"), 422)
            put.assert_not_called()
            self.req(path, params)
            self.assertEqual(put.call_args.kwargs["method"], "POST")
        rss = "hub/remote/" + self.connect("freshrss")
        with (
            patch.object(Client, "get", return_value=dict(subscriptions=[])),
            patch.object(Client, "exchange", side_effect=[b"token", b"OK"]) as send,
        ):
            revision = self.req(rss, dict(action="browse"))["revision"]
            self.req(
                rss,
                dict(
                    action="sync",
                    flag=True,
                    confirm="테스트",
                    revision=revision,
                    item="tag:google.com,2005:reader/item/0001",
                ),
            )
            self.assertIn(b"com.google%2Fread", send.call_args.kwargs["body"])

    def test_discovery_and_file_search(self):
        key = "hub/remote/" + self.connect("kubernetes", scope="home")
        items = [
            dict(
                metadata=dict(uid="u", namespace="home", name="api"),
                spec=dict(ports=[dict(port=443)]),
            )
        ]
        with patch.object(Client, "get", return_value=dict(items=items)) as read:
            rows = self.req(key, dict(action="discover"))["rows"]
            self.assertEqual(rows[0]["url"], "https://api.home.svc.cluster.local:443")
            self.assertEqual(read.call_args.args[0], "/api/v1/namespaces/home/services")
        key = "hub/remote/" + self.connect("nextcloud", scope="reader")
        with patch(
            "app.modules.hub.portability.exchange.list_files",
            side_effect=[
                {"rows": [dict(name="folder", folder=True, key="folder/")]},
                {"rows": [dict(name="API.md", key="folder/API.md", folder=False)]},
            ],
        ) as read:
            hits = self.req(key, dict(action="find", question="api"))["rows"]
            self.assertEqual(hits[0]["path"], "folder/API.md")
            self.assertTrue(
                read.call_args.args[0].url.path.endswith("/remote.php/dav/files/reader")
            )
