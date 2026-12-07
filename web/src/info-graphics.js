import * as d3 from "d3";
import {composition, groupedBars, pointChart, recordTable} from "./comparison-views.js";

const ink = "#293e4c";
const blue = "#356987";
const number = new Intl.NumberFormat(undefined, {maximumSignificantDigits: 15});
const label = value => value == null ? "Unknown" : String(value);
const formatted = value => value == null ? "No value" : number.format(value);

function ranking(stage, rows, {category, value}, attach) {
  const lo = Math.min(0, d3.min(rows, r => r[value]));
  const hi = Math.max(0, d3.max(rows, r => r[value]));
  const scale = d3.scaleLinear([lo, lo === hi ? lo + 1 : hi], [0, 100]);
  const list = stage.append("div").attr("class", "info-ranking");
  for (const row of rows) {
    const button = list.append("button").attr("type", "button");
    button.append("span").text(label(row[category]));
    const track = button.append("span").attr("aria-hidden", "true").attr("class", "track");
    track.append("i").style("left", Math.min(scale(0), scale(row[value])) + "%")
      .style("width", Math.abs(scale(row[value]) - scale(0)) + "%");
    button.append("strong").text(formatted(row[value]));
    attach(button.node(), row);
  }
}

function histogram(stage, rows, {lower, upper, value}, labels, attach, axisLabel) {
  const width = Math.max(230, stage.node().clientWidth);
  const height = 244, left = 55, right = width - 22, bottom = height - 40;
  const x = d3.scaleLinear([d3.min(rows, r => r[lower]), d3.max(rows, r => r[upper])], [left, right]);
  const y = d3.scaleLinear([0, d3.max(rows, r => r[value]) || 1], [bottom, 32]).nice();
  const svg = stage.append("svg").attr("viewBox", [0, 0, width, height]).attr("width", "100%");
  svg.append("text").attr("x", left).attr("y", 16).text(labels[value]);
  const frequencies = rows.every(r => Number.isInteger(r[value]));
  const ticks = y.ticks(5).filter(t => !frequencies || Number.isInteger(t));
  svg.append("g").attr("transform", 'translate(' + left + ',0)').call(d3.axisLeft(y).tickValues(ticks));
  svg.append("g").attr("transform", 'translate(0,' + bottom + ')').call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(width / 85))));
  svg.append("text").attr("x", (left+right)/2).attr("y", height-4).attr("text-anchor", "middle")
    .text(axisLabel || "Bin interval");
  for (const row of rows) {
    const start = x(row[lower]), end = x(row[upper]), top = y(row[value]);
    const mark = svg.append("g").attr("aria-label", [row[lower],row[upper],row[value]].join(", "));
    mark.append("rect").attr("x", start).attr("width", end-start).attr("y", 32)
      .attr("height", bottom-32).attr("fill", "transparent");
    mark.append("rect").attr("x", start).attr("width", Math.max(.1, end-start-.8))
      .attr("y", top).attr("height", bottom-top).attr("fill", blue);
    mark.append("line").attr("class", "bin-line").attr("x1", start).attr("x2", end)
      .attr("y1", top).attr("y2", top).attr("pointer-events", "none");
    attach(mark.node(), row);
  }
}

function heatmap(stage, rows, {x, y, value}, labels, attach) {
  const xs = [...new Set(rows.map(r => r[x]))], ys = d3.group(rows, r => r[y]);
  const [min, max] = d3.extent(rows, r => r[value]);
  const limit = Math.max(Math.abs(min || 0), Math.abs(max || 0)) || 1;
  const color = min < 0 ? d3.scaleLinear([-limit, 0, limit], ["#a55738","#f3f2ee",blue])
                        : d3.scaleLinear([0, max || 1], ["#eef3f5",blue]);
  const wrap = stage.append("div").attr("class", "info-matrix");
  const table = wrap.append("table");
  const header = table.append("thead").append("tr");
  header.append("th").attr("scope", "col").text(labels[y] + " / " + labels[x]);
  for (const col of xs) header.append("th").attr("scope", "col").text(label(col));
  const body = table.append("tbody");
  let missing = false;
  for (const [group, entries] of ys) {
    const byX = new Map(entries.map(row => [row[x], row]));
    const tr = body.append("tr");
    tr.append("th").attr("scope", "row").text(label(group));
    for (const col of xs) {
      const row = byX.get(col), cell = tr.append("td");
      if (!row) { cell.text("—"); missing = true; continue; }
      const v = row[value];
      const button = cell.append("button").attr("type", "button")
        .attr("aria-label", label(group) + ", " + label(col) + ", " + formatted(v))
        .text(v == null ? "—" : formatted(v));
      if (v != null) {
        const bg = color(v);
        button.style("background", bg).style("color", d3.lab(bg).l < 53 ? "white" : "#172a35");
      } else missing = true;
      attach(button.node(), row);
    }
  }
  stage.append("small").text(labels[value] + (missing ? " · — No data" : ""));
}

