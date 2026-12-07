import csv
import json
import tempfile
import unittest
from pathlib import Path

from . import data
from .server import Store


class HarnessTests(unittest.TestCase):
    def test_observed_counts_and_edges(self):
        with tempfile.TemporaryDirectory() as d:
            db = data.prepare(Path(d))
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
            with self.assertRaises(ValueError):
                data.execute(db, "DELETE FROM works")
            with self.assertRaises(ValueError):
                data.execute(db, "ATTACH '/tmp/private' AS other")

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


if __name__ == "__main__":
    unittest.main()
