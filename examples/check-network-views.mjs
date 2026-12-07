// Replay the four frozen DeepSeek views in the application's real preview iframe.
// With web dependencies installed: node examples/check-network-views.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { checkInteraction } from '../backend/interaction-check.cjs';

const { chromium } = createRequire(new URL('../web/package.json', import.meta.url))('playwright-core');
const here = new URL('./', import.meta.url);
const readRun = async file => JSON.parse(await readFile(new URL(file, here), 'utf8'));
const original = await readRun('deepseek-live/raw/0194cd8361a24379.json');
const {network_nodes: papers, network_edges: citations} = original.datasets;
const byId = new Map(papers.map(paper => [paper.id, paper]));
const edgeKey = (source, target) => JSON.stringify([source, target]);
const expectedEdges = citations.map(e => edgeKey(e.citing_id, e.cited_id)).sort();

async function checkForceReadout(page, frame, run, version) {
  const reference = run.datasets.selected_references.find(r => r.reference_rank === 1);
  const selector = await frame.locator('#view svg g[tabindex]').evaluateAll((marks, id) => {
    const node = marks.find(el => el.__data__.id === id);
    const position = Array.from(node.parentElement.children).indexOf(node) + 1;
    return '#view svg g[tabindex]:nth-child(' + position + ')';
  }, reference.id);
  const check = {target: selector, action: 'enter', readout: '#view ul li',
    table: 'network_edges', where: {cited_id: reference.id}, column: 'citing_title'};
  const result = checkInteraction(page, check, run.datasets);
  if (version === 'raw') {
    await assert.rejects(result, /After enter, the visible readout #view ul li showed \[\]\. SQL gives \["/);
  } else {
    await result;
  }
  // Toggle the marked paper off before the separate all-paper selection sweep.
  await frame.locator(selector).press('Enter');
}

async function openPreview(page, run) {
  const origin = 'http://atlas.test';
  // Fulfill only local preview resources. No running server or provider is needed.
  const assets = new Map(['preview.html', 'src/preview.js', 'src/render.js', 'atlas-runtime.js']
    .map(path => ['/' + path, '../web/' + (path === 'atlas-runtime.js' ? 'public/' : '') + path]));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const file = assets.get(url.pathname);
    if (url.origin !== origin || !file) return route.abort();
    await route.fulfill({body: await readFile(new URL(file, here)),
      contentType: file.endsWith('html') ? 'text/html' : 'application/javascript'});
  });
  await page.goto(origin + '/preview.html');
  await page.evaluate(payload => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Atlas preview timed out')), 12000);
    window.addEventListener('message', function receive(event) {
      if (event.data?.type !== 'preview-result') return;
      window.removeEventListener('message', receive);
      clearTimeout(timer);
      event.data.ok ? resolve() : reject(Error(event.data.error));
    });
    window.postMessage(payload, '*');
  }), {type: 'render-preview', source: run.source, datasets: run.datasets});
  return page.frameLocator('iframe[title="Interactive analysis result"]');
}

async function readEdges(frame) {
  return frame.locator('#view svg line, #view svg path').evaluateAll(marks => marks
    .filter(el => el.__data__?.source && el.__data__?.target)
    .map(el => {
      const {source, target} = el.__data__;
      const style = getComputedStyle(el);
      return {source: source.id ?? source, target: target.id ?? target,
        geometry: el.getAttribute('d'), marker: style.markerEnd,
        style: [style.stroke, style.strokeWidth, style.opacity].join(' ')};
    }));
}

// Recover the input waypoints from the actual SVG path. Both saved radial renderers
// use D3's curveBundle.beta(0.85). For each basis cubic, 2*c2-c1 recovers its
// next blended knot. Undo the blend toward the straight endpoint-to-endpoint line.
function routePoints(d) {
  const commands = [...d.matchAll(/([MLC])([^MLC]+)/g)]
    .map(([,cmd, coords]) => ({cmd, v: coords.trim().split(/[\s,]+/).map(Number)}));
  const start = commands[0].v;
  const end = commands.at(-1).v;
  const curves = commands.filter(c => c.cmd === 'C');
  return curves.slice(0, -1).map(({v}, i) => [0, 1].map(k => {
    const straight = start[k] + (end[k] - start[k]) * (i + 1) / curves.length;
    return (2 * v[k + 2] - v[k] - 0.15 * straight) / 0.85;
  }));
}

function checkRoutes(edges, nodes, center) {
  const handles = new Map();
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.03;
  let valid = 0;
  for (const {source, target, geometry} of edges) {
    const from = byId.get(source).topic, to = byId.get(target).topic;
    const topics = from === to ? [from] : [from, null, to];
    const points = routePoints(geometry);
    if (points.length !== topics.length) continue;
    let correct = true;
    for (const [i, topic] of topics.entries()) {
      const p = points[i];
      if (topic === null) {
        correct &&= near(p, center);
        continue;
      }
      if (!handles.has(topic)) handles.set(topic, p);
      const handle = handles.get(topic);
      // A topic handle is shared across its incident routes, in the angular sector
      // occupied by its papers. A universal center bend cannot satisfy this.
      const members = nodes.filter(n => byId.get(n.id).topic === topic);
      const pointsTowardGroup = members.reduce((dot, n) => {
        const dx = n.x - center[0], dy = n.y - center[1];
        return dot + ((p[0] - center[0]) * dx + (p[1] - center[1]) * dy) / Math.hypot(dx, dy);
      }, 0) > 0;
      correct &&= near(handle, p) && !near(center, p) && pointsTowardGroup;
    }
    if (correct) valid++;
  }
  for (const [key, point] of handles)
    if ([...handles].some(([other, p]) => other !== key && near(p, point))) return 0;
  return valid;
}

