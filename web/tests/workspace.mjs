import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

// UI regression fixture only. Actual scientific evidence comes from the live runs.
const question = "Inspect the test rows";
const fixture = {
  thread_id: "ui-test",
  run_id: "view1",
  question,
  title: "Two rows",
  status: "succeeded",
  events: [{ actor: "Analyst", tool: "query", outcome: "2 rows" }],
  datasets: {
    result: [
      { label: "A", n: 2 },
      { label: "B", n: 3 },
    ],
  },
  queries: { result: "SELECT label, n FROM fixture" },
  source: `function render(root,{result},{Plot}) {
  const chart=Plot.plot({width:450,height:210,marks:[Plot.barY(result,{x:'label',y:'n'})]});
  const button=document.createElement('button');button.textContent='Show sum';button.onclick=()=>{button.textContent='Sum: '+result.reduce((a,r)=>a+r.n,0)};
  root.append(chart,button);
}`,
};
const json = (res, obj) => {
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(obj));
};
const docs = resolve("dist");
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
};
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/examples/index.json") return json(res, []);
  if (path === "/api/threads/ui-test/runs")
    return json(res, { runs: [fixture] });
  if (path === "/api/runs/view1") return json(res, fixture);
  const name = path === "/" ? "index.html" : path;
  try {
    const data = await readFile(join(docs, name));
    res.setHeader("Content-Type", mime[extname(name)] || "text/plain");
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN || undefined,
  });
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 810 } });
    // The renderer reports its measured height after generating the controls.
    // Wait for that layout change before clicking, especially on mobile.
    await page.addInitScript(() => {
      window.addEventListener("message", ({ data }) => {
        if (data?.type === "atlas-paint" && data.ok) window.testChartReady = true;
      });
    });
    await page.goto(base + "/?thread=ui-test&run=view1");
    await page.waitForFunction(() => window.testChartReady);
    const frame = page.frameLocator(
      'iframe[title="Interactive analysis result"]',
    );
    await frame.getByRole("button", { name: "Show sum" }).click();
    await frame.getByRole("button", { name: "Sum: 5" }).waitFor();
    assert.equal(await frame.locator("svg").count(), 1);
    await page.getByRole("tab", { name: "Data" }).click();
    await page.getByRole("cell", { name: "B", exact: true }).waitFor();
    await page.getByRole("tab", { name: "Query" }).click();
    assert.match(await page.locator("pre").innerText(), /SELECT label, n/);
    await page.getByRole("tab", { name: "Source" }).click();
    assert.match(await page.locator("pre").innerText(), /Plot.barY/);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.close();
  }
  const p = await browser.newPage();
  await p.goto(base + "/preview.html");
  const result = await p.evaluate(
    (payload) =>
      new Promise((resolve) => {
        window.addEventListener("message", (e) => {
          if (e.data?.type === "preview-result") resolve(e.data);
        });
        window.postMessage({ type: "render-preview", ...payload }, "*");
      }),
    { source: fixture.source, datasets: fixture.datasets },
  );
  assert.equal(result.ok, true);
  const failure = await p.evaluate(
    () =>
      new Promise((resolve) => {
        window.addEventListener("message", (e) => {
          if (e.data?.type === "preview-result") resolve(e.data);
        });
        window.postMessage(
          {
            type: "render-preview",
            source: 'function render(){throw new Error("test diagnostic")}',
            datasets: {},
          },
          "*",
        );
      }),
  );
  assert.equal(failure.ok, false);
  assert.match(failure.error, /test diagnostic/);
  console.log(
    "Pass: isolated renderer, interaction, data/query/source tabs, desktop and mobile overflow, headless preview and failure feedback.",
  );
} finally {
  await browser?.close();
  server.close();
}
