import unittest

from .info_views import bind_view, check_bins


class InfoViewTests(unittest.TestCase):
    def bind(self, kind, channels, rows):
        fields = list(channels.values())
        spec = {"component": kind, "title": "Example", "table": "result",
                "channels": channels, "labels": {field: field for field in fields}}
        return bind_view(spec, {"result": rows}, {"result": fields})

    def test_missing_and_zero_are_both_valid_metric_results(self):
        for rows in ([], [{"n": None}], [{"n": 0}]):
            self.bind("metric", {"value": "n"}, rows)
        with self.assertRaisesRegex(ValueError, "one result row"):
            self.bind("metric", {"value": "n"}, [{"n": 0}, {"n": 2}])

    def test_histogram_preserves_empty_bins_and_rejects_overlaps(self):
        channels = {"lower": "a", "upper": "b", "value": "n"}
        first = {"a": 0, "b": 2, "n": 0}
        self.bind("histogram", channels, [first, {"a": 2, "b": 4, "n": 1}])
        with self.assertRaisesRegex(ValueError, "overlap"):
            self.bind("histogram", channels, [first, {"a": 1, "b": 3, "n": 2}])

    def test_requested_start_and_interior_zero_bins_are_required(self):
        channels = {"lower": "a", "upper": "b", "value": "n"}
        rows = [{"a": 2, "b": 4, "n": 7}]
        spec = self.bind("histogram", channels, rows)
        with self.assertRaisesRegex(ValueError, "requested start"):
            check_bins(spec, {"result": rows}, {"start": 0, "width": 2})
        with self.assertRaisesRegex(ValueError, "empty interval"):
            check_bins(spec, {"result": rows + [{"a": 6, "b": 8, "n": 1}]}, {"start": 2})
        check_bins(spec, {"result": [{"a": 0, "b": 2, "n": 0}] + rows}, {"start": 0, "width": 2})

    def test_matrix_requires_one_record_per_cell(self):
        channels = {"x": "year", "y": "track", "value": "count"}
        row = {"year": 2015, "track": "InfoVis", "count": 0}
        self.bind("heatmap", channels, [row])
        with self.assertRaisesRegex(ValueError, "one result row per mark"):
            self.bind("heatmap", channels, [row, row])

    def test_multiple_series_use_time_and_series_as_key(self):
        rows = [{"year": 2020, "track": "A", "n": None}, {"year": 2020, "track": "B", "n": 0}]
        spec = self.bind("trend", {"x": "year", "series": "track", "value": "n"}, rows)
        self.assertEqual(spec["key"], ["year", "track"])
        with self.assertRaisesRegex(ValueError, "one result row"):
            self.bind("trend", {"x": "year", "value": "n"}, rows)

    def test_scatter_allows_identical_positions_for_distinct_observations(self):
        rows = [{"paper": "A", "authors": 2, "cites": 9}, {"paper": "B", "authors": 2, "cites": 9}]
        spec = self.bind("scatter", {"x": "authors", "y": "cites", "id": "paper"}, rows)
        self.assertEqual(spec["key"], ["paper"])

    def test_records_can_have_text_only_and_shares_must_be_nonnegative(self):
        self.bind("records", {"id": "title"}, [{"title": "A"}])
        with self.assertRaisesRegex(ValueError, "nonnegative"):
            self.bind("composition", {"part": "track", "value": "n"}, [{"track": "A", "n": -1}])


    def test_table_only_needs_labels_when_result_columns_identify_rows(self):
        rows = [{"title": "Same", "doi": "A"}, {"title": "Same", "doi": "B"}]
        spec = {"component": "records", "title": "Papers", "table": "r", "labels": {"title": "Paper"}}
        view = bind_view(spec, {"r": rows}, {"r": ["title", "doi"]})
        self.assertEqual(view["key"], ["doi"])
        self.assertEqual(view["labels"], {"title": "Paper"})
