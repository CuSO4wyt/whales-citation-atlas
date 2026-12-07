"""Build the 2013–2020 IEEE VIS research corpus from VisPubData and OpenAlex."""
import argparse
import csv
import json
import subprocess
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

TRACKS = {"InfoVis", "SciVis", "VAST"}
SOURCE = ("https://api.github.com/repos/pisenberg/vispubdata/git/blobs/"
          "6ae91daee5aa998c8a44afdd064b7ba27b47e648")
WORK_FIELDS = "id,doi,primary_topic,cited_by_count,referenced_works"


def download(url):
    return subprocess.check_output([
        "curl", "-fsSL", "--retry", "2", "--connect-timeout", "10", "--max-time", "45",
        "-H", "Accept: application/vnd.github.raw+json", url,
    ])


def doi(value):
    return value.strip().lower().removeprefix("https://doi.org/")


def write_csv(folder, name, columns, rows):
    with (folder / (name + ".csv")).open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns.split(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vis-csv", type=Path)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    source = args.vis_csv or args.cache / "vispubdata.csv"
    if not source.exists():
        source.write_bytes(download(SOURCE))
    with source.open(encoding="utf-8-sig", newline="") as f:
        papers = {doi(r["DOI"]): r for r in csv.DictReader(f)
                  if r["Conference"] in TRACKS and r["Year"] in map(str, range(2013, 2021))
                  and r["PaperType"] in ("J", "C")}
    if not papers:
        raise ValueError("No matching VisPubData records")
    cache = args.cache / "openalex.json"
    records = json.loads(cache.read_text()) if cache.exists() else {}
    pending = sorted(papers.keys() - records.keys())
    for offset in range(0, len(pending), 40):
        batch = pending[offset:offset + 40]
        url = "https://api.openalex.org/works?" + urlencode({
            "filter": "doi:" + "|".join(batch), "select": WORK_FIELDS, "per_page": 100,
        })
        page = json.loads(download(url))
        if page["meta"]["count"] != len(page["results"]):
            raise ValueError("Incomplete OpenAlex page")
        found = {doi(w["doi"]): w for w in page["results"] if w.get("doi")}
        if len(found) != len(page["results"]):
            raise ValueError("Non-unique or missing OpenAlex DOI")
        records.update({d: found.get(d) for d in batch})
        cache.write_text(json.dumps(records))
        print(f"Fetched {min(offset+40, len(pending))}/{len(pending)} requested DOIs", flush=True)
    ids = {w["id"]: d for d, w in records.items() if w and d in papers}
    edges = {}
    authors, works = [], []
    for d, r in sorted(papers.items()):
        w = records[d] or {}
        topic = w.get("primary_topic") or {}
        works.append(dict(id=d, title=r["Title"], year=r["Year"], track=r["Conference"],
                          paper_type=r["PaperType"], keywords=r["AuthorKeywords"], award=r["Award"],
                          openalex_id=w.get("id"), cited_by_count=w.get("cited_by_count"),
                          field=(topic.get("field") or {}).get("display_name"),
                          subfield=(topic.get("subfield") or {}).get("display_name"),
                          topic=topic.get("display_name"), is_seed=1))
        for pos, author in enumerate(r["AuthorNames-Deduped"].split(";"), 1):
            if author.strip():
                authors.append(dict(work_id=d, position=pos, author=author.strip()))
        vis_refs = {doi(x) for x in r["InternalReferences"].split(";")}
        oa_refs = {ids[x] for x in w.get("referenced_works", []) if x in ids}
        for target in sorted(((vis_refs | oa_refs) & papers.keys()) - {d}):
            edges[d, target] = ("Both" if target in vis_refs and target in oa_refs else
                                "VisPubData" if target in vis_refs else "OpenAlex")
    folder = args.output
    folder.mkdir(exist_ok=True, parents=True)
    write_csv(folder, "works", "id title year track paper_type keywords award openalex_id cited_by_count field subfield topic is_seed", works)
    write_csv(folder, "citations", "citing_id cited_id source",
              (dict(citing_id=s, cited_id=t, source=v) for (s,t), v in edges.items()))
    write_csv(folder, "authorships", "work_id position author", authors)
    manifest = dict(dataset="IEEE VIS research papers", date_retrieved_utc=datetime.now(timezone.utc).date().isoformat(),
                    years=[2013,2020], tracks=sorted(TRACKS), seed_count=len(works), context_count=0,
                    edge_count=len(edges), openalex_matches=len(ids), by_track=dict(sorted(Counter(r["track"] for r in works).items())),
                    by_edge_source=dict(sorted(Counter(edges.values()).items())), vispubdata_blob=SOURCE)
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest))


if __name__ == "__main__":
    main()
