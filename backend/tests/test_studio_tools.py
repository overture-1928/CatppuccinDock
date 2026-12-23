import time
import unittest
from unittest.mock import patch, Mock
import test_bridge
from app.modules.sources.adapters import ADAPTERS, FIELDS
from app.modules.sources.module import OPTIONAL
from app.integrations.transport import Client
from app.modules.hub.workspace import studio_tools as tools
from app.db.models import DockRecord
from app.db.session import SessionLocal
from sqlalchemy import select


class FeatureTests(unittest.TestCase):
    base = test_bridge.BridgeTests
    setUp = base.setUp
    tearDown = base.tearDown
    setup_owner = base.setup_owner
    req = base.req
    connect = base.connect

    def test_extensions(self):
        docs = {
            "nginxpm": [dict(domain_names=["site"], enabled=1, certificate_id=1)],
            "caddy": dict(x=dict(listen=[":80"], routes=[{}])),
            "haproxy": b"# pxname,svname,status\nmysql,BACKEND,UP\n",
            "scrutiny": dict(
                data=dict(
                    summary=dict(
                        d=dict(
                            device=dict(device_status=0),
                            smart=dict(temp=28, percentage_used=10),
                        )
                    )
                )
            ),
            "librenms": dict(
                ports=[dict(ifName="e", ifInOctets_rate=1000, ifOutOctets_rate=2000)]
            ),
            "observium": dict(devices={"7": dict(hostname="n", status=1)}),
            "fortigate": dict(results=dict(eth0=dict(rx_bytes=55, tx_bytes=42))),
            "protect": [dict(state="CONNECTED", name="cam")],
            "adguarddns": [dict(name="a")],
            "ghactions": dict(
                workflow_runs=[dict(status="completed", conclusion="failure")]
            ),
            "teamcity": dict(build=[dict(status="SUCCESS")]),
            "buildkite": [dict(state="running")],
            "seaweed": dict(Topology=dict(Max=18, Free=3)),
            "garage": dict(knownNodes=4, connectedNodes=4, status="healthy"),
            "gluster": b'gluster_volume_brick_count{vol="abc"} 3\ngluster_brick_status{v="0"} 1',
            "bazarr": dict(total=1, data=[dict(sonarrSeriesId=4)]),
            "overseerr": dict(total=10, pending=4, approved=1),
            "tunarr": [dict(name="TV", groupTitle="G")],
            "ntfy": b'{"event":"message","priority":5}',
            "gotify": dict(messages=[dict(priority=8)]),
            "apprise": b"ok",
            "homey": dict(h=dict(name="n", available=True)),
            "domoticz": dict(result=[dict(Name="n", Status="On")]),
            "scrypted": b"scrypted_cpu_percent 3.5\nscrypted_memory_used_bytes 1048576",
        }
        self.assertEqual(len(docs), 24)
        scopes = {
            "ghactions": "team/dashboard",
            "ntfy": "dock",
            "buildkite": "org",
            "observium": "account",
        }
        for kind, doc in docs.items():
            with self.subTest(kind=kind):
                c = Mock(secret="private123")
                c.get.return_value = c.exchange.return_value = doc
                data = ADAPTERS[kind](c, dict(platform=kind, scope="example"), {})
                self.assertEqual(set(data["metrics"]), FIELDS[kind])
                self.assertNotIn(c.secret, str(data))
                key = self.connect(
                    kind, scope=scopes.get(kind, ""), bearer=kind in OPTIONAL
                )
                # Keep the actual authenticated endpoint, cache and response filter.
                with (
                    patch.object(Client, "get", return_value=doc),
                    patch.object(Client, "exchange", return_value=doc),
                ):
                    saved = self.req(f"integrations/{kind}/{key}/refresh", {})
                if kind == "apprise":
                    # Each request has an independent measured round trip.
                    self.assertGreaterEqual(saved["metrics"].pop("latency"), 0)
                    self.assertGreaterEqual(data["metrics"].pop("latency"), 0)
                self.assertEqual(saved["metrics"], data["metrics"])
                self.assertNotIn("fixture-only", str(saved))
        c = Mock(secret="private123")
        c.get.return_value = {
            "rows": [{"cpu": 15}],
            "echo": c.secret,
            "available": False,
        }
        out = ADAPTERS["mapped"](
            c, dict(platform="mapped", scope="key|rows.0.cpu|echo|available"), {}
        )
        self.assertEqual(out["metrics"], dict(a=15, c=0))
        self.assertEqual(c.get.call_args.kwargs["headers"]["X-API-Key"], c.secret)
        self.connect("mapped", scope="key|rows.0.cpu|available", bearer=True)

    def test_queue_revision(self):
        path = "hub/studio-tools/queue"
        track = dict(id="a" * 11, title="노래")
        self.req(
            path, dict(tracks=[track], current=track["id"], seconds=52), method="PUT"
        )
        self.req(path, dict(tracks=[]), 409, "PUT")
        more = self.req(
            path,
            dict(append=True, tracks=[track, dict(id="z" * 11, title="곡")]),
            method="PUT",
        )
        self.assertEqual(len(more["tracks"]), 2)
        self.assertEqual(more["seconds"], 52)
        self.req(path, dict(tracks=[dict(id="local-file", title="file")]), 422, "PUT")

    def test_job_at_most_once(self):
        path = "hub/studio-tools/jobs"
        p = dict(
            action="restart",
            server="alpha",
            revision="v1",
            item="d" * 64,
            confirm="web",
            due=time.time() + 500,
        )
        with patch.object(
            tools.remote,
            "remote",
            return_value=dict(
                controls=True, revision="v1", rows=[dict(id=p["item"], name="web")]
            ),
        ) as command:
            self.req(path, {**p, "confirm": "wrong"}, 409)
            k = self.req(path, p)[0]["id"]
            self.req(path, p, 409)
            self.req(path + "/" + k, method="DELETE")
            self.req(path, p)
            command.reset_mock()
            with SessionLocal.begin() as db:
                r = db.scalar(
                    select(DockRecord).where(DockRecord.key == "container-jobs")
                )
                r.data = {
                    "rows": [{**x, "due": time.time() - 15} for x in r.data["rows"]]
                }
            tools.tick()
            tools.tick()
            command.assert_called_once()
            self.assertEqual(self.req(path)[0]["status"], "완료")

    def test_config_diff_private(self):
        k = self.connect("docker", bearer=True)
        path = "hub/studio-tools/compare/" + k
        container = dict(Id="e" * 64, Names=["/web"], State="running", Image="web:1")
        details = dict(HostConfig={}, Config=dict(Env=["PASSWORD=hidden"]))
        with patch("app.modules.hub.infrastructure.remote.Client") as client:
            client.return_value.get.side_effect = [
                [container],
                details,
                [container],
                dict(HostConfig={}, Config=dict(Env=["PASSWORD=changed"])),
            ]
            self.assertFalse(self.req(path, {})[0]["changes"])
            result = self.req(path, {})
            self.assertEqual(result[0]["changes"], ["web · 환경 설정"])
            self.assertNotIn("PASSWORD", str(result))

    def test_bookmark_filter_versions_and_excluded_query(self):
        opt = self.req("hub/plus")["prefs"]
        opt["searches"] = {
            "work": dict(name="업무", tab="dev", scope="recent", order="name"),
            "notes": dict(name="관련 메모", scope="notes"),
            "inbox": dict(name="태그 없음", scope="untagged"),
        }
        saved = self.req("hub/plus", opt, method="PUT")
        self.assertEqual(
            self.req("hub/plus")["prefs"]["searches"]["work"]["tab"], "dev"
        )
        self.req("hub/plus", opt, 409, "PUT")
        self.assertEqual(saved["searches"]["notes"]["scope"], "notes")
        self.assertEqual(saved["searches"]["inbox"]["scope"], "untagged")
        saved["searches"]["work"]["query"] = "private text"
        self.req("hub/plus", saved, 422, "PUT")
        saved["searches"]["work"].pop("query")
        saved["searches"]["work"]["scope"] = "all-users"
        self.req("hub/plus", saved, 422, "PUT")

    def test_tile_policy(self):
        opt = self.req("hub/plus")["prefs"]
        opt["tiles"] = dict(music=dict(chart="선", condition="재생 중", tabs=["분석"]))
        opt["hosts"] = {"a": dict(name="host", services=["x", "y"])}
        r = self.req("hub/plus", opt, method="PUT")
        self.assertEqual(r["tiles"]["music"]["tabs"], ["분석"])
        r["tiles"]["music"]["menu"] = "script"
        self.req("hub/plus", r, 422, "PUT")

    def test_cpu_detail_excludes_command_arguments(self):
        client = Mock(secret="token")
        client.get.side_effect = [
            [{"total": 53}],
            [
                {
                    "name": "worker",
                    "cmdline": ["worker", "private"],
                    "cpu_percent": 7,
                    "memory_percent": 5,
                }
            ],
        ]
        d = tools.remote.perform(
            client, "glances", {}, tools.remote.Action(action="cpudetail")
        )
        self.assertEqual(d["cores"], [53])
        self.assertNotIn("private", str(d))

    def test_override_uses_owner_query(self):
        server = self.req(
            "integrations/prometheus",
            dict(name="CPU", base_url="https://metrics.example.org"),
        )["id"]
        w = dict(
            title="test",
            widget_type="prometheus.query",
            integration_id=server,
            layout=dict(x=0, y=0, w=6, h=4),
            config=dict(query="sum(up)", window="1h"),
        )
        d = self.req("dashboard/layout")
        card = self.req(
            "dashboard/layout", dict(revision=d["revision"], widgets=[w]), method="PUT"
        )["widgets"][0]
        path = (
            "integrations/prometheus/"
            + server
            + "/refresh?widget_id="
            + card["id"]
            + "&window="
        )
        self.req(path + "4y", {}, 422)
        with patch("app.modules.prometheus.module.fetch", return_value=[]) as fetch:
            self.req(path + "7d", {})
            self.assertEqual(fetch.call_args.args[2:4], ("sum(up)", "7d"))
        self.assertEqual(
            self.req("dashboard/layout")["widgets"][0]["config"]["window"], "1h"
        )
