import * as d3 from "d3";
import * as Plot from "@observablehq/plot";

import {infoGraphic} from "./info-graphics.js";
import {networkEdges} from "./network-edges.js";

const root = document.getElementById("view");
let painted = false;
let dispose;
let timer;
const send = (ok, error) =>
  parent.postMessage(
    {
      type: "atlas-paint",
      ok,
      error,
      height: Math.ceil(root.getBoundingClientRect().height),
      compact: Boolean(root.dataset.infoGraphic),
    },
    "*",
  );
let renderLines = [];
const fail = (reason) => {
  clearInterval(timer);
  const message = String(reason?.message || reason || "Rendering failed").slice(0, 350);
  const line = reason?.stack?.match(/atlas-generated-view\.js:(\d+):\d+/)?.[1];
  const at = line && renderLines[Number(line) - 1];
  send(false, at ? message + "\nGenerated line " + line + ": " + at.trim().slice(0, 200) : message);
};

// The same small DOM helpers are available in preview and in the published view.
function bindRow(control, key) {
  const element = control.node?.() ?? control;
  element.setAttribute("data-atlas-key", JSON.stringify(key));
}
function showRow(panel, row, labels) {
  const details = document.createElement("dl");
  details.style.cssText = "display:flex;flex-wrap:wrap;gap:6px 18px;margin:6px 0";
  for (const [field, label] of Object.entries(labels)) {
    const pair = document.createElement("div");
    const term = document.createElement("dt");
    const value = document.createElement("dd");
    term.style.cssText = "font-size:.82em;color:#526170";
    value.style.cssText = "margin:0;font-variant-numeric:tabular-nums";
    term.textContent = label;
    value.dataset.atlasReadout = field;
    value.textContent = row[field] ?? "";
    pair.append(term, value);
    details.append(pair);
  }
  const container = panel.node?.() ?? panel;
  container.replaceChildren(details);
}

// The agent draws the marks. The runtime owns hit-to-row lookup, input
// events and the visible detail panel for a selection of one SQL row.
function makeRowSelection(datasets, panel, {table, key, fields, action = "click"}, onSelect) {
  const container = panel.node?.() ?? panel;
  const rows = datasets[table];
  if (!rows?.length || !Array.isArray(key) || !key.length || !fields || !Object.keys(fields).length ||
      ![...key, ...Object.keys(fields)].every(field => Object.hasOwn(rows[0], field)) ||
      !["click", "hover"].includes(action)) {
    throw Error("selectRows requires a SQL table, key columns, displayed fields, and click or hover.");
  }
  const rowKey = row => JSON.stringify(Object.fromEntries(key.map(f => [f, row[f]])));
  const index = new Map(rows.map(row => [rowKey(row), row]));
  const originals = new Set(rows);
  if (index.size !== rows.length) throw Error("selectRows needs a unique key per SQL row.");
  // A layout may supply the whole chart wrapper. Replace only our own readout.
  const detail = document.createElement("div");
  detail.dataset.atlasSelection = JSON.stringify({table, key, columns: Object.keys(fields), action});
  detail.setAttribute("aria-live", "polite");
  (container instanceof SVGElement ? root : container).append(detail);
  let current;
  return (control, datum) => {
    const el = control.node?.() ?? control;
    // Layouts often wrap the underlying SQL record while computing positions.
    // Match only an actual record from this table when its key is absent on the wrapper.
    let record = datum;
    if (datum && !key.every(f => Object.hasOwn(datum, f))) {
      const embedded = [datum.row, datum.data].filter(value => originals.has(value));
      if (new Set(embedded).size === 1) record = embedded[0];
    }
    const id = rowKey(record);
    const row = index.get(id);
    if (!row) throw Error("No SQL row matches this mark: " + id);
    el.dataset.atlasKey = id;
    if (el instanceof HTMLOptionElement) {
      // A native point picker also reaches coincident points and missing observations.
      return {action, select() { el.selected = true; showRow(detail, row, fields); onSelect?.(row, el); }};
    }
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "button");
    el.setAttribute("aria-pressed", "false");
    if (!el.hasAttribute("aria-label")) el.setAttribute("aria-label", key.map(f => row[f]).join(", "));
    function select() {
      current?.setAttribute("aria-pressed", "false");
      current = el;
      el.setAttribute("aria-pressed", "true");
      showRow(detail, row, fields);
      onSelect?.(row, el);
    }
    if (!el.closest("[data-atlas-edge-picker]")) {
      el.addEventListener("click", select);
      if (action === "hover") el.addEventListener("pointerenter", select);
    }
    el.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      select();
    });
    return {select, action};
  };
}

