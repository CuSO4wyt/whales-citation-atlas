"""NetworkX operations over every work and internal citation in the selected collection."""
import networkx as nx


def load_graph(conn):
    graph = nx.DiGraph()
    graph.add_nodes_from(row[0] for row in conn.execute("SELECT id FROM works ORDER BY id"))
    graph.add_edges_from(conn.execute("SELECT citing_id, cited_id FROM citations ORDER BY citing_id, cited_id"))
    return graph


def build_ranks(conn):
    graph = load_graph(conn)
    scores = nx.pagerank(graph, alpha=.85, tol=1e-12, max_iter=500)
    conn.execute("DROP TABLE IF EXISTS citation_ranks")
    conn.execute("CREATE TABLE citation_ranks(work_id TEXT PRIMARY KEY, pagerank REAL, local_citations INTEGER)")
    conn.executemany("INSERT INTO citation_ranks VALUES (?,?,?)",
                     ((work, score, graph.in_degree(work)) for work, score in scores.items()))


def prepare_paths(conn, sql):
    """Expose a parameterized path as a SQL table only when the analyst requests one."""
    from sqlglot import exp, parse_one
    from sqlglot.errors import SqlglotError

    try:
        query = parse_one(sql, read="sqlite")
    except SqlglotError as exc:
        raise ValueError(str(exc)) from exc
    tables = {}
    for table in query.find_all(exp.Table):
        func = table.this
        if not isinstance(func, exp.Anonymous) or func.name.lower() != "citation_path":
            continue
        values = func.expressions
        if len(values) != 3 or not all(isinstance(v, exp.Literal) and v.is_string for v in values):
            raise ValueError("Use citation_path('paper ID or title','paper ID or title','directed' or 'undirected').")
        args = tuple(v.this for v in values)
        if args not in tables:
            name = f"atlas_path_{len(tables)}"
            build_path(conn, name, *args)
            tables[args] = name
        table.set("this", exp.to_identifier(tables[args]))
    return (query.sql(dialect="sqlite") if tables else sql), set(tables.values())


def resolve_work(conn, key):
    exact = conn.execute("SELECT id FROM works WHERE id=? COLLATE NOCASE OR title=? COLLATE NOCASE",
                         (key, key)).fetchall()
    if len(exact) == 1:
        return exact[0][0]
    raise ValueError(f"Paper {key!r} has {len(exact)} exact matches. Use a unique work ID or full title.")


def build_path(conn, name, source, target, direction):
    if direction not in ("directed", "undirected"):
        raise ValueError("Path direction must be directed or undirected.")
    a, b = (resolve_work(conn, key) for key in (source, target))
    graph = load_graph(conn)
    if direction == "undirected":
        graph = graph.to_undirected(as_view=True)
    try:
        path = nx.shortest_path(graph, a, b)
    except nx.NetworkXNoPath:
        path = []
    conn.execute(f"CREATE TEMP TABLE {name}(step INTEGER PRIMARY KEY, work_id TEXT, title TEXT)")
    conn.executemany(f"INSERT INTO {name} SELECT ?, id, title FROM works WHERE id=?",
                     enumerate(path))
