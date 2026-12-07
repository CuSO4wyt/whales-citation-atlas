"""Bind standard displays to query columns. The agents choose the display and encodings."""
import json
import math
from datetime import date

CHANNELS = {
    "metric": ("value",),
    "ranking": ("category", "value"),
    "histogram": ("lower", "upper", "value"),
    "heatmap": ("x", "y", "value"),
    "trend": ("x", "value"),
    "grouped_bar": ("category", "series", "value"),
    "scatter": ("x", "y"),
    "composition": ("part", "value"),
    "records": (),
}

OPTIONAL_CHANNELS = {"trend": {"series"}, "scatter": {"series", "id"}, "composition": {"group"}, "records": {"id"}}
ROW_KEYS = {"trend": ("x", "series"), "grouped_bar": ("category", "series"),
            "scatter": ("id",), "composition": ("group", "part"), "records": ("id",)}


GUIDE = """For a standard information graphic return a compact binding, not drawing code:
{"component":"metric|ranking|histogram|heatmap|trend|grouped_bar|scatter|composition|records","title":"short scoped title","table":"actual result name","channels":{"value":"actual_measure_column"},"labels":{"actual_measure_column":"Meaning and units"}}
metric shows one number (zero and SQL NULL are distinct). ranking requires category,value with one row per category in desired display order. For histogram include axis_label naming the measured quantity (e.g. Authors per paper). histogram requires lower,upper,value: inclusive lower and exclusive upper numeric bounds for equal-width, nonoverlapping bins and nonnegative frequencies (preserve requested bins, including empty bins when requested). heatmap requires x,y,value with one row per cell. Bind every channel to a separate SQL column. labels is keyed by SQL column, including any extra columns requested in click details. Give category and axis labels human-readable names. Do not embed data values in place of field names. trend uses x (numeric time or ISO YYYY-MM-DD), value, and optionally series, one row per time and series. Leave unknown values NULL. grouped_bar uses category,series,value for absolute side-by-side comparisons. scatter uses id,x,y (two numeric measures) and optionally series. records uses channels {} or {"id":"unique_column"}; labels lists the requested visible columns in reading order. For scatter and records use a unique identifier for each result row, and include requested human-readable fields in labels. An id used only for identification can be omitted from labels. composition uses part,value and optionally group; provide nonnegative additive amounts for the COMPLETE denominator of each requested group. The renderer normalizes within groups. For a top-N slice of a whole, include an explicit remainder or choose another display. For special interactions outside these encodings use custom rendering."""


def bind_view(spec, datasets, columns, expected=None):
    kind = spec.get("component")
    if not isinstance(kind, str) or kind not in CHANNELS or expected and expected != kind:
        raise ValueError("Choose the requested information graphic component.")
    table, channels, labels = (spec.get(k) for k in ("table", "channels", "labels"))
    if kind == "records" and channels is None:
        channels = {}
    title = spec.get("title")
    if not isinstance(title, str) or not title.strip():
        raise ValueError("Give the display a descriptive title.")
    required = set(CHANNELS[kind])
    allowed = required | OPTIONAL_CHANNELS.get(kind, set())
    if not isinstance(table, str) or table not in datasets or not isinstance(channels, dict) or not required <= set(channels) <= allowed:
        raise ValueError(f"Bind a returned table and the {', '.join(CHANNELS[kind])} channels for {kind}.")
    if not all(isinstance(c, str) and c in columns[table] for c in channels.values()):
        raise ValueError("Each display channel must name a returned column.")
    data_fields = [f for channel, f in channels.items() if channel != "id"]
    if len(set(data_fields)) != len(data_fields):
        raise ValueError("Use distinct columns for the visual encodings.")
    visible = {field for channel, field in channels.items() if channel != "id"}
    if not isinstance(labels, dict) or not labels or not visible <= labels.keys() or not all(
        key in columns[table] and isinstance(label, str) and label.strip() for key, label in labels.items()
    ):
        raise ValueError("Label the bound SQL columns and any requested detail fields.")
    rows = datasets[table]
    if kind == "metric" and len(rows) > 1:
        raise ValueError("A single-number answer requires at most one result row.")
    key_channels = ROW_KEYS.get(kind, tuple(c for c in CHANNELS[kind] if c != "value"))
    keys = [channels[c] for c in key_channels if c in channels]
    if kind in ("records", "scatter") and not keys:
        # A table has no visual axes. Its existing result columns can identify a
        # row even when the model only specified which columns readers should see.
        candidates = list(dict.fromkeys([*labels, *columns[table]]))
        keys = next(([f] for f in candidates if len({r[f] for r in rows}) == len(rows)), candidates)
    if len({tuple(r[k] for k in keys) for r in rows}) != len(rows):
        raise ValueError("The display needs one result row per mark.")
    measures = ("x", "y") if kind == "scatter" else (() if kind == "records" else ("value",))
    for r in rows:
        for channel in measures:
            value = r[channels[channel]]
            if value is None and kind in ("metric", "heatmap", "trend"):
                continue
            if not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ValueError(f"The {channel} channel must contain finite numbers.")
            if kind == "composition" and value < 0:
                raise ValueError("Part-to-whole charts need nonnegative amounts.")
    if kind == "trend" and rows:
        times = [r[channels["x"]] for r in rows]
        if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in times):
            try:
                for v in times:
                    if not isinstance(v, str) or date.fromisoformat(v).isoformat() != v:
                        raise ValueError
            except ValueError:
                raise ValueError("Use numeric time or consistently formatted YYYY-MM-DD dates for a trend.") from None
    if kind == "histogram" and rows:
        bounds = [(r[channels["lower"]], r[channels["upper"]]) for r in rows]
        if not all(isinstance(n, (int, float)) and math.isfinite(n) for pair in bounds for n in pair):
            raise ValueError("Histogram bounds must be finite numbers.")
        bounds.sort()
        width = bounds[0][1] - bounds[0][0]
        if width <= 0 or any(r[channels["value"]] < 0 for r in rows):
            raise ValueError("Use positive bin widths and nonnegative frequencies.")
        for i, (low, high) in enumerate(bounds):
            if not math.isclose(high - low, width):
                raise ValueError("Use equal-width bins for a frequency histogram.")
            if i and low < bounds[i-1][1] and not math.isclose(low, bounds[i-1][1]):
                raise ValueError("Histogram bins must not overlap.")
    result = {"component": kind, "table": table, "channels": channels, "labels": labels, "title": title.strip()}
    if kind in ROW_KEYS:
        result["key"] = keys
    if kind == "histogram" and isinstance(spec.get("axis_label"), str):
        result["axis_label"] = spec["axis_label"]
    return result


def check_bins(spec, datasets, requested):
    channels = spec["channels"]
    bounds = sorted((r[channels["lower"]], r[channels["upper"]]) for r in datasets[spec["table"]])
    if not bounds:
        return
    requested = requested if isinstance(requested, dict) else {}
    for key, observed in (("start", bounds[0][0]), ("width", bounds[0][1]-bounds[0][0])):
        value = requested.get(key)
        if isinstance(value, (int, float)) and not math.isclose(observed, value):
            raise ValueError(f"The histogram SQL must honor the requested {key} of {value}; include empty bins.")
    if any(not math.isclose(end, following) for (_, end), (following, _) in zip(bounds, bounds[1:])):
        raise ValueError("Return a row with zero frequency for each empty interval between bins.")


def render_source(spec):
    encoded = json.dumps(spec, ensure_ascii=True, separators=(",", ":"))
    return "function render(root, datasets, {infoGraphic}) { infoGraphic(root, " + encoded + "); }"
