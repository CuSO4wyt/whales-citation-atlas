// Compare what a reader sees after interacting with the actual chart to its SQL rows.
const normalize = value => String(value).normalize("NFC").replace(/\s+/g, " ").trim();

function expectedReadout(check, datasets) {
  const {table, column} = check;
  let where = check.where ?? {};
  if (!Object.hasOwn(datasets, table) || !Array.isArray(datasets[table])) {
    throw Error("interaction_check.table must name a returned SQL table.");
  }
  if (!where || typeof where !== "object" || Array.isArray(where)) {
    throw Error("interaction_check.where must contain equality filters keyed by result columns.");
  }
  const rows = datasets[table];
  // Models also express a single equality as {column: "author", value: "..." }.
  if (rows.length && Object.keys(where).length === 2 && Object.hasOwn(where, "value") &&
      typeof where.column === "string" && Object.hasOwn(rows[0], where.column) &&
      !(Object.hasOwn(rows[0], "column") && Object.hasOwn(rows[0], "value"))) {
    where = {[where.column]: where.value};
  }
  const fields = Object.keys(where);
  if (column !== undefined) fields.push(column);
  for (const field of fields) {
    if (typeof field !== "string" || !rows.length || !Object.hasOwn(rows[0], field)) {
      throw Error("Unknown interaction_check column: " + field);
    }
  }
  const selected = rows.filter(row =>
    Object.entries(where).every(([field, value]) => row[field] === value)
  );
  if (column === undefined) return [selected.length];
  if (!selected.length || selected.some(row => row[column] == null)) {
    throw Error("Pick a readout backed by at least one non-null SQL value.");
  }
  return selected.map(row => row[column]);
}

function matches(actual, expected) {
  if (actual.length !== expected.length) return false;
  // A chart can sort a list differently from SQL, or format a numeric label with commas.
  const asNumbers = expected.every(value => typeof value === "number");
  const canonical = value => {
    const text = normalize(value);
    if (asNumbers && /^(?:[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)$/.test(text)) {
      return String(Number(text.replace(/,/g, "")));
    }
    return text;
  };
  const left = actual.map(canonical).sort();
  const right = expected.map(canonical).sort();
  return right.every((value, index) => left[index] === value);
}

async function operate(frame, target, action) {
  const optionValue = await target.evaluate(el => el instanceof HTMLOptionElement ? el.value : null);
  if (optionValue !== null) return target.locator("..").selectOption(optionValue);
  if (action === "enter") return target.press("Enter", {timeout: 3000});
  if (action !== "click" && action !== "hover") throw Error("Use click, hover or enter.");
  await target.scrollIntoViewIfNeeded({timeout: 3000});
  const box = await frame.owner().boundingBox();
  const hit = await target.evaluate((el, origin) => {
    if (!origin || !(el instanceof SVGPathElement || el instanceof SVGLineElement || el instanceof SVGPolylineElement))
      return null;
    const matrix = el.getScreenCTM();
    const length = el.getTotalLength();
    if (!matrix) return null;
    if (!length) return {collapsed: true, geometry: el.getAttribute("d")};
    const scale = Math.max(Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d));
    const steps = Math.max(8, Math.min(240, Math.ceil(length * scale / 2)));
    // Find the middle of a reachable stretch. Use actual screen pixels because
    // iframe origins can be fractional, and a thin neighbouring edge may win a rounded click.
    const picker = el.closest("[data-atlas-edge-picker]");
    let best = [];
    const offsets = [[0, 0], ...[2, 4, 6].flatMap(r => [[r, 0], [-r, 0], [0, r], [0, -r]])];
    for (const [dx, dy] of offsets) {
      let run = [];
      for (let i = 1; i < steps; i++) {
        const p = el.getPointAtLength(length * i / steps).matrixTransform(matrix);
        const x = Math.round(origin.x + p.x + dx), y = Math.round(origin.y + p.y + dy);
        const cx=x-origin.x, cy=y-origin.y, top=document.elementFromPoint(cx,cy);
        const reaches = picker?.atlasEdgeAtPoint
          ? picker.contains(top) && [Math.floor(cx), Math.ceil(cx)].every(px =>
              [Math.floor(cy), Math.ceil(cy)].every(py => picker.atlasEdgeAtPoint(px,py) === el))
          : el.contains(top);
        if (reaches) {
          run.push({x,y});
          if (run.length > best.length) best = run;
        } else run = [];
      }
      if (best.length >= 5) break;
    }
    if (best.length >= 2) return best[Math.floor(best.length/2)];
    return getComputedStyle(el).fill === "none" || el instanceof SVGLineElement ? {blocked:true} : null;
  }, box);
  try {
    if (hit?.collapsed) throw Error("The selectable path has zero length: " + hit.geometry +
      ". Fit the computed layout into the viewport as a group (fitPoints); clipping individual positions can collapse multiple marks onto one point.");
    if (hit?.blocked) throw Error("No reachable stretch for a real pointer " + action + " on " +
      await target.getAttribute("data-atlas-key") + ". Use the shared networkEdges picker for thin strokes. Check for moving marks, clipped coordinates and overlays above the hit target.");
    if (hit) {
      const mouse = frame.owner().page().mouse;
      if (action === "hover") await mouse.move(hit.x, hit.y);
      else await mouse.click(hit.x, hit.y);
    } else await target[action]({timeout: 3000});
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    throw Error("The selected mark could not receive a real pointer " + action +
      ". Check for overlays, disabled pointer events, or a link with no clickable stroke.");
  }
}

