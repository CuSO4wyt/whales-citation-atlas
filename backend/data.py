"""Load the selected bibliographic collection. Only a short-lived worker executes model SQL."""

import csv
import json
import os
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
NJU_SCHEMAS = {
    "works": "id TEXT PRIMARY KEY, title TEXT, year INTEGER, field TEXT, subfield TEXT, topic TEXT, is_seed INTEGER, cited_by_count INTEGER",
    "citations": "citing_id TEXT, cited_id TEXT, PRIMARY KEY(citing_id,cited_id)",
}


VIS_SCHEMAS = {
    "works": "id TEXT PRIMARY KEY, title TEXT, year INTEGER, track TEXT, paper_type TEXT, keywords TEXT, award TEXT, openalex_id TEXT, cited_by_count INTEGER, field TEXT, subfield TEXT, topic TEXT, is_seed INTEGER",
    "citations": "citing_id TEXT, cited_id TEXT, source TEXT, PRIMARY KEY(citing_id,cited_id)",
    "authorships": "work_id TEXT, position INTEGER, author TEXT, PRIMARY KEY(work_id,position)",
}
COLLECTIONS = {"vis": (DATA / "ieee-vis", VIS_SCHEMAS), "nju": (DATA, NJU_SCHEMAS)}


def collection_for(record):
    if record.get("collection"):
        return record["collection"]
    return "nju" if record.get("dataset_version", "").startswith("Nanjing University") else "vis"


def prepare(state, collection="vis"):
    directory, schemas = COLLECTIONS[collection]
    state.mkdir(parents=True, exist_ok=True)
    db = state / f"{collection}.sqlite"
    temp = state / f"{collection}-building.sqlite"
    with closing(sqlite3.connect(temp)) as conn, conn:
        for table, schema in schemas.items():
            conn.execute(f"DROP TABLE IF EXISTS {table}")
            conn.execute(f"CREATE TABLE {table} ({schema})")
            cols = [row[1] for row in conn.execute(f"PRAGMA table_info({table})")]
            with (directory / f"{table}.csv").open(newline="", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                conn.executemany(
                    f"INSERT INTO {table} VALUES ({','.join('?' for _ in cols)})",
                    ([r[c] if r[c] != "" else None for c in cols] for r in reader),
                )
        from .citation_graph import build_ranks
        build_ranks(conn)
    os.replace(temp, db)
    return db


def catalog(collection="vis"):
    directory, schemas = COLLECTIONS[collection]
    manifest = json.loads((directory / "manifest.json").read_text())
    return {
        "tables": {**schemas, "citation_ranks": "work_id TEXT PRIMARY KEY, pagerank REAL, local_citations INTEGER"},
        "graph_tools": ("citation_ranks stores NetworkX PageRank (damping 0.85) and in-degree on the entire "
                        "directed collection, including isolated works. Join works ON works.id=citation_ranks.work_id. "
                        "SELECT step,work_id,title FROM citation_path('id or exact title','id or exact title','directed') "
                        "ORDER BY step returns a shortest citation path, including endpoints, starting at step 0. "
                        "Use 'undirected' only when either direction is requested. An empty result means no path."),
        "version": manifest["dataset"] + " / " + manifest["date_retrieved_utc"],
        "dataset": manifest["dataset"],
        "seed_count": manifest["seed_count"],
        "context_count": manifest["context_count"],
        "edges": manifest["edge_count"],
        "meaning": ("All works are IEEE VIS research papers, conference years 2013–2020. id is a lowercase DOI. track is InfoVis, SciVis or VAST. topic is an OpenAlex subject. citations point from citing_id to cited_id within these eight years. source identifies VisPubData, OpenAlex or Both. Count citations rows for local network measures. cited_by_count is the worldwide OpenAlex count. authorships has one row per author per paper and 1-based byline position." if collection == "vis" else "is_seed=1 marks study papers. The other works are shared reference context. Count seeds for publication trends. Edges point from citing_id to cited_id. cited_by_count is an OpenAlex snapshot count."),
    }


def execute(db, sql):
    if not isinstance(sql, str) or len(sql) > 16000:
        raise ValueError("Supply a single bounded SQL query.")
    result = subprocess.run(
        [sys.executable, str(Path(__file__).resolve()), str(db)],
        input=sql,
        text=True,
        capture_output=True,
        timeout=8,
    )
    if result.returncode:
        raise ValueError(
            result.stderr.strip()[:600] or "SQL worker exceeded its limits."
        )
    return json.loads(result.stdout)


def worker():
    import resource

    resource.setrlimit(resource.RLIMIT_CPU, (3, 4))
    limit = 1500
    db = Path(sys.argv[1]).resolve().as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(db, uri=True)) as conn:
        conn.execute("PRAGMA hard_heap_limit=67108864")
        conn.execute("PRAGMA temp_store=MEMORY")
        sql = sys.stdin.read()
        paths = set()
        if "citation_path" in sql.lower():
            from citation_graph import prepare_paths
            sql, paths = prepare_paths(conn, sql)
        conn.execute("PRAGMA query_only=ON")
        conn.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 256_000)
        conn.setlimit(sqlite3.SQLITE_LIMIT_COLUMN, 80)

        physical_names = {
            name.casefold()
            for (name,) in conn.execute("SELECT name FROM main.sqlite_schema")
        }

        def authorize(action, first, second, database, context):
            ok = action in (sqlite3.SQLITE_SELECT, sqlite3.SQLITE_RECURSIVE)
            # For COUNT(*) on a materialized CTE, SQLite reports a columnless
            # read on the temporary relation with no backing database name.
            # Its underlying base-table reads are authorized independently.
            cte_count = (
                action == sqlite3.SQLITE_READ
                and database is None
                and second == ""
                and first.casefold() not in physical_names
                and not first.casefold().startswith(("sqlite_", "pragma_"))
            )
            ok |= action == sqlite3.SQLITE_READ and (first in VIS_SCHEMAS or first == "citation_ranks" or first in paths or cte_count)
            ok |= action == sqlite3.SQLITE_FUNCTION and second not in (
                "load_extension",
                "readfile",
                "writefile",
            )
            return sqlite3.SQLITE_OK if ok else sqlite3.SQLITE_DENY

        conn.set_authorizer(authorize)
        cur = conn.execute(sql)
        columns = [d[0] for d in cur.description]
        if len(columns) != len(set(columns)):
            raise ValueError("Give each result column a unique alias.")
        rows = cur.fetchmany(limit + 1)
        if len(rows) > limit:
            raise ValueError(
                f"Result exceeds {limit} rows. Aggregate or explicitly select a meaningful subset."
            )
        result = json.dumps(
            {"columns": columns, "rows": [dict(zip(columns, row)) for row in rows]},
            allow_nan=False,
        )
        if len(result) > 1_000_000:
            raise ValueError("Result exceeds 1 MB. Select fewer fields or rows.")
        print(result)


if __name__ == "__main__":
    try:
        worker()
    except Exception as exc:
        sys.exit(str(exc))
