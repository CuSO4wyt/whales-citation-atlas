import {line, pointRadial, curveBundle} from "d3";

// Use the closest visible centreline when transparent hit strokes overlap.
// Sample only the final paths used for drawing, once per layout update.
function edgePicker(group, paths, hits, selections) {
  let segments;
  const invalidate = () => { segments = undefined; };
  function pick(x, y) {
    const matrix = group.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    if (!segments) segments = paths.map((path, i) => {
      const length = path.getTotalLength();
      const n = Math.max(1, Math.ceil(length / 4));
      const points = Array.from({length:n+1}, (_,j) => path.getPointAtLength(length*j/n));
      return {points, box:path.getBBox(), radius: Number(hits[i].getAttribute("stroke-width"))/2 + 0.5};
    });
    let best = Infinity, index = -1;
    for (let i=0; i<segments.length; i++) {
      const {points, box, radius} = segments[i];
      if (point.x < box.x-radius || point.y < box.y-radius ||
          point.x > box.x+box.width+radius || point.y > box.y+box.height+radius) continue;
      for (let j=1; j<points.length; j++) {
        const a = points[j-1], b = points[j];
        const dx = b.x-a.x, dy = b.y-a.y;
        const projection = ((point.x-a.x)*dx + (point.y-a.y)*dy) / (dx*dx + dy*dy || 1);
        const t = Math.max(0, Math.min(1, projection));
        const dist = (point.x-a.x-t*dx)**2 + (point.y-a.y-t*dy)**2;
        if (dist <= radius*radius && dist <= best) {
          best = dist;
          index = i;
        }
      }
    }
    return index < 0 ? null : hits[index];
  }
  group.atlasEdgeAtPoint = pick;
  const activate = event => {
    const hit = pick(event.clientX,event.clientY);
    const selection = selections.get(hit);
    if (selection && (event.type === "click" || selection.action === "hover")) selection.select();
  };
  group.addEventListener("click", activate);
  group.addEventListener("pointermove", activate);
  return invalidate;
}

