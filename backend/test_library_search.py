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

    def test_radial_terms_keep_the_hierarchical_route_available(self):
        hits = agents.library_search("radial layered edge bundling hierarchical edge bundling citation network layout directed edges year layers")
        self.assertEqual({x["API"] for x in hits}, {
            "d3.hierarchy", "d3.hierarchy(...).path", "d3.cluster", "d3.lineRadial", "d3.curveBundle"
        })
        self.assertEqual(agents.network_layout({"view_layout":"other", "view_task":"Heatmap of the previous network"}), "other")

    def test_plot_returns_a_usage_example_and_drops_unrelated_results(self):
        hits = agents.library_search("Plot.barY vertical bar chart")
        self.assertEqual(hits[0]["API"], "Plot.barY")
        self.assertIn('Plot.barY(alphabet, {y: "frequency", x: "letter"})', hits[0]["excerpt"])
        self.assertEqual({hit["library"] for hit in hits}, {"Observable Plot"})
        self.assertLessEqual(len(hits), 5)
        self.assertTrue(all(len(hit["excerpt"]) <= 360 for hit in hits))
        self.assertEqual(agents.library_search("xyzzzz"), [])
