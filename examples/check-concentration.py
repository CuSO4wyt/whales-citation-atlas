"""Check the saved Lorenz curve independently against the frozen works CSV."""
import csv
import json
from math import isclose
from pathlib import Path

root = Path(__file__).resolve().parents[1]
with (root / "data/works.csv").open(encoding="utf-8", newline="") as stream:
    seeds = [row for row in csv.DictReader(stream) if row["is_seed"] == "1"]
papers = sorted((int(row["cited_by_count"]), row["id"]) for row in seeds)
n = len(papers)
total = sum(count for count, _ in papers)
uncited = sum(count == 0 for count, _ in papers)
run = json.loads((root / "examples/runs/3cdb1cec347a40e4.json").read_text())
tables = run["datasets"]
summary, = tables["citation_count_summary"]
assert (n, total, uncited) == (58, 1655, 3)
assert (summary["seed_paper_count"], summary["total_seed_citations"],
        summary["uncited_paper_count"], summary["missing_citation_count_papers"]) == (n, total, uncited, 0)
points = tables["lorenz_curve_points"]
assert len(points) == n + 1
origin = points[0]
assert (origin["paper_rank"], origin["cumulative_paper_share"], origin["cumulative_citation_share"]) == (0, 0, 0)
cumulative = 0
for rank, ((count, paper_id), point) in enumerate(zip(papers, points[1:]), 1):
    cumulative += count
    assert (point["paper_rank"], point["paper_id"], point["openalex_citation_count"]) == (rank, paper_id, count)
    assert isclose(point["cumulative_paper_share"], rank / n)
    assert isclose(point["cumulative_citation_share"], cumulative / total)
equality = [(point["cumulative_paper_share"], point["cumulative_citation_share"]) for point in tables["equality_line"]]
assert equality == [(0, 0), (1, 1)]
print(f"Matched {len(points)} curve points and both equality endpoints; {n} papers, {uncited} uncited, {total:,} citations.")