// The caller draws its nodes from these same layout objects. Both SVG strokes
// get their geometry from a single path, even when a force simulation moves.
export function networkEdges(layer, rows, {source, target, layout = "links", width = 2,
  color = "currentColor", attach, directed = false, bend, strength = 0.80, path, endpointInset = 18}) {
  // Saved sessions can still request the older named route. New views pass their computed path.
  const bundled = layout === "bundle";
  const curve = line().curve(curveBundle.beta(strength));
  const targets = new Map();
  if (bundled) for (const row of rows) {
    const a = source(row);
    if (!targets.has(a)) targets.set(a, new Set());
    targets.get(a).add(target(row));
  }
  const group = layer.append("g").attr("data-atlas-layout", layout);
  const paths = group.selectAll("path").data(rows).join("path")
    .attr("fill", "none").attr("stroke", color).attr("stroke-width", width);
  const arrows = directed ? group.append("g").attr("pointer-events", "none")
    .selectAll("path").data(rows).join("path").attr("d", "M-4,-2.5L1,0L-4,2.5Z").attr("fill", color).nodes() : [];
  // Keep hit targets above the visible strokes, but modest in width on dense graphs.
  const hits = group.append("g").selectAll("path").data(rows).join("path")
    .attr("fill", "none").attr("stroke", "transparent").attr("pointer-events", "stroke")
    .attr("stroke-width", (d, i) => Math.max(7, Number(typeof width === "function" ? width(d, i) : width) || 0));
  const hitNodes = hits.nodes();
  let invalidate;
  if (attach) {
    group.attr("data-atlas-edge-picker", "");
    const selections = new Map();
    hits.each(function(row) { selections.set(this, attach(this, row)); });
    invalidate = edgePicker(group.node(), paths.nodes(), hitNodes, selections);
  } else hits.attr("pointer-events", "none");
  function update() {
    invalidate?.();
    // A shallow arc across eight collinear years leaves adjacent edges less
    // than one pixel apart. Fan them out perpendicular to that node axis.
    let curvature = bend ?? 0.18;
    let maxLift = Infinity;
    if (!path && !bundled && bend == null && rows.length > 1) {
      const first = source(rows[0]);
      const horizontal = rows.every(row => source(row)?.y === first?.y && target(row)?.y === first?.y);
      const vertical = rows.every(row => source(row)?.x === first?.x && target(row)?.x === first?.x);
      if (horizontal || vertical) {
        curvature = 0.75;
        const svg = group.node().ownerSVGElement;
        const box = svg.viewBox.baseVal;
        const extent = horizontal ? box.height || svg.clientHeight : box.width || svg.clientWidth;
        if (extent > 0) maxLift = extent * 0.55;
      }
    }
    function defaultPath(row) {
      const a = source(row), b = target(row);
      if (![a?.x, a?.y, b?.x, b?.y].every(Number.isFinite))
        throw Error("Each edge needs its source and target from the positioned nodes.");
      let d;
      if (bundled) {
        if (!a.parent?.parent || !b.parent?.parent || a.children || b.children || typeof a.path !== "function")
          throw Error("Bundled links need positioned D3 hierarchy leaves below their actual groups.");
        const route = a.path(b);
        if (route.some(n => !n)) throw Error("Both leaves must belong to the same hierarchy.");
        const pts = route.map(n => pointRadial(n.x, n.y));
        if (a === b) {
          d = `M${pts[0]}c-24,-28 24,-28 0,0`;
        } else {
          // Opposite directions share their ancestors. Offset only interior
          // control points onto opposite sides; keep both leaf endpoints fixed.
          if (targets.get(b)?.has(a)) {
            const end = pts[pts.length-1], dx = end[0]-pts[0][0], dy = end[1]-pts[0][1];
            const distance = Math.hypot(dx,dy) || 1;
            for (let j=1; j<pts.length-1; j++) {
              pts[j][0] -= 10*dy/distance;
              pts[j][1] += 10*dx/distance;
            }
          }
          d = curve(pts);
        }
        // Preview checks the ancestor depths used to construct the curve.
        this.dataset.atlasRouteDepths = route.map(node => node.depth).join(",");
      } else if (a.x === b.x && a.y === b.y) {
        d = `M${a.x},${a.y}c-30,-35 30,-35 0,0`;
      } else {
        const dx = b.x-a.x, dy = b.y-a.y;
        const turn = Math.min(curvature, maxLift/Math.hypot(dx,dy));
        const cx = (a.x+b.x)/2 - dy*turn, cy = (a.y+b.y)/2 + dx*turn;
        d = `M${a.x},${a.y}Q${cx},${cy} ${b.x},${b.y}`;
      }
      return d;
    }
    paths.each(function(row, i) {
      const d = path ? path(row, i) : defaultPath.call(this, row);
      if (typeof d !== "string" || !d.trim() || /NaN|Infinity/.test(d))
        throw Error("Supply a finite SVG path for each visible connection.");
      this.setAttribute("d", d);
      if (path) {
        const checkEndpoint = (node, distance, name) => {
          if (!Number.isFinite(node?.x) || !Number.isFinite(node?.y)) return;
          const p = this.getPointAtLength(distance);
          if (Math.hypot(p.x - node.x, p.y - node.y) > endpointInset + 1)
            throw Error("The generated connection misses its " + name + " node. Start and end the path at the positioned nodes; intermediate points control its shape.");
        };
        checkEndpoint(source ? source(row) : row.source, 0, "source");
        checkEndpoint(target ? target(row) : row.target, this.getTotalLength(), "target");
      }
      hitNodes[i].setAttribute("d", d);
      if (directed) {
        const at = this.getTotalLength() * 0.78;
        const p = this.getPointAtLength(at), q = this.getPointAtLength(Math.max(0, at - 1));
        const angle = Math.atan2(p.y - q.y, p.x - q.x) * 180 / Math.PI;
        arrows[i].setAttribute("transform", `translate(${p.x},${p.y}) rotate(${angle})`);
      }
    });
  }
  update();
  return {paths, hits, update};
}
