import unittest
from unittest.mock import patch
from types import SimpleNamespace
import test_auth as legacy
from test_auth import HEADERS
from app.modules.hub.worker import record
from app.modules.custom.formula import calculate
from app.integrations.transport import Client


class HubTests(unittest.TestCase):
    tearDown = legacy.AuthenticationTests.tearDown
    setup_owner = legacy.AuthenticationTests.setup_owner

    def setUp(self):
        legacy.AuthenticationTests.setUp(self)
        self.setup_owner()

    def post(self, path, data):
        result = self.client.post("/api/" + path, headers=HEADERS, json=data)
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()

    def test_theme_palettes_are_independent_and_survive_legacy_clients(self):
        state = self.client.get("/api/hub").json()
        state.pop("discord")
        settings = state["settings"]
        self.assertEqual(settings["theme_colors"], {})
        settings["colors"] = {"accent": "#facade"}
        for invalid in [{"latte": {"accent": "red"}}, {"auto": {}}, {"mocha": {"x": "#fe3434"}}]:
            settings["theme_colors"] = invalid
            self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=state).status_code, 422)
        palettes = {"mocha": {"text": "#c0ffee"}, "latte": {}}
        settings["theme_colors"] = palettes
        result = self.client.put("/api/hub", headers=HEADERS, json=state)
        self.assertEqual(result.status_code, 200, result.text)
        state["revision"] = result.json()["revision"]
        settings.pop("theme_colors")
        settings["fixed"] = True
        self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=state).status_code, 200)
        saved = self.client.get("/api/hub").json()["settings"]
        self.assertEqual(saved["theme_colors"], palettes)
        self.assertEqual(saved["colors"], {"accent": "#facade"})

    def test_settings_revision_transfer_and_device_isolation(self):
        result = self.client.get("/api/hub").json()
        result.pop("discord")
        result["settings"]["devices"] = True
        self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=result).status_code, 200)
        self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=result).status_code, 409)
        result["settings"]["plugins"] = [{"type": "app", "name": "x", "url": "javascript:bad"}]
        self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=result).status_code, 422)
        self.post("hub/send", {"message": "hello"})
        self.assertEqual(self.client.get("/api/hub/feed").json()["events"][0]["message"], "hello")
        self.assertEqual(
            self.client.post(
                "/api/hub/send", headers=HEADERS, json={"recipient": "bad", "message": "no"}
            ).status_code,
            404,
        )
        path = "/api/dashboard/bookmarks"
        data = {"revision": "", "tiles": [dict(i="kanban", x=0, y=0, w=6, h=3)]}
        self.assertEqual(
            self.client.put(path + "?device=mobile", headers=HEADERS, json=data).status_code, 200
        )
        self.assertFalse(self.client.get(path).json()["tiles"])
        self.assertEqual(self.client.get(path + "?device=mobile").json()["tiles"], data["tiles"])

    def test_footer_preferences_and_grid_shortcuts_are_independent(self):
        settings = self.client.get("/api/hub").json()
        settings.pop("discord")
        self.assertIsNone(settings["settings"]["footer_items"])
        settings["settings"]["footer_items"] = ["status"]
        result = self.client.put("/api/hub", headers=HEADERS, json=settings)
        self.assertEqual(result.status_code, 200, result.text)
        path = "/api/dashboard/bookmarks"
        tile = dict(i="music", x=0, y=0, w=6, h=3, footer=True)
        grid = {"revision": "", "tiles": [tile]}
        result = self.client.put(path, headers=HEADERS, json=grid)
        self.assertEqual(result.status_code, 200, result.text)
        saved = self.client.get(path).json()
        self.assertEqual(saved["tiles"], [tile])
        saved["tiles"][0]["footer"] = False
        result = self.client.put(path, headers=HEADERS, json=saved)
        self.assertEqual(result.status_code, 200, result.text)
        del tile["footer"]
        self.assertEqual(self.client.get(path).json()["tiles"], [tile])
        self.assertEqual(self.client.get("/api/hub").json()["settings"]["footer_items"], ["status"])

    def test_formula_and_transitions(self):
        self.assertEqual(calculate("(A + 2) * B / 2", [3, 4]), 10)
        for bad in ["A.__class__", "alert(1)", "A/0", "A**2", "A++", "D"]:
            with self.assertRaises(ValueError):
                calculate(bad, [1])
        row = SimpleNamespace(
            state={}, history={}, config=dict(mode="above", threshold=80, minutes=5, interval=60)
        )
        for t in range(60, 360, 60):
            self.assertIsNone(record(row, t, 90))
        self.assertEqual(record(row, 360, 90), "alarm")
        self.assertIsNone(record(row, 420, None))
        self.assertEqual(record(row, 480, 70), "recovery")
        self.assertEqual(row.history["day"][0][2:], [7, 8])

    def test_json_widget_monitor_and_history(self):
        row = self.post(
            "integrations/jsonapi", dict(name="Lab", base_url="https://example.test/api", scope="nodes.0.cpu")
        )
        path = "/api/dashboard/layout"
        data = self.client.get(path).json()
        item = dict(widget_type="jsonapi.summary", integration_id=row["id"], layout=dict(x=0, y=0, w=4, h=3))
        data["widgets"] = [item]
        saved = self.client.put(path, headers=HEADERS, json=data).json()["widgets"][0]
        pid = self.post(
            "hub/probes", dict(name="high", widget=saved["id"], field="value", mode="above", threshold=80)
        )["id"]
        with patch.object(Client, "get", return_value={"nodes": [{"cpu": 95}]}):
            self.post("hub/probes/" + pid + "/check", {})
        feed = self.client.get("/api/hub/feed").json()
        self.assertTrue(feed["probes"][0]["state"]["active"])
        self.assertEqual(feed["events"][0]["kind"], "alarm")
        self.assertEqual(self.client.get("/api/hub/probes/" + pid).json()["month"][0][1], 95)
        self.assertEqual(self.client.post("/api/hub/probes", json={}).status_code, 403)

    def test_service_transitions_and_history_privacy(self):
        path = "integrations/jsonapi"
        token = "private-key"
        server = self.post(
            path,
            dict(
                name="Panel", base_url="https://example.test/service", scope="value", bearer=True, token=token
            ),
        )
        read = path + "/" + server["id"] + "/refresh"
        with patch.object(Client, "get", side_effect=OSError("test")):
            for _ in range(2):
                self.assertEqual(self.client.post("/api/" + read, headers=HEADERS).status_code, 502)
        from app.db.session import SessionLocal
        from app.db.models import ServiceIntegration

        with SessionLocal.begin() as db:
            db.get(ServiceIntegration, server["id"]).result = {}
        with patch.object(Client, "get", return_value={"value": 7}):
            self.post(read, {})
        feed = self.client.get("/api/hub/feed")
        self.assertNotIn(token, feed.text)
        self.assertNotIn("example.test", feed.text)
        self.assertEqual(
            [e["kind"] for e in feed.json()["events"] if e["kind"] != "activity"], ["recovery", "alarm"]
        )
        self.assertTrue(any(e["kind"] == "activity" for e in feed.json()["events"]))

    def test_targeted_transfer_is_visible_only_in_that_session(self):
        from fastapi.testclient import TestClient
        from app.main import app

        other = TestClient(app)
        self.assertEqual(
            other.post("/api/auth/login", json=legacy.CREDENTIALS, headers=HEADERS).status_code, 200
        )
        sid = other.get("/api/account/sessions").json()["current_session"]["id"]
        self.post("hub/send", {"recipient": sid, "message": "private note"})
        self.post("hub/seen", {})
        self.assertNotIn("private note", self.client.get("/api/hub/feed").text)
        message = other.get("/api/hub/feed").json()["events"][0]
        self.assertFalse(message["seen"])
        path = "/api/hub/events/" + message["id"]
        self.client.delete(path, headers=HEADERS)
        self.assertIn("private note", other.get("/api/hub/feed").text)
        other.delete(path, headers=HEADERS)
        self.assertNotIn("private note", other.get("/api/hub/feed").text)
        other.close()

    def test_probe_rejects_another_accounts_widget_and_invalidates_changed_source(self):
        from fastapi.testclient import TestClient
        from app.main import app

        member = dict(legacy.CREDENTIALS, username="other-account")
        self.post("admin/users", member)
        other = TestClient(app)
        self.assertEqual(other.post("/api/auth/login", headers=HEADERS, json=member).status_code, 200)
        original = self.post(
            "integrations/jsonapi", dict(name="Local", base_url="https://example.test/one", scope="value")
        )
        block = dict(kind="jsonapi", server=original["id"], label="one", field="value")
        config = {"blocks": [block, dict(kind="formula", content="A * 2", label="double")]}
        path = "/api/dashboard/layout"
        dash = self.client.get(path).json()
        dash["widgets"] = [dict(widget_type="custom.canvas", config=config, layout=dict(x=0, y=0, w=6, h=3))]
        saved = self.client.put(path, headers=HEADERS, json=dash).json()
        query = dict(widget=saved["widgets"][0]["id"], field="1", name="sensor")
        self.assertEqual(other.post("/api/hub/probes", headers=HEADERS, json=query).status_code, 404)
        bad = {"revision": "", "settings": {"templates": [dict(name="shared", config=config)]}}
        self.assertEqual(other.put("/api/hub", headers=HEADERS, json=bad).status_code, 404)
        pid = self.post("hub/probes", query)["id"]
        record_path = "/api/hub/probes/" + pid
        self.assertEqual(other.get(record_path).status_code, 404)
        with patch.object(Client, "get", return_value={"value": 30}):
            self.post("hub/probes/" + pid + "/check", {})
        self.assertEqual(self.client.get(record_path).json()["day"][0][1], 60)
        saved["widgets"][0]["config"]["blocks"][1]["content"] = "A + 5"
        self.assertEqual(self.client.put(path, headers=HEADERS, json=saved).status_code, 200)
        self.assertEqual(self.client.get(record_path).status_code, 409)
        self.assertTrue(self.client.get("/api/hub/feed").json()["probes"][0]["state"]["invalid"])
        other.close()

    def test_webhook_is_opt_in_and_hidden(self):
        from app.db.models import DockHub
        from app.db.session import SessionLocal
        from app.core.security import cipher
        from app.modules.hub.worker import notify

        path = "/api/hub/discord"
        self.assertEqual(
            self.client.put(path, headers=HEADERS, json={"url": "https://example.test/hook"}).status_code, 422
        )
        url = "https://discord.com/api/webhooks/" + "1" * 17 + "/" + "d" * 48
        response = self.client.put(path, headers=HEADERS, json={"url": url})
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(url, self.client.get("/api/hub").text)
        with SessionLocal() as db:
            hook = db.query(DockHub).one().webhook
            self.assertNotIn(url, hook)
            self.assertEqual(cipher().decrypt(hook.encode()).decode(), url)
        with patch.object(Client, "exchange") as send:
            notify(hook, "unit test")
            self.assertIn(b"allowed_mentions", send.call_args.kwargs["body"])
        self.assertEqual(self.client.put(path, headers=HEADERS, json={"url": ""}).status_code, 200)
        self.assertFalse(self.client.get("/api/hub").json()["discord"])

    def test_rollups_are_bounded_and_errors_do_not_bias_averages(self):
        row = SimpleNamespace(state={}, history={}, config=dict(mode="unavailable", minutes=0, interval=60))
        for i in range(175):
            record(row, 1 + i * 21600, 20)
        self.assertEqual(len(row.history["month"]), 120)
        self.assertEqual(record(row, 2 + 174 * 21600, None), "alarm")
        self.assertEqual(record(row, 3 + 174 * 21600, 40), "recovery")
        for period in ("day", "week", "month"):
            self.assertEqual(row.history[period][-1][1:], [60, 2, 3])

    def test_adapters(self):
        cases = {
            "docker": ("", [[dict(Id="unit", State="running")]], "running", 1),
            "portainer": ("1", [[dict(Id="unit", State="stopped")]], "stopped", 1),
            "kubernetes": ("", [{"items": []}, {"items": []}], "pods", 0),
            "argocd": ("", [{"items": []}], "healthy", 0),
            "truenas": (
                "rest",
                [[{"name": "p", "status": "ONLINE", "allocated": 10, "free": 10}], [], []],
                "usage",
                50,
            ),
            "homeassistant": ("sensor.room", [[dict(entity_id="sensor.room", state="28")]], "value", 28),
            "cloudflare": ("acct", [dict(result=[])], "tunnels", 0),
            "github": ("me/project", [[{}], [], [], dict(workflow_runs=[])], "issues", 1),
            "gitlab": ("22", [[], [{}], [], []], "pulls", 1),
            "immich": (
                "",
                [dict(photos=9, videos=7), dict(diskUseRaw=1, diskUsagePercentage=50)],
                "videos",
                7,
            ),
            "qbittorrent": (
                "user",
                [[dict(name="x", size=20, progress=0.5, dlspeed=20, upspeed=0)]],
                "progress",
                50,
            ),
            "vaultwarden": ("", ["2026-12-01"], "online", 1),
            "pbs": (
                "lab@pbs!reader",
                [dict(data=[dict(store="one", total=100, used=65)]), dict(data=[dict(status="OK")])],
                "usage",
                65,
            ),
        }
        for kind, (scope, results, field, expected) in cases.items():
            with self.subTest(kind=kind):
                conf = dict(name=kind, base_url="https://example.test", scope=scope)
                if kind not in ("github", "gitlab", "docker", "vaultwarden"):
                    conf["token"] = "fake-token-for-tests"
                path = "integrations/" + kind
                row = self.post(path, conf)
                self.assertNotIn("token", row["config"])
                with (
                    patch.object(Client, "get", side_effect=results),
                    patch.object(Client, "exchange", return_value="abc"),
                ):
                    data = self.post(path + "/" + row["id"] + "/refresh", {})
                self.assertEqual(data["metrics"][field], expected)

    def test_alias_is_linked_editable_and_undoable(self):
        first, second = self.client.get("/api/portal").json()["tabs"][0]["categories"][:2]
        original = first["links"][0]
        alias = self.post("bookmarks/" + original["id"] + "/aliases", {"category_id": second["id"]})
        self.assertEqual(alias["url"], original["url"])
        data = dict(category_id=second["id"], url="https://example.test/new", name="new title")
        response = self.client.put("/api/bookmarks/" + alias["id"], headers=HEADERS, json=data)
        self.assertEqual(response.status_code, 200, response.text)
        path = "/api/bookmarks/" + original["id"]
        self.assertEqual(self.client.get(path).json()["name"], "new title")
        self.post("trash/" + response.json()["undo_id"] + "/restore", {})
        self.assertEqual(self.client.get(path).json()["url"], original["url"])
        deleted = self.client.delete("/api/bookmarks/" + alias["id"], headers=HEADERS)
        self.assertEqual(self.client.get(path).status_code, 200)
        data["category_id"] = first["id"]
        self.assertEqual(self.client.put(path, headers=HEADERS, json=data).status_code, 200)
        self.post("trash/" + deleted.json()["trash_id"] + "/restore", {})
        restored = self.client.get("/api/bookmarks/" + alias["id"]).json()
        self.assertEqual(restored["url"], data["url"])

    def test_maintenance_and_last_good_never_feed_old_metrics_to_probes(self):
        from app.db.session import SessionLocal
        from app.db.models import ServiceIntegration
        import time
        import copy

        path = "integrations/jsonapi"
        row = self.post(path, dict(name="Lab", base_url="https://example.test", scope="value"))
        settings = self.client.get("/api/hub").json()
        settings.pop("discord")
        now = int(time.time())
        settings["settings"]["maintenance"] = [dict(service=row["id"], start=now - 30, end=now + 600)]
        saved = self.client.put("/api/hub", headers=HEADERS, json=settings)
        self.assertEqual(saved.status_code, 200, saved.text)
        layout = "/api/dashboard/layout"
        data = self.client.get(layout).json()
        data["widgets"] = [dict(widget_type="jsonapi.summary", integration_id=row["id"],
                               layout=dict(x=0, y=0, w=4, h=3))]
        widget = self.client.put(layout, headers=HEADERS, json=data).json()["widgets"][0]["id"]
        probe = self.post("hub/probes", dict(name="down", widget=widget, field="value", mode="unavailable"))
        read = path + "/" + row["id"] + "/refresh?widget_id=" + widget
        with patch.object(Client, "get", return_value={"value": 27}):
            self.post(read, {})
        with SessionLocal.begin() as db:
            service = db.get(ServiceIntegration, row["id"])
            expired = copy.deepcopy(service.result)
            for entry in expired.values():
                entry["until"] = 0
            service.result = expired
        with patch.object(Client, "get", side_effect=OSError()):
            stale = self.post(read + "&last_good=true", {})
            self.assertEqual(stale["metrics"]["value"], 27)
            self.assertIn("_last_good", stale)
            self.assertEqual(self.client.post("/api/" + read, headers=HEADERS).status_code, 502)
            self.post("hub/probes/" + probe["id"] + "/check", {})
        feed = self.client.get("/api/hub/feed").json()
        self.assertTrue(feed["probes"][0]["state"]["muted"])
        self.assertIsNone(feed["probes"][0]["state"]["value"])
        self.assertNotIn("alarm", [r["kind"] for r in feed["events"]])
        settings = saved.json()
        settings.pop("discord")
        settings["settings"]["maintenance"] = []
        self.assertEqual(self.client.put("/api/hub", headers=HEADERS, json=settings).status_code, 200)
        with SessionLocal.begin() as db:
            service = db.get(ServiceIntegration, row["id"])
            expired = copy.deepcopy(service.result)
            for entry in expired.values():
                entry["until"] = 0
            service.result = expired
        with patch.object(Client, "get", side_effect=OSError()):
            self.assertEqual(self.client.post("/api/" + read, headers=HEADERS).status_code, 502)
        feed = self.client.get("/api/hub/feed").json()
        self.assertIn("alarm", [r["kind"] for r in feed["events"]])

    def test_new_service_metrics_and_sanitized_logs(self):
        import time
        uid = "abcdefab-cdef-abcd-efab-cdefabcdefab"
        for kind, scope, responses, expected in [
            ("grafana", "my-lab/5", [dict(dashboard=dict(title="Lab", version=4, panels=[
                dict(type="row", panels=[dict(id=5, title="CPU", targets=[{}])]), dict(id=6)]))],
             {"panels": 1, "queries": 1, "version": 4}),
            ("unifi", uid, [dict(totalCount=1,data=[dict(state="ONLINE")]),
                            dict(totalCount=1,data=[dict(type="WIRELESS")])], {"wireless": 1, "connected": 1}),
            ("loki", '{job="api"}', [dict(data=dict(resultType="streams",result=[dict(
                values=[["123000000000", "fatal token=my-secret"], ["456000000000", "warning"]])]))],
             {"errors": 1, "warnings": 1, "lines": 2}),
            ("cloudflare", "account/zone", [dict(result=[]), dict(result_info=dict(total_count=7))], {"dns": 7}),
        ]:
            with self.subTest(kind=kind):
                conf = dict(name=kind, base_url="https://example.test", scope=scope)
                if kind in ("unifi", "cloudflare"):
                    conf["token"] = "fake-token-for-tests"
                path = "integrations/" + kind
                row = self.post(path, conf)
                with patch.object(Client, "get", side_effect=responses), patch.object(Client, "exchange", side_effect=OSError()):
                    data = self.post(path + "/" + row["id"] + "/refresh", {})
                self.assertNotIn("my-secret", str(data))
                for field, value in expected.items():
                    self.assertEqual(data["metrics"][field], value)
        path = "integrations/certificate"
        row = self.post(path, dict(name="TLS", base_url="https://example.test"))
        expires = time.strftime("%b %d %H:%M:%S %Y GMT",time.gmtime(time.time()+86400*10.5))
        with patch.object(Client,"certificate",return_value={"notAfter":expires}):
            result = self.post(path + "/" + row["id"] + "/refresh", {})
        self.assertEqual(result["metrics"]["days"], 10)
