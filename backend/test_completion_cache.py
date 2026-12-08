"""Exact-repeat caching and host validation without calling a model service."""

import json
import os
import tempfile
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from . import agents, completion_cache, data


PLAN = {"view_layout":"custom", "readout":None, "data": "query", "counts":{"counts":{"n":"papers"}}, "analysis_task": "Count papers", "view_task": "Show count", "docs_query": "bar"}
QUERY = {"queries": {"counts": "SELECT count(*) AS n FROM works WHERE is_seed=1"}, "scope": "Seed papers"}
VIEW = {"interaction_check": {"action":"click","table":"counts","column":"n"}, "title": "Count", "summary": "Seed papers", "source": "function render(root, d) {root.innerHTML='<button data-atlas-probe>Total</button><output data-atlas-readout></output>'; root.firstChild.onclick=()=>root.lastChild.textContent=d.counts[0].n}"}


class CompletionCacheTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = data.prepare(self.folder)
        self.enterContext(patch.dict(os.environ, {
            "ATLAS_PROVIDER": "api", "ATLAS_BASE_URL": "https://one.invalid/v1/",
            "ATLAS_MODEL": "requested", "ATLAS_API_KEY": "test-secret",
        }))
        self.replies = {"Coordinator": PLAN, "Analyst": QUERY, "View agent": VIEW}

        def reply(provider, model, instructions, payload, timeout, *, role, usage_hook):
            usage_hook({"total_tokens": 30})
            response = self.replies[role]
            if isinstance(response, list):
                response = response.pop(0)
            if isinstance(response, Exception):
                raise response
            text = response if isinstance(response, str) else json.dumps(response)
            return text, "served-model"

        self.api = self.enterContext(patch.object(agents.model_api, "chat_completion", side_effect=reply))
        self.preview = self.enterContext(patch.object(agents, "preview_view", return_value="Rendered"))

    def run_question(self, old=None, question="How many papers?"):
        record = {"run_id": uuid.uuid4().hex, "question": question, "events": [], "dataset_version": "snapshot"}
        agents.run_job(record, old, self.db, "fixture", lambda row: None)
        return record

    def entries(self):
        return [json.loads(path.read_text()) for path in (self.folder / "model-cache").glob("*.json")]

    def test_repeat_uses_disk_hits_and_rechecks_sql_and_preview(self):
        with patch.object(data, "execute", wraps=data.execute) as execute:
            first = self.run_question()
            second = self.run_question()
        self.assertEqual(first["usage"]["api_calls"], 3)
        self.assertEqual(sum(c["total_tokens"] for c in first["usage"]["calls"]), 90)
        self.assertEqual(second["usage"], {"api_calls": 0, "local_cache_hits": 3, "calls": []})
        self.assertEqual(first["datasets"], second["datasets"])
        self.assertEqual(second["datasets"]["counts"], [{"n": data.catalog()["seed_count"]}])
        self.assertEqual(first["models"], second["models"])
        self.assertEqual(sum(e["tool"] == "model_cache" for e in second["events"]), 3)
        self.assertEqual(self.api.call_count, 3)
        self.assertEqual(execute.call_count, 2)
        self.assertEqual(self.preview.call_count, 2)
        self.assertNotIn("test-secret", json.dumps(self.entries()))

    def test_failures_only_store_the_subsequent_accepted_responses(self):
        self.replies["Coordinator"] = ["bad JSON", PLAN]
        self.replies["Analyst"] = [{"queries": {"x": "SELECT missing_column FROM works"}}, QUERY]
        self.replies["View agent"] = [{**VIEW, "source": "function render() { throw Error('invalid') }"}, VIEW]
        self.preview.side_effect = [ValueError("Preview failed"), "Rendered"]
        result = self.run_question()
        self.assertEqual(result["usage"]["api_calls"], 6)
        self.assertEqual([c["total_tokens"] for c in result["usage"]["calls"]], [30] * 6)
        self.assertCountEqual([e["response"] for e in self.entries()], [PLAN, QUERY, VIEW])
        self.preview.side_effect = None
        repeated = self.run_question()
        self.assertEqual(repeated["usage"], {"api_calls": 0, "local_cache_hits": 3, "calls": []})
        self.assertEqual(repeated["source"], VIEW["source"])
        self.assertEqual(self.api.call_count, 6)
        self.assertEqual(self.preview.call_count, 3)

    def test_followup_keys_include_hidden_previous_rows(self):
        old = self.run_question()
        self.replies["Coordinator"] = {**PLAN, "data": "reuse"}
        old["datasets"]["counts"] = [{"n": i} for i in range(10)]
        first = self.run_question(old, "Show the same rows")
        self.assertEqual(first["usage"]["api_calls"], 2)
        repeated = self.run_question({**old, "run_id": "same-history"}, "Show the same rows")
        self.assertEqual(repeated["usage"]["local_cache_hits"], 2)
        old["datasets"]["counts"][5]["n"] = 99
        changed = self.run_question(old, "Show the same rows")
        self.assertEqual(changed["usage"]["local_cache_hits"], 0)
        self.assertEqual(changed["usage"]["api_calls"], 2)

    def test_view_misses_when_sql_changes_a_row_outside_the_preview(self):
        result = {"columns": ["n"], "rows": [{"n": i} for i in range(10)]}
        with patch.object(data, "execute", return_value=result):
            self.run_question()
            result["rows"][5]["n"] = 99
            changed = self.run_question()
        self.assertEqual(changed["usage"]["local_cache_hits"], 2)
        self.assertEqual([c["role"] for c in changed["usage"]["calls"]], ["View agent"])

    def test_cached_view_that_fails_revalidation_is_evicted(self):
        self.run_question()
        repaired = {**VIEW, "source": "function render(root, d) {root.textContent = 'Papers: ' + d.counts[0].n}"}
        self.replies["View agent"] = repaired
        self.preview.side_effect = [ValueError("Preview failed"), "Rendered"]
        result = self.run_question()
        self.assertEqual(result["source"], repaired["source"])
        self.assertEqual(result["usage"]["api_calls"], 1)
        self.assertCountEqual([e["response"] for e in self.entries()], [PLAN, QUERY, repaired])
        # A later failure invalidates both the original request and its repaired response.
        self.preview.side_effect = ValueError("Preview unavailable")
        with self.assertRaisesRegex(ValueError, "Preview unavailable"):
            self.run_question()
        self.assertCountEqual([e["response"] for e in self.entries()], [PLAN, QUERY])

    def test_retry_chart_reuses_failed_rows_and_calls_only_the_view(self):
        failed = self.run_question()
        failed.update(status="failed", source="", error="View response was truncated.")
        fresh = {"run_id": "retry", "question": failed["question"], "events": [], "dataset_version": "snapshot"}
        self.api.reset_mock()
        # An unrelated cached test view would hide how many paid attempts are allowed.
        for path in (self.folder / "model-cache").glob("*.json"):
            if json.loads(path.read_text())["response"] == VIEW:
                path.unlink()
        with patch.object(data, "execute", side_effect=AssertionError("SQL ran twice")):
            self.preview.side_effect = ValueError("Wrong visible readout")
            with self.assertRaisesRegex(ValueError, "Wrong visible readout"):
                agents.run_job(fresh, None, self.db, "fixture", lambda row: None, retry_view=failed)
        self.assertEqual([c["role"] for c in fresh["usage"]["calls"]], ["View agent"])
        self.assertEqual(fresh["datasets"], failed["datasets"])
        self.assertEqual(fresh["data_run_id"], failed["data_run_id"])
        self.assertEqual(self.api.call_count, 1)
        self.assertNotIn("source", fresh)
        self.assertEqual(fresh["unpublished_view"], VIEW)

    def test_retry_revalidates_saved_chart_before_spending(self):
        failed = self.run_question()
        failed.update(status="failed", source="", unpublished_view=VIEW)
        fresh = {"run_id": "replay", "question": failed["question"], "events": []}
        self.api.reset_mock()
        self.preview.reset_mock()
        agents.run_job(fresh, None, self.db, "fixture", lambda row: None, retry_view=failed)
        self.api.assert_not_called()
        self.preview.assert_called_once()
        self.assertEqual(fresh["source"], VIEW["source"])
        self.assertEqual(fresh["usage"]["api_calls"], 0)

    def test_temporary_failure_retries_only_the_current_step(self):
        self.replies["View agent"] = [agents.model_api.TemporaryModelError("busy", 0), VIEW]
        with patch.object(data, "execute", wraps=data.execute) as execute:
            r = self.run_question()
        self.assertEqual(execute.call_count, 1)
        self.assertEqual([c["role"] for c in r["usage"]["calls"]], ["Coordinator","Analyst","View agent","View agent"])
        self.assertEqual(r["usage"]["api_calls"], 4)
        self.assertEqual([e["actor"] for e in r["events"] if e["tool"] == "retry"], ["View agent"])

    def test_one_transport_retry_across_roles_and_long_wait_stops(self):
        busy = agents.model_api.TemporaryModelError("busy", 0)
        self.replies["Coordinator"] = [busy, PLAN]
        self.replies["Analyst"] = [busy, QUERY]
        with self.assertRaisesRegex(RuntimeError, "busy"):
            self.run_question()
        self.assertEqual(self.api.call_count, 3)
        self.replies["Coordinator"] = agents.model_api.TemporaryModelError("try later", 60)
        self.api.reset_mock()
        with self.assertRaisesRegex(RuntimeError, "try later"):
            self.run_question(question="Different question")
        self.assertEqual(self.api.call_count, 1)

    def test_analysis_retry_resumes_plan_and_chart_retry_keeps_its_call_limit(self):
        fresh = {"run_id": "retry-plan", "question": "Count them", "events": []}
        agents.run_job(fresh, None, self.db, "fixture", lambda _: None, saved_plan=PLAN)
        self.assertEqual([c["role"] for c in fresh["usage"]["calls"]], ["Analyst","View agent"])
        fresh.update(status="failed", error="Chart unavailable")
        self.replies["View agent"] = agents.model_api.TemporaryModelError("busy", 0)
        self.api.reset_mock()
        retry = {"run_id":"retry-view","question":fresh["question"],"events":[]}
        with self.assertRaisesRegex(RuntimeError, "busy"):
            agents.run_job(retry, None, self.db, "fixture", lambda _: None, retry_view=fresh)
        self.assertEqual(self.api.call_count, 1)

    def test_local_chart_edit_is_cached_as_a_replayable_full_view(self):
        self.replies["View agent"] = [VIEW, {"edits":[{"find":"Total</button>","replace":"Papers</button>"}]}]
        self.preview.side_effect = [ValueError("Wrong label"), "Rendered"]
        fixed = self.run_question()
        self.assertIn("Papers</button>", fixed["source"])
        self.preview.side_effect = None
        repeated = self.run_question()
        self.assertEqual(repeated["source"], fixed["source"])
        self.assertEqual(repeated["usage"]["api_calls"], 0)

    def test_custom_view_can_look_up_another_api_before_publication(self):
        self.replies["View agent"] = [{"lookup": "d3.chordDirected"}, VIEW]
        result = self.run_question()
        self.assertEqual(result["usage"]["api_calls"], 4)
        self.assertEqual(len([event for event in result["events"] if event["tool"] == "search_docs"]), 2)
        self.assertEqual(self.run_question()["usage"]["api_calls"], 0)

    def test_sql_is_repaired_if_the_planned_readout_field_is_missing(self):
        readout = {"table": "counts", "columns": ["n"]}
        self.replies["Coordinator"] = {**PLAN, "readout": readout}
        self.replies["Analyst"] = [{"queries": {"counts": "SELECT 10 AS other"}}, QUERY]
        result = self.run_question()
        self.assertEqual(result["usage"]["api_calls"], 4)
        self.assertEqual(self.preview.call_args.kwargs["readout"], readout)
        self.assertEqual(result["interaction_check"], {"action": "select_rows"})

    def test_count_is_displayed_without_a_chart_generation_call(self):
        self.replies["Coordinator"] = {**PLAN, "view_layout": "metric"}
        self.replies["Analyst"] = {**QUERY, "display": {"component": "metric", "table": "counts",
            "title": "Papers in the collection", "channels": {"value": "n"}, "labels": {"n": "Papers"}}}
        result = self.run_question()
        self.assertEqual(result["interaction_check"], {"action": "metric", "table": "counts", "column": "n"})
        self.assertEqual(result["usage"]["api_calls"], 2)
        self.assertIn("infoGraphic", result["source"])

    def test_chart_binding_repair_reuses_sql_rows(self):
        self.replies["Coordinator"] = {**PLAN, "view_layout": "metric"}
        good = {"component": "metric", "table": "counts", "title": "Papers",
                "channels": {"value": "n"}, "labels": {"n": "Count"}}
        self.replies["Analyst"] = {**QUERY, "display": {**good, "channels": {"value": "missing"}}}
        self.replies["View agent"] = good
        with patch.object(data, "execute", wraps=data.execute) as execute:
            result = self.run_question()
        self.assertEqual(execute.call_count, 1)
        self.assertEqual(result["display"], good)
        self.assertEqual(result["usage"]["api_calls"], 3)

    def test_histogram_fixes_inclusive_bounds_in_sql_before_drawing(self):
        self.replies["Coordinator"] = {**PLAN, "counts": {}, "view_layout": "histogram", "readout": {"table": "bins", "columns": ["bin_start", "bin_end", "frequency"]}, "histogram_bins": {"start": 0, "width": 2}}
        binding = {"component": "histogram", "table": "bins", "title": "Frequency",
                   "channels": {"lower": "bin_start", "upper": "bin_end", "value": "frequency"},
                   "labels": {"bin_start": "From", "bin_end": "To (exclusive)", "frequency": "Count"}}
        self.replies["Analyst"] = [
            {"queries": {"bins": "SELECT 0 AS bin_start, 1 AS bin_end, 4 AS frequency"}},
            {"queries": {"bins": "SELECT 0 AS bin_start, 2 AS bin_end, 4 AS frequency"}, "display": binding}]
        result = self.run_question()
        self.assertEqual([c["role"] for c in result["usage"]["calls"]], ["Coordinator", "Analyst", "Analyst"])
        self.assertEqual(result["datasets"]["bins"][0]["bin_end"], 2)
        self.assertEqual(result["display"], binding)

    def test_single_table_alias_with_all_requested_columns_needs_no_model_repair(self):
        self.replies["Coordinator"] = {**PLAN, "counts": {"by_year":{"n":"papers"}}, "view_layout": "ranking",
            "readout": {"table": "by_year", "columns": ["year", "n"]}}
        self.replies["Analyst"] = {"queries": {"annual": "SELECT year, count(*) AS n FROM works GROUP BY year"},
            "display": {"component": "ranking", "title": "Annual count", "table": "annual",
                        "channels": {"category": "year", "value": "n"}, "labels": {"year": "Year", "n": "Papers"}}}
        result = self.run_question()
        self.assertEqual(result["usage"]["api_calls"], 2)
        self.assertEqual(set(result["queries"]), {"by_year"})
        self.assertEqual(result["display"]["table"], "by_year")

    def test_standard_chart_checks_requested_detail_fields_and_repairs_only_the_binding(self):
        readout = {"table": "years", "columns": ["year", "vast", "total"]}
        self.replies["Coordinator"] = {**PLAN, "counts": {"years":{"total":"papers"}}, "view_layout": "ranking", "readout": readout}
        binding = {"component": "ranking", "table": "years", "title": "VAST by year",
                   "channels": {"category": "year", "value": "vast"}, "labels": {"year": "Year", "vast": "VAST papers"}}
        self.replies["Analyst"] = {"queries": {"years": "SELECT year, SUM(track='VAST') AS vast, COUNT(*) AS total FROM works GROUP BY year"},
                                   "display": binding}
        self.replies["View agent"] = {**binding, "labels": {**binding["labels"], "total": "All VIS papers"}}
        with patch.object(data, "execute", wraps=data.execute) as execute:
            result = self.run_question()
        self.assertEqual(execute.call_count, 1)
        self.assertEqual(result["display"]["labels"]["total"], "All VIS papers")
        self.assertEqual(self.preview.call_args.kwargs["readout"], readout)
        self.assertTrue(any("total" in e["outcome"] for e in result["events"] if e["tool"] == "validate_view"))

    def test_grain_mismatch_is_returned_to_analyst_before_publication(self):
        joined = " FROM works w JOIN authorships a ON a.work_id=w.id WHERE w.year=2015"
        self.replies["Analyst"] = [
            {"queries": {"counts": "SELECT COUNT(*) AS n" + joined}},
            {"queries": {"counts": "SELECT COUNT(DISTINCT w.id) AS n" + joined}}]
        result = self.run_question()
        self.assertEqual(result["datasets"]["counts"], [{"n": 127}])
        self.assertTrue(any("Counting joined rows changes the answer" in e["outcome"] for e in result["events"]))
        self.assertEqual(sum(c["role"] == "Analyst" for c in result["usage"]["calls"]), 2)

    def test_key_identity_and_concurrent_publication(self):
        fields = dict(
            folder=self.folder, provider="api", base_url="https://one.invalid/v1",
            model="model", role="Analyst", instructions="Use SQL", payload={"x": [2, 1], "y": 2}, context={},
        )
        path = completion_cache.entry_path(**fields)
        self.assertEqual(path, completion_cache.entry_path(**{**fields, "payload": {"y": 2, "x": [2, 1]}}))
        for field, changed in (
            ("provider", "deepseek"), ("base_url", "https://two.invalid/v1"), ("model", "other"),
            ("role", "Coordinator"), ("instructions", "Other policy"), ("payload", {"x": [1, 2], "y": 2}),
        ):
            with self.subTest(field=field):
                self.assertNotEqual(path, completion_cache.entry_path(**{**fields, field: changed}))
        with patch.object(completion_cache, "GENERATION_POLICY_VERSION", "next"):
            self.assertNotEqual(path, completion_cache.entry_path(**fields))
        with ThreadPoolExecutor(max_workers=4) as writers:
            list(writers.map(lambda n: completion_cache.store(path, {"n": n}, str(n)), range(8)))
        entry = completion_cache.read(path)
        self.assertEqual(str(entry["response"]["n"]), entry["model"])
