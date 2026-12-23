import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

import test_auth as legacy
from app.modules.hub.automation.flows import match_conditions, tick
from app.modules.sources.additional import collect_extra
from app.modules.sources.dav import parse_event, reconcile, serialize
from test_auth import HEADERS


class Expansion(unittest.TestCase):
    tearDown = legacy.AuthenticationTests.tearDown
    setup_owner = legacy.AuthenticationTests.setup_owner

    def setUp(self):
        legacy.AuthenticationTests.setUp(self)
        self.setup_owner()

    def req(self, path, json=None, method=None):
        response = self.client.request(
            method or ("POST" if json is not None else "GET"),
            "/api/" + path,
            headers=HEADERS,
            json=json,
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_partial_conditions(self):
        for logic, decisive in (("any", True), ("all", False)):
            self.assertIs(match_conditions([None, decisive], logic), decisive)
            self.assertIsNone(match_conditions([not decisive, None], logic))
            self.assertIs(
                match_conditions([not decisive, not decisive], logic), not decisive
            )
            self.assertIsNone(match_conditions([], logic))

    def test_hooks(self):
        self.assertTrue(self.req("hub/channels")["vapid"])
        token = self.req("hub/channels/hook", {"endpoint": "create"}, "PUT")["token"]
        self.assertEqual(
            self.client.post("/api/hub/incoming", json={"message": "test"}).status_code,
            401,
        )
        settings = self.req("hub")
        settings.pop("discord")
        settings["settings"]["extra"]["flows"] = [
            {
                "id": "example",
                "name": "Example",
                "logic": "all",
                "webhook": True,
                "incident": True,
                "task": True,
            }
        ]
        self.req("hub", settings, "PUT")
        result = self.client.post(
            "/api/hub/incoming",
            headers={"Authorization": "Bearer " + token},
            json={"message": "test"},
        )
        self.assertEqual(result.status_code, 200)
        tick()
        tick()
        self.assertTrue(self.req("hub/feed")["rules"]["example"]["active"])
        self.assertEqual(len(self.req("workspace/incidents")["records"]), 1)
        self.assertIn("브리핑", self.req("hub/briefing")["message"])
        self.req("hub/report?period=week")

    def test_share_clip_history(self):
        share = self.req(
            "hub/shares",
            {
                "title": "T",
                "links": [],
                "widgets": [{"name": "sample", "text": "123"}],
                "days": 1,
            },
        )
        header = {"x-dock-share": share["token"]}
        self.assertEqual(
            self.client.get("/api/hub/public", headers=header).json()["title"], "T"
        )
        self.req("hub/shares", method="DELETE")
        self.assertEqual(
            self.client.get("/api/hub/public", headers=header).status_code, 404
        )
        clip = self.req("hub/clips", {"kind": "text", "value": "note"})
        self.assertEqual(self.req("hub/clips/" + next(iter(clip)), method="DELETE"), {})
        grid = self.req(
            "dashboard/bookmarks",
            {"revision": "", "tiles": [{"i": "music", "x": 0, "y": 0, "w": 6, "h": 3}]},
            "PUT",
        )
        self.req(
            "dashboard/bookmarks", {"revision": grid["revision"], "tiles": []}, "PUT"
        )
        self.assertEqual(
            self.req("hub/ops")["layouts"]["default"][0]["tiles"][0]["i"], "music"
        )

    def test_calendar_and_backup(self):
        zone = ZoneInfo("Asia/Seoul")
        item = dict(
            id="a",
            title="테스트,점검",
            day="2026-12-15",
            time="08:30",
            minutes=30,
            place="",
            repeat="한 번",
        )
        text = serialize(item, zone).decode()
        self.assertEqual(
            parse_event(text, zone), {k: v for k, v in item.items() if k != "id"}
        )
        remote = dict(item, etag='"v1"', raw=text)
        remote.pop("id")
        with patch(
            "app.modules.sources.dav.read_calendar",
            return_value=({"demo.ics": remote}, 0),
        ):
            records, prior, report = reconcile(None, "user", zone, [], {}, set())
        self.assertEqual(report["pulled"], 1)
        records[0]["title"] = "local"
        with patch(
            "app.modules.sources.dav.read_calendar",
            return_value=(
                {"demo.ics": dict(remote, title="remote", etag='"v2"', raw=text)},
                0,
            ),
        ):
            self.assertEqual(
                reconcile(None, "user", zone, records, prior, set())[2]["conflicts"], 1
            )
        first = self.req(
            "workspace/calendar", {"revision": "", "records": [item]}, "PUT"
        )
        backup = self.req(
            "backups/export", {"include_apps": True, "include_today": True}
        )
        stale = self.req("backups/import-preview", {"document": backup})
        self.req(
            "workspace/calendar", {"revision": first["revision"], "records": []}, "PUT"
        )
        refused = self.client.post(
            "/api/backups/import",
            headers=HEADERS,
            json={
                "preview_id": stale["preview_id"],
                "apply_apps": True,
                "mode": "replace",
            },
        )
        self.assertEqual(refused.status_code, 409, refused.text)
        self.assertEqual(self.req("workspace/calendar")["records"], [])
        preview = self.req("backups/import-preview", {"document": backup})
        self.req(
            "backups/import",
            {
                "preview_id": preview["preview_id"],
                "apply_apps": True,
                "mode": "replace",
            },
        )
        self.assertEqual(self.req("workspace/calendar")["records"], [item])

    def test_providers(self):
        class Fake:
            secret = "private"

            def exchange(self, path, **kw):
                if path == "/api/auth":
                    return {"session": {"sid": "test-sid"}}
                if kw["method"] == "PROPFIND":
                    return []
                raise AssertionError(path)

            def get(self, path, **kw):
                return {
                    "/api/v1/alarms": {"alarms": {"temp": {"status": "CRITICAL"}}},
                    "/api/v1/data": {"data": [[0, 2, 8]]},
                    "/ocs/v2.php/cloud/user": {
                        "ocs": {"data": {"quota": {"used": 2**30, "free": 2**31}}}
                    },
                    "/api/diagnostics/interface/get_interface_statistics": {
                        "statistics": {"wan": {"ibytes": 2**30, "obytes": 2**29}}
                    },
                    "/api/stats/summary": {
                        "queries": {"total": 100, "blocked": 20, "percent_blocked": 20}
                    },
                    "/api/v3/core/users/": {"pagination": {"count": 12}},
                    "/api/v3/events/events/": {"pagination": {"count": 3}},
                    "/rest/system/connections": {
                        "connections": {"a": {"connected": True}}
                    },
                    "/rest/db/completion": {"completion": 82},
                    "/api/statistics/": {"documents_total": 10, "documents_inbox": 2},
                    "/api/4/cpu": {"total": 32},
                    "/api/4/mem": {"percent": 50},
                    "/api/v3/queue": {"records": [], "totalRecords": 1},
                    "/api/v3/movie": [{"hasFile": True}],
                    "/api/v3/series": [{"statistics": {"episodeFileCount": 5}}],
                    "/api/v1/workflows/default": {
                        "items": [
                            {
                                "metadata": {"name": "job"},
                                "status": {"phase": "Succeeded"},
                            }
                        ]
                    },
                }[path]

        for kind, key, amount in [
            ("netdata", "critical", 1),
            ("nextcloud", "used", 1),
            ("opnsense", "received", 1),
            ("pihole", "blocked", 20),
            ("authentik", "users", 12),
            ("syncthing", "completion", 82),
            ("paperless", "inbox", 2),
            ("glances", "memory", 50),
            ("radarr", "downloaded", 1),
            ("sonarr", "downloaded", 5),
            ("argoworkflows", "success", 1),
        ]:
            self.assertEqual(
                collect_extra(Fake(), {"platform": kind, "scope": "default"}, {})[
                    "metrics"
                ][key],
                amount,
            )

        with patch(
            "app.modules.sources.dav.read_calendar",
            return_value=(
                {"example.ics": {"day": "2030-01-01", "title": "Example"}},
                0,
            ),
        ):
            self.assertEqual(
                collect_extra(Fake(), {"platform": "caldav"}, {})["metrics"]["events"],
                1,
            )
        with patch(
            "app.modules.sources.additional.ups",
            return_value={"battery.runtime": "1800", "battery.charge": "94"},
        ):
            self.assertEqual(
                collect_extra(Fake(), {"platform": "nut"}, {})["metrics"]["runtime"], 30
            )
