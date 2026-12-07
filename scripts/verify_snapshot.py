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
