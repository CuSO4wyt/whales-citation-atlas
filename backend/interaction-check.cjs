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

async function checkInteraction(page, check, datasets) {
  const expected = expectedReadout(check, datasets);
  const frame = page.frameLocator('iframe[title="Interactive analysis result"]');
  const readout = check.readout || "[data-atlas-readout]";
  const target = frame.locator(check.target || "[data-atlas-probe]");
  const read = () => frame.locator(readout).evaluateAll(elements => elements
    .filter(el => el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) && el.getClientRects().length)
    .map(el => (typeof el.innerText === "string" ? el.innerText : el.textContent).trim()));
  if (await target.count() !== 1) throw Error("Mark exactly one initially unselected control with data-atlas-probe.");
  if (matches(await read(), expected)) {
    throw Error("The readout already matched before interaction. Choose a different mark or an initially hidden readout.");
  }
  if (check.action === "click") await target.click({timeout:3000});
  else if (check.action === "hover") await target.hover({timeout:3000});
  else if (check.action === "enter") await target.press("Enter", {timeout:3000});
  else throw Error("interaction_check.action must be click, hover or enter.");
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
