import csv
import json
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request, urlopen

from . import agents, data
from .server import Handler, Store


class HarnessTests(unittest.TestCase):
    def test_coordinator_repairs_invalid_json_or_action(self):
        good = '{"view_layout":"metric","data":"query","counts":{},"analysis_task":"count rows","view_task":"compare totals","docs_query":"bar"}'
        for broken in ('{"data":"SELECT count(*) FROM works"}', '{"data":'):
            replies = iter([broken, good])
            prompts, events = [], []

            def call(role, instructions, payload):
                prompts.append(dict(payload))
                return agents.decode(next(replies))

            plan = agents.plan_request(
                call, lambda *args: events.append(args), {"previous": {}}
            )
            self.assertEqual(plan["data"], "query")
            self.assertEqual(len(prompts), 2)
            self.assertTrue(prompts[1]["error"])
            self.assertEqual(events[0][:2], ("Coordinator", "validate_plan"))

    def test_observed_counts_and_edges(self):
        with tempfile.TemporaryDirectory() as d:
            db = data.prepare(Path(d), "nju")
            result = data.execute(
                db,
                "SELECT year, count(*) AS n FROM works WHERE is_seed=1 GROUP BY year ORDER BY year",
            )
            with (data.DATA / "works.csv").open() as f:
                seeds = [r for r in csv.DictReader(f) if r["is_seed"] == "1"]
            self.assertEqual(sum(r["n"] for r in result["rows"]), len(seeds))
            stored = data.execute(db, "SELECT citing_id,cited_id FROM citations")[
                "rows"
            ]
            refs = json.loads((data.DATA / "seed_references.json").read_text())
            for edge in stored:
                self.assertIn(edge["cited_id"], refs[edge["citing_id"]])
            unique_endpoints = {
                edge[col] for edge in stored for col in ("citing_id", "cited_id")
            }
            counted = data.execute(
                db,
                "WITH nodes AS (SELECT citing_id FROM citations UNION "
                "SELECT cited_id FROM citations) SELECT count(*) AS n FROM nodes",
            )
            self.assertEqual(counted["rows"], [{"n": len(unique_endpoints)}])
            with self.assertRaises(ValueError):
                data.execute(db, "SELECT count(*) FROM sqlite_master")
            with self.assertRaises(ValueError):
                data.execute(db, "DELETE FROM works")
            with self.assertRaises(ValueError):
                data.execute(db, "ATTACH '/tmp/private' AS other")

    def test_old_nju_threads_and_new_vis_threads_query_their_own_collection(self):
        from concurrent.futures import Future
        with tempfile.TemporaryDirectory() as d:
            state = Path(d)
            databases = {k: data.prepare(state, k) for k in data.COLLECTIONS}
            store = Store(state / "runs")
            nju = next(r for r in store.rows.values() if data.collection_for(r) == "nju")
            for thread, expected in ((nju["thread_id"], "nju"), ("new-vis", "vis")):
                seen = Future()
                def inspect(record, old, db, url, save, **kwargs):
                    seen.set_result((record["collection"], data.execute(db, "SELECT count(*) AS n FROM works WHERE is_seed=1")["rows"][0]["n"]))
                with patch.object(agents, "run_job", side_effect=inspect):
                    store.submit(thread, "Count study papers", "test-count", databases, "unused")
                    self.assertEqual(seen.result(timeout=4), (expected, data.catalog(expected)["seed_count"]))
            with self.assertRaisesRegex(ValueError, "new session"):
                store.submit(nju["thread_id"], "Count papers", "conflict", databases, "unused", collection="vis")

    def test_state_recovery_and_preservation(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            store = Store(folder)
            for rid, status in (("one", "succeeded"), ("two", "running")):
                store.save(
                    dict(run_id=rid, thread_id="history", status=status, created_at=rid)
                )
            reloaded = Store(folder)
            self.assertEqual(
                [r["status"] for r in reloaded.list("history")], ["succeeded", "failed"]
            )

    def test_failed_followup_keeps_previous_chart_and_request_id(self):
        """Exercise the real HTTP and job paths with a deliberately unavailable provider."""
        with (
            tempfile.TemporaryDirectory() as temp,
            patch.dict("os.environ", {"ATLAS_PROVIDER": "unconfigured"}),
        ):
            state = Path(temp)
            initial = {
                "run_id": "prior",
                "thread_id": "test-history",
                "created_at": "2020",
                "status": "succeeded",
                "question": "How many?",
                "datasets": {"counts": [{"n": 3}]},
                "queries": {"counts": "SELECT 3 AS n"},
                "source": "function render(root,datasets){root.textContent=datasets.counts[0].n}",
            }
            with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as http:
                http.store = Store(state / "runs")
                http.store.save(initial)
                http.databases = {k: data.prepare(state, k) for k in data.COLLECTIONS}
                base = f"http://127.0.0.1:{http.server_port}"
                http.preview_url = base + "/preview.html"
                threading.Thread(target=http.serve_forever, daemon=True).start()

                def read(path, body=None):
                    request = Request(
                        base + path,
                        headers={"Content-Type": "application/json"},
                        data=json.dumps(body).encode() if body else None,
                    )
                    with urlopen(request, timeout=3) as response:
                        return json.load(response)

                try:
                    route = "/api/threads/test-history/runs"
                    request = {
                        "question": "Change the label",
                        "request_id": "one-submit",
                    }
                    rid = read(route, request)["run_id"]
                    self.assertEqual(read(route, request)["run_id"], rid)
                    for _ in range(50):
                        failed = read("/api/runs/" + rid)
                        if failed["status"] == "failed":
                            break
                        time.sleep(0.02)
                    self.assertEqual(failed["status"], "failed")
                    self.assertIn("ATLAS_PROVIDER", failed["error"])
                    self.assertEqual(failed["parent_run_id"], "prior")
                    self.assertEqual(read(route, request)["run_id"], rid)
                    self.assertEqual(len(read(route)["runs"]), 2)
                    self.assertEqual(read("/api/runs/prior"), initial)
                    self.assertEqual(Store(state / "runs").rows["prior"], initial)
                    # Retrying an old follow-up must use its original context.
                    http.store.save({**initial, "run_id":"later", "created_at":"9999"})
                    retry_request = {**request, "request_id":"retry-one", "retry_of":rid}
                    retry_id = read(route,retry_request)["run_id"]
                    self.assertNotEqual(retry_id, rid)
                    self.assertEqual(retry_id, read(route,retry_request)["run_id"])
                    retry_row = read("/api/runs/" + retry_id)
                    self.assertEqual(retry_row["parent_run_id"], "prior")
                    self.assertEqual(retry_row["retry_of"], rid)
                finally:
                    http.shutdown()


if __name__ == "__main__":
    unittest.main()