async function checkRowSelection(frame, check, datasets, sweep, allRows = false) {
  const {table, columns, where} = check;
  const rows = datasets[table];
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(columns) || !columns.length ||
      columns.some(field => typeof field !== "string" || !Object.hasOwn(rows[0], field))) {
    throw Error("interaction_check.columns must name displayed SQL fields from a nonempty result table.");
  }
  if (!where || Array.isArray(where) || typeof where !== "object" || !Object.keys(where).length) {
    throw Error("Supply a unique SQL row key in interaction_check.where and bindRow.");
  }
  const fields = Object.keys(where);
  const sameKey = (row, key) => fields.every(f => Object.hasOwn(row, f) && row[f] === key[f]);
  const keys = await frame.locator("[data-atlas-key]").evaluateAll(els =>
    els.map(el => el.getAttribute("data-atlas-key")));
  const bindings = keys.map(raw => ({raw, key: JSON.parse(raw)}));
  if (allRows) {
    const keyOf = row => JSON.stringify(fields.map(field => row[field]));
    const bound = new Set(bindings.map(({key}) => keyOf(key)));
    if (bindings.length !== rows.length || bound.size !== rows.length || rows.some(row => !bound.has(keyOf(row))))
      throw Error("Bind one selectable mark per SQL record in " + table + ", using its unique key.");
  }
  const initial = bindings.filter(b => sameKey(b.key, where));
  if (initial.length !== 1) throw Error("Expected one selectable mark bound to " + JSON.stringify(where) +
    "; found " + initial.length + ". Call bindRow on each selectable mark with its actual key.");
  function rowFor(key) {
    const found = rows.filter(row => sameKey(row, key));
    if (found.length !== 1) throw Error("Use a unique SQL key for this selection: " + JSON.stringify(key));
    return found[0];
  }
  const read = () => frame.locator("[data-atlas-readout]").evaluateAll(els =>
    els.filter(el => el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) && el.getClientRects().length)
      .map(el => [el.getAttribute("data-atlas-readout"), (el.innerText ?? el.textContent).trim()]));
  function correct(values, row) {
    return columns.every(field => matches(values.filter(pair => pair[0] === field).map(pair => pair[1]), [row[field] ?? ""]));
  }
  const firstRow = rowFor(where);
  const other = bindings.find(b => fields.every(f => Object.hasOwn(b.key, f)) &&
    !sameKey(b.key, where) && columns.some(f => rowFor(b.key)[f] !== firstRow[f]));
  let sequence = [initial[0], ...(other ? [other] : [])];
  if (correct(await read(), firstRow)) {
    if (!other) throw Error("The only selected value is already visible. Pick an initially unselected mark.");
    sequence.reverse();
  }
  if (sweep && bindings.length > 1) {
    // Exercise every binding on small networks; distribute samples on larger ones.
    const count = Math.min(48, bindings.length);
    sequence = Array.from({length:count}, (_,i) => bindings[Math.round(i*(bindings.length-1)/(count-1))]);
    if (correct(await read(), rowFor(sequence[0].key))) sequence.reverse();
  }
  for (const {raw, key} of sequence) {
    const row = rowFor(key);
    const control = frame.locator("[data-atlas-key=" + JSON.stringify(raw) + "]");
    await operate(frame, control, check.action);
    const until = Date.now() + 1700;
    let values;
    do {
      values = await read();
      if (correct(values, row)) break;
      await new Promise(resolve => setTimeout(resolve, 70));
    } while (Date.now() < until);
    if (!correct(values, row)) {
      const expected = Object.fromEntries(columns.map(f => [f, row[f]]));
      throw Error("Selected " + raw + ". Expected SQL fields " + JSON.stringify(expected).slice(0,240) +
        ", displayed " + JSON.stringify(values).slice(0,240) + ". Pass the clicked row to showRow.");
    }
  }
}

