// Render in the same sandboxed browser component as the user-facing workspace.
const { chromium } = require('../web/node_modules/playwright-core');
const fs = require('node:fs');
const {checkInteraction} = require('./interaction-check.cjs');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
async function main() {
  const url = new URL(process.argv[2]);
  const candidates = [process.env.ATLAS_CHROME, chromium.executablePath(),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const executablePath = candidates.find(x => x && fs.existsSync(x));
  if (!executablePath) throw Error('Install Chrome/Chromium or set ATLAS_CHROME.');
  const browser = await chromium.launch({executablePath, headless:true});
  try {
    const context = await browser.newContext({viewport:{width:900,height:540},acceptDownloads:false});
    await context.route('**/*',route => {
      const address = new URL(route.request().url());
      if (address.origin === url.origin && !address.pathname.startsWith('/api/')) return route.continue();
      return route.abort();
    });
    const page = await context.newPage();
    const check = input.interaction_check;
    const network = check && ["node_link", "hierarchical_bundle"].includes(input.layout);
    const component = !["other", "node_link", "hierarchical_bundle"].includes(input.layout) && Boolean(input.layout);
    const widths = network || component ? [900, 390] : [900];
    for (const width of widths) {
      await page.setViewportSize({width, height:720});
      await page.goto(url.href, {waitUntil:'load',timeout:12000});
      // At a 390px viewport the workspace has 12px gutters on each side.
      if ((network || component) && width === 390) await page.locator('#stage').evaluate(stage => { stage.style.marginInline = '12px'; });
      const result = await page.evaluate(data => new Promise((resolve,reject) => {
        const timer = setTimeout(() => reject(Error('Preview timed out waiting for visible output.')),12000);
        window.addEventListener('message', function listener(event) {
          if (event.data?.type !== 'preview-result') return;
          window.removeEventListener('message', listener);
          clearTimeout(timer);
          resolve(event.data);
        });
        window.postMessage(data, '*');
      }), input);
      if (!result.ok) throw Error(result.error || 'No visible output.');
      if (network && (!input.saved || input.layout === 'hierarchical_bundle')) {
        const frame = page.frameLocator('iframe[title="Interactive analysis result"]');
        const bundle = input.layout === 'hierarchical_bundle';
        const group = frame.locator(bundle ? '[data-atlas-layout="bundle"]' : '[data-atlas-layout]');
        const edges = group.locator(':scope > path');
        // An edgeless result can still contain nodes. Confirm a route whenever
        // the chart actually represents relations; empty query results need no routes.
        if (!await edges.count() && !Object.values(input.datasets).some(rows => rows.length === 0)) throw Error('Use networkEdges for the requested network with positioned ' +
          (bundle ? 'hierarchy leaves and layout:"bundle".' : 'source and target nodes.'));
        if (bundle && !await edges.evaluateAll(paths => paths.every(p => {
          const route = (p.dataset.atlasRouteDepths || '').split(',').map(Number);
          return p.getTotalLength() > 0 && (route.length === 1 && route[0] >= 2 ||
            route.length >= 3 && Math.min(...route) < Math.min(route[0], route[route.length-1]));
        }))) throw Error('Bundle each edge along its source-to-target hierarchy path through the common ancestor.');
      }
      if (check?.action === 'metric') {
        const frame = page.frameLocator('iframe[title="Interactive analysis result"]');
        const field = frame.locator('[data-atlas-metric]');
        const value = input.datasets[check.table][0][check.column];
        const expected = value == null ? 'No value' : await page.evaluate(v =>
          new Intl.NumberFormat(undefined, {maximumSignificantDigits:15}).format(v), value);
        if (!await field.isVisible() || await field.getAttribute('data-atlas-metric') !== check.column ||
            await field.innerText() !== expected) throw Error('The displayed value does not match its query result.');
      } else if (check) await checkInteraction(page, check, input.datasets, network || component);
    }
    console.log(check ? 'Rendered in Chromium · selected readouts matched SQL rows at ' + widths.join('/') + ' px' : 'Rendered in Chromium');
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
