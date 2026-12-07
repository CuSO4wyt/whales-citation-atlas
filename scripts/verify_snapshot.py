"""Cross-check the graph endpoints, selection boundary and annual counts."""
import csv
import json
from collections import Counter
from pathlib import Path

data = Path(__file__).resolve().parents[1] / "data"
works = list(csv.DictReader((data / "works.csv").open()))
edges = list(csv.DictReader((data / "citations.csv").open()))
refs = json.loads((data / "seed_references.json").read_text())
manifest = json.loads((data / "manifest.json").read_text())
ids = {r['id'] for r in works}
seed = {r['id'] for r in works if r['is_seed'] == '1'}
assert len(ids) == len(works)
assert set(refs) == seed
assert len(seed) == manifest['seed_count'] == manifest['matched_count']
assert len(ids-seed) == manifest['context_count']
expected = {(s,t) for s,v in refs.items() for t in v if t in ids and s != t}
pairs = {(r['citing_id'], r['cited_id']) for r in edges}
assert pairs == expected and len(edges) == len(pairs) == manifest['edge_count']
counts = Counter(r['year'] for r in works if r['id'] in seed)
assert sum(counts.values()) == manifest['seed_count']
assert set(counts) <= {str(y) for y in range(2018,2024)}
print("Verified directed edges and seed counts.", dict(sorted(counts.items())))

vis = data / "ieee-vis"
manifest = json.loads((vis / "manifest.json").read_text())
def csv_rows(name):
    with (vis / (name + ".csv")).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))

papers = csv_rows("works")
by_doi = {paper["id"]: paper for paper in papers}
assert len(by_doi) == len(papers) == manifest["seed_count"]
assert {int(p["year"]) for p in papers} == set(range(2013, 2021))
assert Counter(p["track"] for p in papers) == manifest["by_track"]
assert sum(bool(p["openalex_id"]) for p in papers) == manifest["openalex_matches"]
edges = csv_rows("citations")
pairs = {(e["citing_id"], e["cited_id"]) for e in edges}
assert len(pairs) == len(edges) == manifest["edge_count"]
assert all(s in by_doi and t in by_doi and s != t for s, t in pairs)
assert Counter(e["source"] for e in edges) == manifest["by_edge_source"]
authors = csv_rows("authorships")
assert {a["work_id"] for a in authors} == by_doi.keys()
assert len({(a["work_id"], a["position"]) for a in authors}) == len(authors)
print("Verified IEEE VIS papers, authors and citation links.", manifest["by_track"], len(edges))