async function checkInteraction(page, check, datasets, sweep = false, required = null) {
  const frame = page.frameLocator('iframe[title="Interactive analysis result"]');
  const panel = frame.locator("[data-atlas-selection]");
  // The mounted row picker already declares its SQL table, keys and readouts.
  // A model may describe its physical action ("click" or "hover") in the draft.
  const mountedRowPicker = !check.column && !check.columns && !check.where &&
    ["click", "hover", "enter"].includes(check.action) && await panel.count() === 1 &&
    JSON.parse(await panel.getAttribute("data-atlas-selection")).table === check.table &&
    await frame.locator("[data-atlas-probe]").count() === 0;
  const planned = required && datasets[required.table]?.length ? required : null;
  if (planned || check.action === "select_rows" || mountedRowPicker) {
    if (await panel.count() !== 1) throw Error("Call selectRows once for the main selection and attach its marks.");
    const spec = JSON.parse(await panel.getAttribute("data-atlas-selection"));
    if (planned && (spec.table !== planned.table || !planned.columns.every(f => spec.columns.includes(f))))
      throw Error("Selecting a record must show " + planned.table + " fields: " + planned.columns.join(", ") + ".");
    const control = frame.locator("[data-atlas-key]").first();
    if (!await control.count()) throw Error("Attach selectable marks to their actual data rows.");
    const where = JSON.parse(await control.getAttribute("data-atlas-key"));
    return checkRowSelection(frame, {...spec, where}, datasets, sweep, Boolean(planned));
  }
  if ("columns" in check) return checkRowSelection(frame, check, datasets, sweep);
  const expected = expectedReadout(check, datasets);
  const readout = check.readout || "[data-atlas-readout]";
  const target = frame.locator(check.target || "[data-atlas-probe]");
  const read = () => frame.locator(readout).evaluateAll(elements => elements
    .filter(el => el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) && el.getClientRects().length)
    .map(el => (typeof el.innerText === "string" ? el.innerText : el.textContent).trim()));
  if (await target.count() !== 1) throw Error("Mark exactly one initially unselected control with data-atlas-probe.");
  if (matches(await read(), expected)) {
    throw Error("The readout already matched before interaction. Choose a different mark or an initially hidden readout.");
  }
  await operate(frame, target, check.action);
  const deadline = Date.now() + 1700;
  let actual;
  do {
    actual = await read();
    if (matches(actual, expected)) return;
    await new Promise(resolve => setTimeout(resolve, 70));
  } while (Date.now() < deadline);
  const sample = values => JSON.stringify(values.slice(0, 5)).slice(0, 170);
  throw Error("After " + check.action + ", the visible readout " + readout +
    " showed " + sample(actual) + ". SQL gives " + sample(expected) + ". Check the interaction, its bindings and displayed values.");
}

module.exports = {checkInteraction};
