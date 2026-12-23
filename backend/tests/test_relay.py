import json
from copy import deepcopy
from unittest import TestCase
from unittest.mock import MagicMock, patch
import test_bridge
from app.integrations.transport import Client
from app.modules.hub.integrations.inspections import inspect_service
from app.modules.hub.infrastructure.remote import Action
from app.modules.hub.workspace.installed import merge
from app.modules.hub.automation.jobfile import recovered
from app.modules.hub.automation.relay import MusicShelf


class RelayTests(TestCase):
    setUp = test_bridge.BridgeTests.setUp
    setup_owner = test_bridge.BridgeTests.setup_owner
    tearDown = test_bridge.BridgeTests.tearDown
    req = test_bridge.BridgeTests.req
    connect = test_bridge.BridgeTests.connect

    def test_canvas_preferences(self):
        path = "hub/wave/companion"
        self.req(path, dict(delay=-1), 422, "PUT")
        self.req(path, dict(delay=180, hold=60, maintenance={"test": 1000},
                            tiles=[dict(id="music", adaptive_refresh=True)]), method="PUT")
        self.assertTrue(self.req(path)["tiles"][0]["adaptive_refresh"])
        shelf = "hub/wave/music-shelf"
        self.req(shelf, dict(sources=["jf", "koel", "youtube"], covers=True, tastes={"a:Test": 1},
                             smart=[dict(name="A", id="sample", match="any", exclude="live")]), method="PUT")
        self.assertEqual(self.req(shelf)["smart"][0]["match"], "any")
        from app.modules.hub.automation.relay import Sensor
        with self.assertRaises(ValueError):
            Sensor(server="test", field="cache", source_unit="GB", convert="ms")

    def test_metadata_and_appearance(self):
        from app.modules.personal import recordings
        recordings._public.cache_clear()
        self.req("music/metadata", {"username":"user/other"}, 422)
        with patch.object(recordings, "_next_request", 0), patch.object(recordings, "_fetch") as fetch:
            fetch.return_value = {"recordings":[{"title":"Test", "artist-credit":[{"name":"A"}], "releases":[{"title":"Album"}, {"title":"Live", "country":"KR"}]}]}
            result = self.req("music/metadata", {"query":"Test"})
            self.assertEqual(result["tracks"][0]["album"], "Album")
            self.assertEqual(result["tracks"][1]["edition"], "KR")
            self.req("music/metadata", {"query":"Test"})
            self.assertEqual(fetch.call_count, 1)
            fetch.return_value = {"payload":{"listens":[{"track_metadata":{"track_name":"Track", "artist_name":"Test"}, "listened_at":123}]}}
            result = self.req("music/metadata", {"username":"Listener"})
            self.assertEqual(result["tracks"][0]["title"], "Track")
            self.assertEqual(fetch.call_args.args[:2], ("api.listenbrainz.org","1/user/Listener/listens"))
        recordings._public.cache_clear()
        path = "hub/wave/companion"
        self.req(path, {"tiles":[dict(id="music", parts={"rail":["player"]})]}, 422, "PUT")
        tile = dict(id="music", rail=True, home=False, top=True, height=160,
                    accent="blue", parts={"rail":["cover"],"home":[]})
        self.req(path, {"tiles":[tile]}, method="PUT")
        self.assertEqual(self.req(path)["tiles"][0]["parts"], tile["parts"])

    def test_replace_formula_and_notification(self):
        a = self.connect("jsonapi", scope="a", bearer=True)
        b = self.connect("jsonapi", scope="b", bearer=True)
        path = "hub/wave/work-modes"
        formula = dict(id="cpu", name="CPU", first=dict(server=a, field="load"))
        rules = [dict(id="music", watch=a, metric=a)]
        self.req("hub/wave/companion", {"tiles":rules}, method="PUT")
        mode = dict(id="night",name="night",trigger="failure",service=a,tiles=rules)
        self.req(path, dict(modes=[mode], formulas=[formula], policies=[dict(id=a, group=True)]), method="PUT")
        args = dict(kind="service", old=a, new=b)
        ref = "hub/wave/references"
        plan = self.req(ref, args)
        self.assertEqual(len(plan["changes"]), 5)
        self.assertEqual(self.req(path)["formulas"][0]["first"]["server"], a)
        self.req(ref, {**args, "digest":plan["digest"]})
        result = self.req(path)
        self.assertEqual(result["formulas"][0]["first"]["server"], b)
        self.assertEqual(result["modes"][0]["service"], b)
        self.assertEqual(result["modes"][0]["tiles"][0]["watch"], b)
        tile = self.req("hub/wave/companion")["tiles"][0]
        self.assertEqual(tile["watch"], b)
        self.assertEqual(tile["metric"], a)
        self.assertEqual(result["policies"][0]["id"], b)
        self.req(ref, {**args, "digest":plan["digest"]}, 409)

    def test_modes_and_versions(self):
        path = "hub/wave/work-modes"
        self.req(path, {"routes":[dict(id="a", local="https://user:pw@lan")]}, 422, "PUT")
        data = self.req(path, {"modes":[dict(id="work", name="업무", start="08:30", end="19:00")]}, method="PUT")
        changed = self.req(path, dict(data, group=True), method="PUT")
        old = self.req("hub/wave/versions/work-modes")
        self.assertFalse(old[0]["values"]["group"])
        self.assertNotIn("handoff", old[0]["values"])
        self.req(path, data, 409, "PUT")
        self.req(path, dict(changed, **old[0]["values"]), method="PUT")
        self.req("hub/wave/versions/work-modes", method="DELETE")
        self.assertEqual(self.req("hub/wave/versions/work-modes"), [])

    def test_shared_music(self):
        room = self.req("hub/rooms", {"title":"test"})
        url = f"hub/room-music/{room['owner']}/{room['key']}"
        song = dict(id="ABCDEFGHIJK", title="봄")
        value = dict(name="걷기", tracks=[song])
        result = self.req(url, value, method="PUT")
        self.req(url, value, 409, "PUT")
        self.assertEqual(self.req(url)["playlist"], result["playlist"])
        self.req(url, dict(value, tracks=[dict(song, id="file:local")]), 422, "PUT")
        self.req("hub/wave/music-shelf", {"sessions":[dict(id="one", name="산책",tracks=[song])]}, method="PUT")

    def test_music_room_access_changes(self):
        from test_auth import HEADERS
        from test_today import TodayTests

        guest = TodayTests.member(self)
        self.addCleanup(guest.close)
        room = self.req("hub/rooms", {"title": "공동 목록", "members": {"reader": "view"}})
        ident = f"{room['owner']}/{room['key']}"
        path = f"/api/hub/room-music/{ident}"
        body = {"name": "음악", "tracks": [{"id": "ABCDEFGHIJK", "title": "봄"}]}
        self.assertEqual(guest.get(path).json()["role"], "view")
        self.assertEqual(guest.put(path, headers=HEADERS, json=body).status_code, 403)
        room = self.req("hub/rooms/" + ident, {
            "title": room["title"], "revision": room["revision"], "members": {"reader": "edit"}
        }, method="PUT")
        shared = guest.put(path, headers=HEADERS, json=body)
        self.assertEqual(shared.status_code, 200)
        self.assertEqual(guest.put(path, headers=HEADERS, json=body).status_code, 409)
        self.req("hub/rooms/" + ident, {
            "title": room["title"], "revision": room["revision"], "members": {}
        }, method="PUT")
        self.assertEqual(guest.get(path).status_code, 404)
        self.assertEqual(guest.put(path, headers=HEADERS, json=body).status_code, 404)
        self.assertEqual(self.client.get(path).json()["playlist"], shared.json()["playlist"])

    def test_public_playlist(self):
        self.req("music/youtube", {"key": "a" * 24}, method="PUT")
        path = "music/playlist"
        self.req(path, {"id": "https://other/"}, 422)
        item = {
            "snippet": {"resourceId": {"videoId": "bbbbbbbbbbb"}, "title": "Q &amp; A"}
        }
        with patch("app.modules.personal.music.httpx.Client") as client:
            result = client.return_value.__enter__.return_value.get.return_value
            result.json.side_effect = [
                {"items": [item], "nextPageToken": "2"},
                {"items": [item, {"status": {"privacyStatus": "private"}}]},
            ]
            self.assertEqual(
                self.req(path, {"id": "PLaaaaaaaaaaa"}),
                dict(
                    tracks=[dict(id="bbbbbbbbbbb", artist="", title="Q & A")],
                    more=False,
                ),
            )

    def test_view_history(self):
        path = "hub/wave/companion"
        rule = {"id":"shopping","screens":["today"],"pinned":True,"rail_level":"full"}
        first = self.req(path, {"tiles":[rule],"order":["shopping"]}, method="PUT")
        first["tiles"][0]["favorite"] = True
        first["history"] = []
        updated = self.req(path, first, method="PUT")
        self.assertEqual(2, len(updated["history"]))
        self.assertFalse(updated["history"][-1]["before"]["favorite"])
        self.assertTrue(updated["history"][-1]["after"]["favorite"])
        self.req(path, {**updated, "order":["a","a"]}, 422, "PUT")
        self.req(path, {**updated, "tiles":[dict(rule, rail_level="none")]}, 422, "PUT")
        self.req("hub/wave/music-shelf", {"rules":{"gap":21}}, 422, "PUT")
        book = self.req("hub/wave/music-shelf", {"smart":[{"id":"mix","name":"mix","plays":2}], "rules":{"gap":2}}, method="PUT")
        self.assertEqual(book["smart"][0]["plays"], 2)

    def test_bookmark_change(self):
        from app.modules.monitoring.router import change_summary

        normal = {"state":"up", "ms":110}
        slow = {"state":"up", "ms":500}
        self.assertEqual(change_summary([normal,slow]), {})
        self.assertEqual(change_summary([normal]*3 + [slow])["change"], "slow")
        sample = [normal, normal, {"state":"up","ms":150}, slow, slow]
        self.assertEqual(change_summary(sample)["median_ms"], 130)
        self.assertEqual(change_summary([{"state":"down"},normal])["change"], "recovered")

    def test_workspaces_and_guide(self):
        for book, values in [
            ("companion", dict(smart_rail=True, spaces=[dict(id="a", note="test", widgets=["music"])],
                               runbooks=[dict(id="s", steps="check", links=["https://example.test"])])),
            ("music-shelf", dict(folders=["One"], lists=[dict(id="one", name="sample", folder="One")],
                                 pause_before=5, skip_errors=True)),
        ]:
            path = "hub/wave/" + book
            saved = self.req(path, values, method="PUT")
            self.assertEqual(self.req(path), saved)
            self.req(path, dict(saved, revision="stale"), 409, "PUT")
        self.req("hub/wave/companion", {"runbooks": [{"id": "s", "links": ["javascript:test"]}]}, 422, "PUT")
        self.req("hub/wave/music-shelf", {"lists": [{"id":"one","name":"t","folder":"missing"}]}, 422, "PUT")

    def test_companion_view(self):
        path = "hub/wave/companion"
        self.req(path, {"edges": [{"source": "a", "target": "a"}]}, 422, "PUT")
        self.req(path, {"tray": ["a", "a"]}, 422, "PUT")
        self.req(path, {"tiles": [{"id": "music", "duration": 5000}]}, 422, "PUT")
        view = {
            "tiles": [{"id": "music", "tint": True, "hide": ["rail"], "duration": 200}],
            "marks": [{"id": "m", "track": "12345678901", "text": "intro", "at": 12}],
            "edges": [{"source": "a", "target": "b"}],
        }
        stored = self.req(path, view, method="PUT")
        self.assertEqual(stored, self.req(path))
        self.req(path, view, 409, "PUT")

    def test_delta(self):
        path = "hub/wave/companion"
        base = self.req(path, {"tiles": [{"id": "music"}]}, method="PUT")
        delta = {"revision": base["revision"], "fields": {"reserve": 180},
                 "changed": [{"id": "weather", "group": "server"}], "sequence": ["weather", "music"]}
        result = self.req(path, delta, method="PATCH")
        self.assertEqual([t["id"] for t in result["tiles"]], delta["sequence"])
        self.assertEqual(result["reserve"], 180)
        self.req(path, delta, 409, "PATCH")
        self.req(path, {**delta, "revision":result["revision"], "sequence":[]}, 422, "PATCH")
        self.assertEqual(result,self.req(path))

    def test_shelf(self):
        path = "hub/wave/music-shelf"
        song = {"id": "aaaaaaaaaaa", "title": "test"}
        self.req(path, dict(selected="p"), 422, "PUT")
        p = dict(id="p", name="sample", tracks=[song])
        self.req(path, dict(lists=[dict(p, tracks=[song, song])]), 422, "PUT")
        result = self.req(
            path,
            dict(lists=[p], discover=False, start="내 목록", selected="p"),
            method="PUT",
        )
        self.assertEqual(self.req(path), result)
        self.assertEqual(MusicShelf.model_validate(result).selected, "p")
        self.req(path, dict(lists=[p]), 409, "PUT")
        self.assertTrue(self.req("hub/wave/references", {})["versions"]["music-shelf"])

    def test_ref_swap_and_cleanup(self):
        a = self.connect("jsonapi", scope="a", bearer=True)
        b = self.connect("jsonapi", scope="b", bearer=True)
        path = "hub/wave/linkup"
        self.req(
            path,
            dict(
                desktops=[dict(id="desk", name="home", tiles=["music", "widget-lost"])],
                profiles=[
                    dict(
                        id="p", name="profile", link="b", servers=[a], primary=a, note=a
                    )
                ],
            ),
            method="PUT",
        )
        ref = "hub/wave/references"
        r = self.req(ref, {})
        self.assertTrue(any(v["missing"] and v["target"] == "lost" for v in r["rows"]))
        args = dict(old=a, new=b, kind="service")
        plan = self.req(ref, args)
        self.assertEqual(len(plan["changes"]), 2)
        self.assertEqual(self.req(path)["profiles"][0]["primary"], a)
        self.req(ref, dict(**args, digest=plan["digest"]))
        profile = self.req(path)["profiles"][0]
        self.assertEqual((profile["primary"], profile["note"]), (b, a))
        self.req(ref, dict(**args, digest=plan["digest"]), 409)
        digest = self.req(ref, {"kind": "clean"})["digest"]
        self.req(ref, dict(kind="clean", digest=digest))
        self.assertEqual(self.req(path)["desktops"][0]["tiles"], ["music"])

    def test_edition_and_update(self):
        self.assertEqual(
            merge({"v": 1, "b": 0}, {"v": 3, "b": 0}, {"v": 2, "b": 4}),
            {"v": 3, "b": 4},
        )
        path = "hub/wave/installed"
        widget = dict(
            title="temp",
            widget_type="custom.canvas",
            layout=dict(x=0, y=0, w=6, h=5),
            config=dict(blocks=[dict(kind="number", label="v", amount=1)]),
        )

        def publish(revision=""):
            raw = json.dumps(dict(format="dock-widgets-1", slots=[], widgets=[widget]))
            return self.req(
                "hub/wave/packages", dict(name="suite", source=raw, revision=revision)
            )

        def apply(**kw):
            plan = self.req(path, dict(name="suite", **kw))
            self.req(path, dict(name="suite", **kw, digest=plan["digest"]))

        saved = publish()
        apply(package=saved["items"][0]["id"])
        board = self.req("dashboard/layout")
        item = next(v for v in board["widgets"] if v["title"] == "temp")
        item["layout"]["w"] = 8
        self.req("dashboard/layout", board, method="PUT")
        widget["config"]["blocks"][0]["amount"] = 2
        apply(package=publish(saved["revision"])["items"][0]["id"])
        self.assertEqual(self.req(path)[0]["version"], 2)
        item = next(
            v for v in self.req("dashboard/layout")["widgets"] if v["title"] == "temp"
        )
        self.assertEqual(
            (item["layout"]["w"], item["config"]["blocks"][0]["amount"]), (8, 2)
        )
        apply(remove=True)
        self.assertEqual(self.req(path), [])
        self.assertIn(
            "temp", [v["title"] for v in self.req("dashboard/layout")["widgets"]]
        )

    def test_deploy_dry_run_approval_and_stale(self):
        key = self.connect("kubernetes", scope="demo", manage=True)
        path = "hub/remote/" + key
        p = dict(action="release", item="web", question="Deployment")
        obj = dict(
            metadata=dict(namespace="demo", name="web", resourceVersion="v1"),
            kind="Deployment",
            spec=dict(
                replicas=2,
                template=dict(
                    spec=dict(
                        containers=[
                            dict(
                                name="main",
                                image="example:1",
                                env=[{"value": "never-print"}],
                            )
                        ]
                    )
                ),
            ),
        )
        with (
            patch.object(Client, "get", side_effect=lambda *a, **k: deepcopy(obj)),
            patch.object(Client, "exchange") as send,
        ):
            current = self.req(path, p)
            self.assertNotIn("never-print", str(current))
            p["context"] = current["text"].replace("example:1", "example:2")
            plan = self.req(path, p)
            self.assertEqual(send.call_args.kwargs["query"], {"dryRun": "All"})
            apply = dict(p, flag=True, cursor=plan["review"], revision=plan["revision"])
            self.req(path, apply, 403)
            obj["metadata"]["resourceVersion"] = "v2"
            apply["confirm"] = "테스트"
            self.req(path, apply, 409)
            self.assertEqual(send.call_count, 1)
            apply["cursor"] = self.req(path, p)["review"]
            self.req(path, apply)
            self.assertEqual(send.call_count, 3)
            self.assertIn("example:2", send.call_args.kwargs["body"].decode())

    def test_compose_and_sync(self):
        key = self.connect("portainer", scope="1", manage=True)
        stack = {
            "Type": 2,
            "EndpointId": 1,
            "Env": [{"name": "secret", "value": "private"}],
        }
        compose = {"StackFileContent": "services:\n  web:\n    image: test:1\n"}
        path = "hub/remote/" + key
        p = dict(action="release", item="2")
        with (
            patch.object(
                Client,
                "get",
                side_effect=lambda path, **kw: (
                    compose if path.endswith("file") else stack
                ),
            ),
            patch.object(Client, "exchange") as send,
        ):
            state = self.req(path, p)
            self.assertNotIn("private", str(state))
            plan = dict(p, context=state["text"].replace("test:1", "test:2"))
            review = self.req(path, plan)
            self.assertFalse(send.called)
            self.req(
                path,
                dict(
                    plan,
                    cursor=review["review"],
                    revision=state["revision"],
                    confirm="테스트",
                    flag=True,
                ),
            )
            self.assertIn("test:1", self.req(path, p)["restore"])
        key = self.connect("argocd", manage=True)
        p = dict(
            action="release", item="test", context="revision: abc123456\nsync: true\n"
        )
        with (
            patch.object(
                Client,
                "get",
                return_value={
                    "metadata": {"name": "test", "resourceVersion": "1"},
                    "spec": {},
                    "status": {"sync": {"revision": "abc123456"}},
                },
            ),
            patch.object(Client, "exchange") as send,
        ):
            review = self.req("hub/remote/" + key, p)
            self.req(
                "hub/remote/" + key,
                dict(
                    p,
                    cursor=review["review"],
                    revision=review["revision"],
                    confirm="테스트",
                    flag=True,
                ),
            )
            self.assertEqual(send.call_args.args[0], "/api/v1/applications/test/sync")


