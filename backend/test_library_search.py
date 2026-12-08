import unittest

from . import agents, data


@unittest.skipUnless((data.ROOT / "web/node_modules/d3-hierarchy").is_dir(), "requires the installed web libraries")
class LibrarySearchTests(unittest.TestCase):
    def test_hierarchy_method_comes_from_the_installed_implementation(self):
        hits = agents.library_search("d3.hierarchy(...).path curveBundle lineRadial")
        by_api = {hit["API"]: hit["excerpt"] for hit in hits}
        path = by_api["d3.hierarchy(...).path"]
        self.assertIn("leastCommonAncestor(start, end)", path)
        self.assertIn("return nodes", path)
        self.assertIn("d3.curveBundle", by_api)
        self.assertIn("d3.lineRadial", by_api)

    def test_algorithm_terms_expose_methods_without_naming_a_function(self):
        hits = agents.library_search("hierarchical edge bundling")
        by_api = {hit["API"]: hit["excerpt"] for hit in hits}
        self.assertIn("path", by_api["d3.hierarchy"])
        self.assertIn("d3.curveBundle", by_api)

    def test_layout_api_search_uses_the_names_requested_by_the_agent(self):
        for terms, expected in [
            ("directed flows d3.chordDirected d3.ribbonArrow", {"d3.chordDirected", "d3.ribbonArrow"}),
            ("area enclosures d3.pack d3.hierarchy", {"d3.pack", "d3.hierarchy"}),
        ]:
            hits = agents.library_search(terms)
            self.assertLessEqual(expected, {hit["API"] for hit in hits[:2]})
            self.assertEqual(hits[0]["API"], next(t for t in terms.split() if t.startswith("d3.")))

    def test_factory_methods_resolve_to_their_actual_overloads(self):
        for query, expected in [("d3.forceLink(links).id", "d3.forceLink(...).id"),
                                ("d3.forceSimulation().force", "d3.forceSimulation(...).force"),
                                ("d3.scaleLinear(...).domain", "d3.scaleLinear(...).domain")]:
            with self.subTest(query=query):
                hit = agents.library_search(query)[0]
                self.assertEqual(hit["API"], expected)
                self.assertIn(expected.split(".")[-1] + "(", hit["excerpt"])

    def test_plot_returns_a_usage_example_and_drops_unrelated_results(self):
        hits = agents.library_search("Plot.barY vertical bar chart")
        self.assertEqual(hits[0]["API"], "Plot.barY")
        self.assertIn('Plot.barY(alphabet, {y: "frequency", x: "letter"})', hits[0]["excerpt"])
        self.assertEqual({hit["library"] for hit in hits}, {"Observable Plot"})
        self.assertLessEqual(len(hits), 5)
        self.assertTrue(all(len(hit["excerpt"]) <= 360 for hit in hits))
        self.assertEqual(agents.library_search("xyzzzz"), [])