// Generated render functions can use these frame-local helpers directly too.
Object.assign(window, {bindRow, showRow});

window.addEventListener("error", (event) => fail(event.error || event.message));
window.addEventListener("unhandledrejection", (event) => fail(event.reason));
window.addEventListener("pagehide", () => {
  if (typeof dispose === "function") dispose();
});
// Fit a computed point layout as a group so distinct positions stay distinct.
function fitPoints(points, {width, height, padding = 24}) {
  if (!points.length) return points;
  const [left, right] = d3.extent(points, p => p.x);
  const [top, bottom] = d3.extent(points, p => p.y);
  const sx = right > left ? Math.max(1, width - 2 * padding) / (right - left) : Infinity;
  const sy = bottom > top ? Math.max(1, height - 2 * padding) / (bottom - top) : Infinity;
  const scale = Math.min(sx, sy);
  for (const point of points) {
    point.x = width / 2 + (point.x - (left + right) / 2) * (Number.isFinite(scale) ? scale : 1);
    point.y = height / 2 + (point.y - (top + bottom) / 2) * (Number.isFinite(scale) ? scale : 1);
  }
  return points;
}

window.addEventListener("message", async (event) => {
  if (event.source !== parent || event.data?.type !== "atlas-draw") return;
  const { source, datasets } = event.data;
  const selectRows = (panel, spec, onSelect) => makeRowSelection(datasets, panel, spec, onSelect);
  Object.assign(window, {selectRows, networkEdges});
  // The source executes in this opaque-origin, network-restricted frame only.
  renderLines = source.split("\n");
  const script = document.createElement("script");
  script.textContent =
    source +
    '\n;window.__atlasRender = typeof render === "function" ? render : undefined;\n//# sourceURL=atlas-generated-view.js';
  try {
    document.body.appendChild(script);
    if (typeof window.__atlasRender !== "function")
      throw new Error(
        "The view must define render(root, datasets, {d3, Plot}).",
      );
    dispose = await window.__atlasRender(root, datasets, { d3, Plot, bindRow, showRow, selectRows, networkEdges, fitPoints,
      infoGraphic: (container, spec) => infoGraphic(container, datasets, selectRows, spec) });
    if (dispose instanceof Node && !root.contains(dispose))
      root.append(dispose);
    const start = performance.now();
    timer = setInterval(() => {
      const marks = root.querySelectorAll(
        "path,rect,circle,line,ellipse,polygon,polyline,use,image,text,canvas,table,button,div,p,h1,h2,h3,span,section,figure,details",
      );
      for (const mark of marks) {
        const b = mark.getBoundingClientRect();
        if (
          (b.width > 0 || b.height > 0) &&
          (mark instanceof SVGElement ||
            mark.tagName === "CANVAS" ||
            mark.textContent.trim())
        ) {
          clearInterval(timer);
          painted = true;
          send(true);
          return;
        }
      }
      if (performance.now() - start > 4000)
        fail("The view ran but produced no visible content.");
    }, 75);
  } catch (error) {
    fail(error);
  }
});
new ResizeObserver(() => {
  if (painted) send(true);
}).observe(root);
parent.postMessage({ type: "atlas-frame-ready" }, "*");