class AdapterTests(TestCase):
    def test_feeds_without_services(self):
        c = MagicMock(secret="private")

        def rows(k, scope="test", **p):
            return inspect_service(
                c, k, {"scope": scope}, Action(action="inventory_detail", **p)
            )["rows"]

        c.get.return_value = {
            "items": [
                {
                    "metadata": {"name": "sample"},
                    "status": {
                        "conditions": [{"type": "Ready", "status": "True"}],
                        "history": [{"revision": "abc"}],
                    },
                }
            ]
        }
        self.assertEqual(len(rows("flux")), 3)
        self.assertIn("abc", str(rows("argocd")))
        c.get.return_value = {
            "result": [
                {
                    "name": "demo",
                    "status": "healthy",
                    "policies": [{"name": "rule", "decision": "allow"}],
                }
            ]
        }
        self.assertIn("allow", str(rows("cloudflare")))
        c.get.return_value = {"devices": [{"name": "host", "addresses": ["10.0.0.1"]}]}
        self.assertIn("host", str(rows("tailscale")))
        c.get.return_value = [
            {"digest": "sha256:1", "size": 105, "tags": [{"name": "latest"}]}
        ]
        self.assertIn("latest", str(rows("harbor", "user/demo", item="demo/image")))
        c.exchange.return_value = b'{"_msg":"demo message"}\n'
        self.assertIn("demo message", str(rows("victorialogs")))
        c.exchange.return_value = {
            "hits": {"hits": [{"_source": {"message": "test"}}], "total": 1}
        }
        self.assertIn("test", str(rows("opensearch", "user/index", question="test")))
        c.exchange.return_value = b'otelcol_receiver_accepted_spans_total{foo="x"} 23\notelcol_exporter_sent_spans 21\n'
        self.assertIn("23", str(rows("otelcollector")))

    def test_audio_metadata(self):
        from app.modules.personal.recordings import _recording
        from app.modules.hub.workspace.desk_media import koel_tracks
        track = _recording({"title":"a", "releases":[{"id":"a"*36, "media":[{"track":[{"number":"3"}]}]}]})
        self.assertEqual(track["number"], 3)
        self.assertEqual(track["release"], "a"*36)
        rows = koel_tracks("srv", {"songs":[{"id":"a12", "title":"x"}, {"id":"!", "title":"y"}]})
        self.assertEqual([r["id"] for r in rows], ["koel:srv:a12"])

    def test_verify(self):
        job = dict(probe=None, action="restart")
        self.assertFalse(
            recovered(job, {"state": "running", "status": "unhealthy"}, None, 1)
        )
        self.assertTrue(
            recovered(job, {"state": "running", "status": "healthy"}, None, 1)
        )
