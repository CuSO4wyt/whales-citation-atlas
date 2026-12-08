"""Check requested entity counts against distinct identifiers at the aggregation that produced them."""
from collections import Counter

from sqlglot import exp, parse_one
from sqlglot.errors import SqlglotError
from sqlglot.optimizer.scope import Scope, build_scope

# Each tuple names the columns that identify one observed entity. Citation endpoints
# are alternative paper identities; a count using that relation must specify which.
KEYS = {
    "papers": {"works": [("id",)], "authorships": [("work_id",)], "citation_ranks": [("work_id",)],
               "citations": [("citing_id",), ("cited_id",)]},
    "authors": {"authorships": [("author",)]},
    "authorships": {"authorships": [("work_id", "position")]},
    "citations": {"citations": [("citing_id", "cited_id")]},
}
ROW_UNIT = {"works": "papers", "citation_ranks": "papers", "authorships": "authorships", "citations": "citations"}


def counter_plan(value):
    if not isinstance(value, dict):
        raise ValueError("Provide counts as a mapping from result table to count columns and units, or {}.")
    for table, fields in value.items():
        if not isinstance(table, str) or not table or not isinstance(fields, dict) or not fields:
            raise ValueError("Each counted table needs named columns.")
        if any(not isinstance(name, str) or not name or not isinstance(unit, str) or unit not in KEYS for name, unit in fields.items()):
            raise ValueError("Count units are papers, authors, authorships and citations.")
    return value


def projection(scope, name):
    if isinstance(scope.expression, exp.Select):
        for item in scope.expression.selects:
            if item.alias_or_name.lower() == name.lower():
                return item.unalias()
    return None


def keys_in(scope, unit):
    """Follow direct identifier projections through subqueries and CTEs, including renamed keys."""
    found = []
    for alias, (_, src) in scope.selected_sources.items():
        if isinstance(src, exp.Table):
            identifiers = KEYS[unit].get(src.name.lower(), [])
        elif isinstance(src, Scope) and isinstance(src.expression, exp.Select):
            identifiers = []
            for parent_alias, key in keys_in(src, unit):
                if any(item.is_star and (not isinstance(item, exp.Column) or item.table == parent_alias)
                       for item in src.expression.selects):
                    identifiers.append(key)
                    continue
                aliases = {item.unalias().name.lower(): item.alias_or_name for item in src.expression.selects
                           if isinstance(item.unalias(), exp.Column)
                           and (not item.unalias().table or item.unalias().table.lower() == parent_alias.lower())}
                if all(col.lower() in aliases for col in key):
                    identifiers.append(tuple(aliases[col.lower()] for col in key))
        else:
            identifiers = []
        found.extend((alias, key) for key in identifiers)
    return found


def scope_for_count(scope, field, unit, value=None):
    if value is None:
        value = projection(scope, field)
    while isinstance(value, (exp.Paren, exp.Coalesce, exp.Filter)):
        value = value.this
    if isinstance(value, exp.Subquery):
        for sub in scope.subquery_scopes:
            if sub.expression is value.this and len(sub.expression.selects) == 1:
                return scope_for_count(sub, field, unit, sub.expression.selects[0].unalias())
    if isinstance(value, exp.Count):
        return scope, value
    if isinstance(value, exp.Column):
        for alias, (_, src) in scope.selected_sources.items():
            if value.table and value.table.lower() != alias.lower():
                continue
            if isinstance(src, Scope) and projection(src, value.name) is not None:
                return scope_for_count(src, value.name, unit)
            if isinstance(src, exp.Table) and src.name.lower() == "citation_ranks" and value.name.lower() == "local_citations" and unit == "citations":
                return scope, None
    raise ValueError(f"Expose {field} as COUNT of {unit} with the relevant identifier, or project that count from a CTE.")


def distinct_check(sql, fields):
    """Build a second query only when a raw row count may differ from the requested unit."""
    try:
        tree = parse_one(sql, read="sqlite")
        root = build_scope(tree)
        changed = False
        for field, unit in fields.items():
            if root is None:
                raise ValueError("Expected a SELECT returning the count.")
            scope, count = scope_for_count(root, field, unit)
            if count is None:
                continue
            argument = count.this
            candidates = keys_in(scope, unit)
            is_distinct = isinstance(argument, exp.Distinct)
            arg = argument.expressions[0] if is_distinct else argument
            if isinstance(arg, exp.Column):
                candidates = [(a, k) for a, k in candidates if (not arg.table or arg.table.lower() == a.lower())
                              and arg.name.lower() in [c.lower() for c in k]]
            elif is_distinct or not (isinstance(arg, exp.Star) or (isinstance(arg, exp.Literal) and arg.is_number)):
                raise ValueError(f"Use a {unit} identifier for {field}. Apply conditions with WHERE or FILTER.")
            if not candidates:
                raise ValueError(f"{field} must count {unit}. Include their identifier in the query or CTE.")
            alias, key = candidates[0]
            if not isinstance(arg, exp.Column) and len(candidates) > 1:
                # A works row is the natural paper anchor when joined to bylines or citations.
                works = [(a,k) for a,k in candidates if isinstance(scope.sources[a], exp.Table)
                         and scope.sources[a].name.lower() == "works"]
                if len(works) != 1:
                    raise ValueError(f"Specify the identifier to count for {field}; several could represent {unit}.")
                alias, key = works[0]
            if is_distinct:
                if len(key) != 1:
                    raise ValueError(f"{field} counts {unit}, identified by {', '.join(key)} together.")
                continue
            src = scope.sources[alias]
            if len(scope.selected_sources) == 1 and isinstance(src, exp.Table) and ROW_UNIT.get(src.name.lower()) == unit:
                continue
            cols = [exp.column(col, table=alias, quoted=True) for col in key]
            identity = cols[0]
            if len(cols) > 1:
                # An unmatched row of an outer join has no edge/byline identity.
                identity = exp.case().when(cols[0].copy().is_(exp.Null()), exp.Null()).else_(exp.func("JSON_ARRAY", *cols))
            count.set("this", exp.Distinct(expressions=[identity]))
            changed = True
        return tree.sql(dialect="sqlite") if changed else None
    except SqlglotError as exc:
        raise ValueError(f"Cannot interpret the count query: {exc}") from exc


def verify(db, sql, fields, result, execute):
    if not fields:
        return
    alternate = distinct_check(sql, fields)
    if alternate:
        checked = execute(db, alternate)
        def values(table):
            return Counter(tuple(row[c] for c in table["columns"]) for row in table["rows"])
        if values(result) != values(checked):
            units = ", ".join(f"{field} counts {unit}" for field, unit in fields.items())
            raise ValueError(f"Counting joined rows changes the answer ({units}). Count distinct entity IDs before grouping.")
