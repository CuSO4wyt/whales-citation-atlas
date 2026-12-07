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
    const frameErrors = [];
    page.on('pageerror', error => frameErrors.push(error.message));
    const check = input.interaction_check;
    const widths = [900, 390];
    for (const width of widths) {
      await page.setViewportSize({width, height:720});
      await page.goto(url.href, {waitUntil:'load',timeout:12000});
      // At a 390px viewport the workspace has 12px gutters on each side.
      if (width === 390) await page.locator('#stage').evaluate(stage => { stage.style.marginInline = '12px'; });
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
      if (check?.action === 'metric') {
        const frame = page.frameLocator('iframe[title="Interactive analysis result"]');
        const field = frame.locator('[data-atlas-metric]');
        const value = input.datasets[check.table][0][check.column];
        const expected = value == null ? 'No value' : await page.evaluate(v =>
          new Intl.NumberFormat(undefined, {maximumSignificantDigits:15}).format(v), value);
        if (!await field.isVisible() || await field.getAttribute('data-atlas-metric') !== check.column ||
            await field.innerText() !== expected) throw Error('The displayed value does not match its query result.');
      } else if (check) await checkInteraction(page, check, input.datasets, true, input.readout);
      if (frameErrors.length) throw Error('Chart code threw an error: ' + frameErrors[0]);
    }
    console.log(check ? 'Rendered in Chromium · selected readouts matched SQL rows at ' + widths.join('/') + ' px' : 'Rendered in Chromium');
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