export function infoGraphic(root, datasets, selectRows, spec) {
  const {component, channels, labels, table} = spec;
  const rows = datasets[table];
  root.dataset.infoGraphic = component;
  root.style.minHeight = "0";
  const stage = d3.select(root).append("section").attr("class", "info-view").attr("aria-label", spec.title);
  stage.append("style").text(`
    .info-view{color:${ink};font:14px/1.45 system-ui,sans-serif;padding:8px 6px 12px}
    .info-view small{display:block;color:#506674;margin:6px 0}
    .info-view button{border:0;color:inherit;font:inherit;cursor:pointer;background:transparent}
    .info-view button:focus-visible,.info-view [role=button]:focus-visible{outline:2px solid #235e82;outline-offset:-2px}
    .info-view [aria-pressed=true]{outline:2px solid #275677;outline-offset:-2px}
    .info-ranking button{display:grid;grid-template-columns:minmax(7em,1fr) minmax(3em,1.35fr) auto;
      align-items:center;text-align:left;gap:12px;width:100%;padding:6px 5px}
    .info-ranking button span:first-child{overflow-wrap:anywhere}
    .info-ranking button:hover,.info-ranking button[aria-pressed=true]{background:#f0f4f6}
    .info-ranking .track{position:relative;height:10px;background:#f0f3f5}
    .info-ranking i{position:absolute;height:100%;background:${blue}}
    .info-ranking strong,.info-matrix button{font-variant-numeric:tabular-nums}
    .info-group{margin:0 0 14px}.info-group>strong{font-weight:600}
    .info-legend{display:flex;align-items:center;gap:5px 13px;flex-wrap:wrap;margin:5px 0}
    .info-legend>span,.info-legend>button{display:inline-flex;align-items:center;gap:5px}
    .info-legend>button{padding:4px}.info-swatch{width:9px;height:9px;display:inline-block;flex:none}
    .info-stack{display:flex;height:20px;margin:6px 0;background:#f0f2f2}.info-stack>span{cursor:pointer}
    .info-point-picker{max-width:100%;width:auto;padding:4px 5px;margin:4px 0;border:1px solid #aab7c0;color:inherit;background:white}
    .info-records{max-height:380px;overflow:auto}.info-records table{border-collapse:separate;border-spacing:0;width:100%}
    .info-records th,.info-records td{min-width:6em;text-align:left;padding:6px;border-bottom:1px solid #dce1e5;vertical-align:top}
    .info-records:has(col[style]) table{width:max-content;min-width:100%}.info-records td{max-width:19rem;overflow-wrap:anywhere}
    .info-records th{position:sticky;top:0;background:white;z-index:1}.info-records th button{font-weight:600}
    .info-records button{padding:2px 0;text-align:left}.info-records td button{text-decoration:underline;text-decoration-color:#bdcbd3}
    .info-records th[aria-sort=ascending] button::after{content:" ↑"}.info-records th[aria-sort=descending] button::after{content:" ↓"}
    .info-matrix{overflow:auto}.info-matrix table{border-collapse:separate;border-spacing:2px}
    .info-matrix th{text-align:left;font-weight:500;padding:4px 6px}
    .info-matrix td{text-align:center;background:#f0f1f2}
    .info-matrix button{width:100%;min-width:3em;padding:6px 8px}
    .info-view svg g[aria-pressed=true],.info-view svg g[role=button]:focus-visible{outline:none}
    .info-view svg g[aria-pressed=true] rect:nth-child(2){fill:#21475e}
    .info-view svg g[aria-pressed=true] .bin-line,.info-view svg g[role=button]:focus-visible .bin-line{stroke:#172e3e;stroke-width:3}
    .info-view svg{font:12px system-ui;fill:currentColor}.info-view svg [role=button]{cursor:pointer}
  `);
  if (!rows.length) {stage.append("p").text("No matching records."); return;}
  if (component === "metric") {
    const metric = stage.append("div");
    metric.append("strong").style("font", "600 42px/1.15 system-ui")
      .attr("data-atlas-metric", channels.value).text(formatted(rows[0][channels.value]));
    metric.append("small").text(labels[channels.value]);
    return;
  }
  const detail = stage.append("div");
  const plot = stage.insert("div", () => detail.node());
  const key = spec.key ?? Object.entries(channels).filter(([k]) => k !== "value").map(([,field]) => field);
  const attach = selectRows(detail, {table, key, fields:labels});
  if (component === "trend" || component === "scatter") pointChart(plot, rows, spec, attach);
  if (component === "composition") composition(plot, rows, spec, attach);
  if (component === "grouped_bar") groupedBars(plot, rows, spec, attach);
  if (component === "records") recordTable(plot, rows, spec, attach);
  if (component === "ranking") {
    plot.append("small").text(labels[channels.value]);
    ranking(plot, rows, channels, attach);
  }
  if (component === "histogram") histogram(plot, rows, channels, labels, attach, spec.axis_label);
  if (component === "heatmap") heatmap(plot, rows, channels, labels, attach);
}
