import tempfile
import unittest
from pathlib import Path

from . import counts, data


class AnalystTools(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.db = data.prepare(Path(cls.temp.name))

    def count(self, sql, unit):
        result = data.execute(self.db, sql)
        counts.verify(self.db, sql, {"n": unit}, result, data.execute)
        return result["rows"][0]["n"]

    def test_same_join_has_two_different_valid_counts(self):
        base = " FROM works w JOIN authorships a ON a.work_id=w.id WHERE w.year=2015"
        self.assertEqual(self.count("SELECT COUNT(*) n" + base, "authorships"), 574)
        with self.assertRaisesRegex(ValueError, "distinct entity IDs"):
            self.count("SELECT COUNT(*) n" + base, "papers")
        self.assertEqual(self.count("SELECT COUNT(DISTINCT w.id) n" + base, "papers"), 127)
        with self.assertRaisesRegex(ValueError, "distinct entity IDs"):
            self.count("SELECT (SELECT COUNT(*)" + base + ") AS n", "papers")
        with self.assertRaisesRegex(ValueError, "identifier"):
            self.count("SELECT COUNT(DISTINCT w.year) n" + base, "papers")
        with self.assertRaisesRegex(ValueError, "distinct entity IDs"):
            self.count("WITH x AS (SELECT w.id AS paper"+base+") SELECT COUNT(*) n FROM x", "papers")
        self.assertEqual(self.count("WITH x AS (SELECT DISTINCT w.id AS paper"+base+") SELECT COUNT(*) n FROM x", "papers"), 127)

    def test_authors_and_citations(self):
        with self.assertRaisesRegex(ValueError, "distinct entity IDs"):
            self.count("SELECT COUNT(*) n FROM authorships", "authors")
        self.assertGreater(self.count("SELECT COUNT(DISTINCT author) n FROM authorships", "authors"), 0)
        self.assertEqual(self.count("SELECT COUNT(*) n FROM citations", "citations"), 3942)

    def test_whole_graph_rank_and_path(self):
        result = data.execute(self.db, "SELECT COUNT(*) n, SUM(pagerank) total FROM citation_ranks")["rows"][0]
        self.assertEqual(result["n"], 1003)
        self.assertAlmostEqual(result["total"], 1)
        first = data.execute(self.db, "SELECT title,local_citations FROM citation_ranks JOIN works ON work_id=id ORDER BY pagerank DESC LIMIT 1")["rows"][0]
        self.assertEqual(first, {"title": "Visual Analysis of Topic Competition on Social Media", "local_citations": 21})
        start = "A Classification of User Tasks in Visual Analysis of Volume Data"
        end = "A Design Space of Visualization Tasks"
        def route(a,b,mode):
            sql = f"SELECT title FROM citation_path('{a}','{b}','{mode}') ORDER BY step"
            return [r["title"] for r in data.execute(self.db, sql)["rows"]]
        self.assertEqual(route(start,end,"directed"), [start,end])
        self.assertEqual(route(end,start,"undirected"), [end,start])
        self.assertEqual(route(end,start,"directed"), [])
        self.assertEqual(route(start,start,"directed"), [start])
        with self.assertRaisesRegex(ValueError, "exact matches"):
            route("Unknown title",end,"directed")
