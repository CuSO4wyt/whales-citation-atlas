import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import selectionChecks from "../../backend/interaction-check.cjs";

// UI regression fixture only. Actual scientific evidence comes from the live runs.
const question = "Inspect the test rows";
const fixture = {
  thread_id: "ui-test",
  collection: "nju",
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
const networkRun = JSON.parse(await readFile(
  "../examples/deepseek-live/raw/0194cd8361a24379.json", "utf8",
));
// Replay the recorded chart failure as a follow-up to the small chart above.
const failed = { ...networkRun, thread_id: fixture.thread_id, parent_run_id: fixture.run_id };
const earlyFailure = JSON.parse(await readFile("../examples/runs/54692c73f87b4557.json", "utf8"));
const recovered = JSON.parse(await readFile("../examples/runs/ds-reviewed-force.json", "utf8"));
let history = [];
const submissions = [];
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
  if (path === "/api/threads/ui-test/runs") {
    if (req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const request = JSON.parse(body);
      submissions.push(request);
      const run = request.retry_of ? recovered : failed;
      history.push(run);
      return json(res, { run_id: run.run_id });
    }
    return json(res, { runs: history });
  }
  if (path === "/api/runs/view1") return json(res, fixture);
  if (path === "/api/runs/" + failed.run_id) return json(res, failed);
  if (path === "/api/runs/" + recovered.run_id) return json(res, recovered);
  if (path === "/api/runs/" + earlyFailure.run_id) return json(res, earlyFailure);
  if (path === "/api/threads/" + earlyFailure.thread_id + "/runs")
    return json(res, { runs: [earlyFailure] });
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
  const waiting = await browser.newPage();
  const pending = {...fixture, status:"running", source:"", data_run_id:fixture.run_id};
  await waiting.route("**/api/threads/ui-test/runs", route => route.fulfill({json:{runs:[pending]}}));
  await waiting.route("**/api/runs/view1", route => route.fulfill({json:pending}));
  await waiting.goto(base + "/?thread=ui-test&run=view1");
  await waiting.getByRole("cell", {name:"B", exact:true}).waitFor();
  assert.deepEqual(await waiting.getByRole("tab").allTextContents(), ["Data", "Query"]);
  await waiting.close();
  for (const width of [1280, 390]) {
    history = [fixture];
    submissions.length = 0;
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
    const composer = page.getByRole("textbox", { name: "Follow-up question" });
    const send = page.getByRole("button", { name: "Run analysis" });
    const height = () => composer.evaluate(el => el.clientHeight);
    const oneLine = await height();
    await composer.fill("   ");
    assert.ok(await send.isDisabled());
    await composer.fill("比较引用数量");
    await composer.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await composer.press("Shift+Enter");
    assert.equal(await composer.inputValue(), "比较引用数量\n");
    assert.ok(await height() > oneLine);
    await composer.fill(Array(30).fill("Compare citations").join("\n"));
    assert.ok(await composer.evaluate(el => el.scrollHeight > el.clientHeight));
    assert.equal(submissions.length, 0);
    await composer.fill(failed.question);
    if (width === 390) await send.click();
    else await composer.press("Enter");
    const failureLink = page.getByRole("button", { name: "View failed run" });
    await failureLink.waitFor();
    await frame.getByRole("button", { name: "Show sum" }).waitFor();
    await page.goto(base + "/?thread=ui-test");
    await frame.getByRole("button", { name: "Show sum" }).waitFor();
    if (width === 390) {
      await page.getByRole("button", { name: /Session history/ }).click();
      await page.getByRole("button", { name: /Which four non-seed references/ }).click();
    } else {
      await failureLink.click();
    }
    await page.getByRole("alert").filter({ hasText: failed.error }).waitFor();
    assert.deepEqual(await page.getByRole("tab").allTextContents(), ["Data", "Query"]);
    await page.getByLabel("Dataset").selectOption("network_edges");
    await page.getByText("45 rows", { exact: true }).waitFor();
    await page.getByRole("cell", { name: failed.datasets.network_edges[0].citing_id }).first().waitFor();
    await page.getByRole("tab", { name: "Data" }).press("ArrowLeft");
    await page.getByRole("combobox", { name: "Query" }).selectOption("network_edges");
    assert.equal(await page.locator("pre").textContent(), failed.queries.network_edges);
    await page.reload();
    await page.getByRole("combobox", { name: "Dataset" }).waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    const draft = page.getByRole("textbox", { name: "Follow-up question" });
    await draft.fill("A separate question for later");
    await page.getByRole("button", { name: "Retry chart" }).click();
    await page.getByRole("heading", { name: recovered.title }).waitFor();
    assert.equal(await draft.inputValue(), "A separate question for later");
    assert.equal(submissions.length, 2);
    const [original, retry] = submissions;
    assert.ok(retry.request_id && retry.request_id !== original.request_id);
    assert.deepEqual(retry, {
      question: failed.question, request_id: retry.request_id, retry_of: failed.run_id, collection: "nju",
    });
    await page.close();
  }
  const p = await browser.newPage();
  await p.goto(base + "/?thread=" + earlyFailure.thread_id + "&run=" + earlyFailure.run_id);
  await p.getByRole("alert").filter({ hasText: earlyFailure.error }).waitFor();
  assert.equal(await p.getByRole("tab").count(), 0);
  assert.equal(await p.getByRole("button", { name: "Retry chart" }).count(), 0);
  await p.getByRole("textbox", {name:"Follow-up question"}).fill("Keep my draft");
  const earlyRoute = "**/api/threads/" + earlyFailure.thread_id + "/runs";
  await p.route(earlyRoute, route => route.request().method() === "POST"
    ? route.fulfill({json:{run_id:recovered.run_id}})
    : route.continue());
  const earlyPost = p.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/runs"));
  await p.getByRole("button",{name:"Retry analysis"}).click();
  assert.equal((await earlyPost).postDataJSON().retry_of,earlyFailure.run_id);
  await p.getByRole("heading",{name:recovered.title}).waitFor();
  assert.equal(await p.getByRole("textbox", {name:"Follow-up question"}).inputValue(),"Keep my draft");
  await p.unroute(earlyRoute);
  const failedLink = base + "/?thread=ui-test&run=" + failed.run_id;
  const retryButton = p.getByRole("button", { name: "Retry chart" });
  history = [fixture, failed, { ...recovered, status: "running" }];
  await p.goto(failedLink);
  await p.getByRole("button", { name: "Running…" }).waitFor();
  assert.equal(await retryButton.isDisabled(), true);
  await p.route("**/api/**", (route) => route.fulfill({ status: 503, json: {} }));
  await p.route("**/examples/" + failed.run_id + ".json", (route) => route.fulfill({ json: failed }));
  await p.reload();
  await p.getByText("You are viewing a saved run.").waitFor();
  assert.equal(await retryButton.count(), 0);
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
  const links = [{from:"A",to:"B",n:7}, {from:"B",to:"A",n:3}];
  const linkChart = `function render(root, {links}, {d3,bindRow,showRow}) {
    const svg=d3.select(root).append("svg").attr("width",300).attr("height",160);
    const panel=d3.select(root).append("aside");
    svg.selectAll("path").data(links).join("path")
      .attr("d", (_,i)=>i ? "M20 130 Q150 15 280 130" : "M20 20 Q150 150 280 20")
      .attr("fill","none").attr("stroke","steelblue").attr("stroke-width",5)
      .each(function(d){bindRow(this,{from:d.from,to:d.to});})
      .on("click",(_,d)=>showRow(panel,d,{from:"From",to:"To",n:"Citations"}));
  }`;
  const check = {action:"click",table:"links",where:{from:"A",to:"B"},columns:["from","to","n"]};
  async function drawView(page, source, datasets) {
    const result = await page.evaluate(payload => new Promise(resolve => {
      const listener = event => {
        if (event.data?.type !== "preview-result") return;
        removeEventListener("message",listener);
        resolve(event.data);
      };
      addEventListener("message",listener);
      window.postMessage({type:"render-preview",...payload}, "*");
    }),{source, datasets});
    assert.equal(result.ok,true,result.error);
  }
  const drawLinks = source => drawView(p, source, {links});
  await drawLinks(linkChart);
  await selectionChecks.checkInteraction(p,check,{links});
  const fitted = linkChart.replace("{d3,bindRow,showRow}", "{d3,bindRow,showRow,fitPoints}")
    .replace("const panel=", "const pts=fitPoints([{x:-900,y:500},{x:-700,y:500}],{width:300,height:160,padding:20}); if(pts[0].x!==20 || pts[1].x!==280 || pts[0].y!==80) throw Error('Lost layout separation'); const panel=");
  await drawLinks(fitted);
  const managed = linkChart.replace("{d3,bindRow,showRow}", "{d3,selectRows}")
    .replace('    svg.selectAll', '    const attach = selectRows(root,{table:"links",key:["from","to"],fields:{from:"From",to:"To",n:"Citations"}});\n    svg.selectAll')
    .replace('.each(function(d){bindRow(this,{from:d.from,to:d.to});})', '.each(function(d){attach(this,d);})')
    .replace('.on("click",(_,d)=>showRow(panel,d,{from:"From",to:"To",n:"Citations"}))','');
  await drawLinks(managed);
  await selectionChecks.checkInteraction(p,{action:"select_rows"},{links});
  const required = {table:"links", columns:["from","to","n"]};
  await selectionChecks.checkInteraction(p,{action:"select_rows"},{links},true,required);
  await drawLinks(managed.replace("attach(this,d);", "attach(this,{data:d});"));
  await selectionChecks.checkInteraction(p,{action:"select_rows"},{links},true,required);
  await drawLinks(managed.replace('fields:{from:"From",to:"To",n:"Citations"}','fields:{to:"To",n:"Citations"}'));
  await assert.rejects(selectionChecks.checkInteraction(p,{action:"select_rows"},{links},true,required),
    /must show links fields/);
  await drawLinks(managed.replace("attach(this,d);", "if (d === links[0]) attach(this,d);"));
  await assert.rejects(selectionChecks.checkInteraction(p,{action:"select_rows"},{links},true,required),
    /per SQL record/);
  await drawLinks(managed);
  const chartFrame = p.frameLocator('iframe[title="Interactive analysis result"]');
  await chartFrame.getByRole("button",{name:"A, B"}).press("Enter");
  assert.equal(await chartFrame.locator('[data-atlas-readout="n"]').textContent(),"7");
  // Coincident observations retain their true positions and can both be inspected.
  const papers = [{id:"a",title:"Alpha",authors:2,cites:9},{id:"b",title:"Beta",authors:2,cites:9}];
  const drawComponent = (component, channels, labels, rows, key) => drawView(p,
    "function render(root,d,{infoGraphic}){infoGraphic(root," + JSON.stringify({
      component, channels, labels, key, table:"r", title:"Test view"
    }) + ")}", {r:rows});
  await drawComponent("scatter",{id:"id",x:"authors",y:"cites"},{title:"Paper",authors:"Authors",cites:"Citations"},papers,["id"]);
  const dots = chartFrame.locator("circle[fill]:not([fill=none])");
  const dotBox = await dots.last().boundingBox();
  for (const title of ["Alpha","Beta"]) {
    await p.mouse.click(dotBox.x+dotBox.width/2, dotBox.y+dotBox.height/2);
    assert.equal(await chartFrame.locator('[data-atlas-readout="title"]').innerText(),title);
  }
  await chartFrame.getByLabel("Inspect a data point",{exact:true}).selectOption("0");
  assert.equal(await chartFrame.locator('[data-atlas-readout="title"]').innerText(),"Alpha");
  await drawComponent("records",{id:"id"},{title:"Paper",cites:"Citations"},papers,["id"]);
  await chartFrame.getByRole("button",{name:"Paper",exact:true}).click();
  await chartFrame.getByRole("button",{name:"Paper",exact:true}).click();
  assert.equal(await chartFrame.locator("tbody tr").first().locator("td").first().innerText(),"Beta");
  await chartFrame.getByRole("button",{name:"Beta"}).press("Enter");
  assert.equal(await chartFrame.locator('[data-atlas-readout="title"]').innerText(),"Beta");
  // Use identical leaf angles, then regroup the same endpoints. Only a
  // hierarchy-routed edge changes geometry in response to the new ancestor.
  const routed = `function render(root,{links},{d3,selectRows,networkEdges}) {
    const svg = d3.select(root).append("svg").attr("width",320).attr("height",270);
    const g = svg.append("g").attr("transform","translate(155,135)");
    const tree = d3.hierarchy({children:[
      {children:[{id:"A"},{id:"C"}]}, {children:[{id:"B"},{id:"D"}]}
    ]});
    d3.cluster().size([2*Math.PI,104])(tree);
    const angles = {A:.4,B:1.6,C:3.1,D:4.9};
    const nodes = new Map(tree.leaves().map(n=>{n.x=angles[n.data.id];return [n.data.id,n]}));
    const attach=selectRows(root,{table:"links",key:["from","to"],fields:{from:"From",to:"To",n:"Count"}});
    networkEdges(g,links,{layout:"bundle",source:r=>nodes.get(r.from),target:r=>nodes.get(r.to),directed:true,attach});
  }`;
  const twoEdges = {links:[{from:"A",to:"B",n:9},{from:"C",to:"D",n:2}]};
  await drawView(p,routed,twoEdges);
  const routedPath=chartFrame.locator('[data-atlas-route-depths]').first();
  const crossGroup=await routedPath.getAttribute("d");
  await selectionChecks.checkInteraction(p,{action:"hover",table:"links"},twoEdges,true);
  assert.equal(await routedPath.getAttribute("data-atlas-route-depths"),"2,1,0,1,2");
  assert.equal(await chartFrame.locator("[data-atlas-key]").first().getAttribute("d"),crossGroup);
  await selectionChecks.checkInteraction(p,{action:"select_rows"},twoEdges,true);
  await drawView(p,routed.replace('{id:"C"}','{id:"TEMP"}').replace('{id:"B"}','{id:"C"}').replace('{id:"TEMP"}','{id:"B"}'),twoEdges);
  assert.equal(await routedPath.getAttribute("data-atlas-route-depths"),"2,1,2");
  assert.notEqual(await routedPath.getAttribute("d"),crossGroup);
  // Both hit strokes cover this location. Use known screen coordinates,
  // independent of the verifier, to check which row a reader actually gets.
  const parallel = `function render(root,{links},{d3,networkEdges,selectRows}) {
    const g=d3.select(root).append("svg").attr("width",300).attr("height",160).append("g");
    const starts={A:{x:20,y:70},C:{x:20,y:73}}, ends={B:{x:270,y:70},D:{x:270,y:73}};
    networkEdges(g,links,{source:r=>starts[r.from],target:r=>ends[r.to],width:4,bend:0,
      attach:selectRows(root,{table:"links",key:["from","to"],fields:{n:"Count"}})});
  }`;
  const generatedPaths = parallel.replace("width:4,bend:0,", 'width:4,path:r => "M20,"+starts[r.from].y+"L270,"+ends[r.to].y,');
  await drawView(p,generatedPaths,twoEdges);
  await selectionChecks.checkInteraction(p,{action:"select_rows"},twoEdges,true);
  await assert.rejects(drawView(p,generatedPaths.replace('"M20,"','"M120,"'),twoEdges), /misses its source node/);
  await drawView(p,parallel,twoEdges);
  await p.locator("#stage").evaluate(el => { el.style.transform = "translateY(.625px)"; });
  const bounds=await chartFrame.owner().boundingBox();
  for (const [y,count] of [[70,"9"],[73,"2"]]) {
    await p.mouse.click(bounds.x+135,bounds.y+y);
    assert.equal(await chartFrame.locator('[data-atlas-readout="n"]').innerText(),count);
  }
  await selectionChecks.checkInteraction(p,{action:"select_rows"},twoEdges,true);
  await p.locator("#stage").evaluate(el => { el.style.transform = ""; });
  // A handler that always shows the first edge must fail on the reverse direction.
  await drawLinks(linkChart.replace("showRow(panel,d,", "showRow(panel,links[0],"));
  await assert.rejects(selectionChecks.checkInteraction(p,check,{links}), /Expected SQL fields/);
  await drawLinks(linkChart.replace('attr("fill","none")', 'attr("pointer-events","none").attr("fill","none")'));
  await assert.rejects(selectionChecks.checkInteraction(p,check,{links}), /real pointer click/);
  const savedSelections = [
    ["team-counts","papers_with_at_least_five_authors_by_year",["year"],["year","paper_count"]],
    ["team-shares","papers_5plus_authors_by_year",["year"],["year","total_papers","papers_with_5plus_authors","percentage"]],
    ["track-links","cross_track_edges",["source","target"],["source","target","citation_count"]],
  ];
  for (const [name,table,keys,columns] of savedSelections) {
    const saved = JSON.parse(await readFile("../examples/vis-validation/row-selection/"+name+".json","utf8"));
    for (const width of [390,1200]) {
      await p.setViewportSize({width,height:810});
      await drawView(p,saved.source,saved.datasets);
      assert.equal(await chartFrame.locator("[data-atlas-key]").count(),saved.datasets[table].length);
      for (const row of saved.datasets[table]) {
        const where = Object.fromEntries(keys.map(field => [field,row[field]]));
        await selectionChecks.checkInteraction(p,{action:"click",table,where,columns},saved.datasets);
      }
    }
  }
  console.log(
    "Pass: chart interaction, result tabs, failed-run data and SQL, chart-only retry, session history, desktop and mobile overflow, headless preview, named fields, all saved year and link selections at both widths.",
  );
} finally {
  await browser?.close();
  server.close();
}