async function inspect(frame, kind) {
  const buttons = frame.locator('#view svg g[tabindex]');
  const nodes = await buttons.evaluateAll(marks => marks.map(el => {
    const m = el.transform.baseVal.consolidate()?.matrix;
    return {id: el.__data__.id, x: m?.e, y: m?.f};
  }));
  assert.deepEqual(nodes.map(n => n.id).sort(), papers.map(n => n.id).sort(), 'Rendered paper IDs');
  const edges = await readEdges(frame);
  assert.deepEqual(edges.map(e => edgeKey(e.source, e.target)).sort(), expectedEdges, 'Rendered directed edges');
  assert(edges.every(e => e.marker !== 'none'), 'Directed links must have arrowheads');
  let validRoutes;
  if (kind === 'bundle') {
    const center = await frame.locator('#view svg path').evaluateAll(paths => {
      const arc = paths.find(el => Array.isArray(el.__data__?.nodes));
      const matrix = arc.transform.baseVal.consolidate().matrix;
      return [matrix.e, matrix.f];
    });
    validRoutes = checkRoutes(edges, nodes, center);
  }
  let validSelections = 0;
  let firstMismatch;
  for (const [index, {id}] of nodes.entries()) {
    await buttons.nth(index).press('Enter');
    const incident = citations.filter(e => e.citing_id === id || e.cited_id === id);
    const expected = incident.map(e => {
      const out = e.citing_id === id;
      const name = byId.get(out ? e.cited_id : e.citing_id).title;
      return kind === 'force' ? name : (out ? '→ ' : '← ') + name;
    }).sort();
    const listed = (await frame.locator('#view li:visible').allInnerTexts()).sort();
    const matches = expected.length === listed.length && expected.every((name, i) => name === listed[i]);
    if (matches) validSelections++;
    else firstMismatch ??= {paper: byId.get(id).title, expected: expected.length, listed: listed.length};

    if (kind === 'bundle') {
      // After selection all links in each role share a style; roles present for the
      // selected paper must be visually distinct. Read actual strokes and opacity.
      const styles = new Map();
      for (const edge of await readEdges(frame)) {
        const touches = edge.source === id || edge.target === id;
        const role = !touches ? 'unrelated' :
          byId.get(edge.source).topic === byId.get(edge.target).topic ? 'same topic' : 'cross topic';
        if (!styles.has(role)) styles.set(role, edge.style);
        assert.equal(edge.style, styles.get(role), 'Consistent selected edge style for ' + role);
      }
      assert.equal(new Set(styles.values()).size, styles.size, 'Selected edge roles must be distinguishable');
    }
  }
  return {validSelections, validRoutes, firstMismatch};
}

const executablePath = process.env.ATLAS_CHROME || chromium.executablePath();
const browser = await chromium.launch(existsSync(executablePath) ? {executablePath} : {channel: 'chrome'});
try {
  for (const kind of ['force', 'bundle']) {
    for (const version of ['raw', 'reviewed']) {
      const file = version === 'raw' ? 'deepseek-live/raw/view-only-' + kind : 'runs/ds-reviewed-' + kind;
      const run = await readRun(file + '.json');
      assert.deepEqual(run.datasets, original.datasets, 'The view must use unchanged original rows');
      const page = await browser.newPage({viewport: {width: 1080, height: 850}});
      try {
        const frame = await openPreview(page, run);
        if (kind === 'force') await checkForceReadout(page, frame, run, version);
        const result = await inspect(frame, kind);
        const selections = result.validSelections + '/' + papers.length + ' selection lists match';
        const routes = kind === 'bundle' ? ', ' + result.validRoutes + '/' + citations.length + ' hierarchy routes match' : '';
        const diagnostic = result.firstMismatch ? ' (e.g. ' + result.firstMismatch.paper + ': expected ' +
          result.firstMismatch.expected + ', listed ' + result.firstMismatch.listed + ')' : '';
        console.log(version + ' ' + kind + ': ' + selections + diagnostic + routes);
        // The old defects must reproduce; a failure to paint or missing marks is an error.
        assert.equal(result.validSelections === papers.length, !(kind === 'force' && version === 'raw'));
        if (kind === 'bundle') assert.equal(result.validRoutes === citations.length, version === 'reviewed');
      } finally { await page.close(); }
    }
  }
  const run = await readRun('runs/f124bae9a793485e.json');
  const page = await browser.newPage();
  try {
    const frame = await openPreview(page, run);
    const target = '#view g[role="button"][aria-label^="2 个不同主题"]';
    const countField = '#view [aria-live] span:nth-child(2)';
    const check = {action: 'click', table: 'topic_count_distribution',
      where: {topic_count: 2}, column: 'paper_count'};
    await checkInteraction(page, {
      ...check, target, readout: countField + ' > b',
    }, run.datasets);
    const bar = frame.locator(target);
    for (const field of [countField + ' > b', countField]) {
      await bar.click(); // Deselect so the next check starts before the readout appears.
      // This saved view predates the markers and replaces its inspector on every
      // click. Label the new DOM after its own click handler, leaving the text intact.
      await bar.evaluate((el, selector) => {
        el.setAttribute('data-atlas-probe', '');
        el.addEventListener('click', () => {
          document.querySelector(selector).setAttribute('data-atlas-readout', '');
        }, {once: true});
      }, field);
      const checked = checkInteraction(page, check, run.datasets);
      if (field === countField) {
        await assert.rejects(checked, /showed \["论文数 7"\]\. SQL gives \[7\]/);
      } else {
        await checked;
      }
    }
    console.log('Recorded topic distribution: selected count 7 verified with markers; entire labeled field rejected.');
  } finally { await page.close(); }
} finally { await browser.close(); }
