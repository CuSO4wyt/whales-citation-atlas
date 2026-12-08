# Citation Atlas

Explore 1,003 IEEE VIS papers and 3,942 citations across InfoVis, SciVis and VAST. Ask a question in ordinary language, inspect the SQL and rows behind the answer, and revise the visualization in the same conversation. A LangGraph workflow coordinates three model roles. A coordinator plans the work, an analyst queries the data, and a view author handles custom graphics. Their tools execute SQL and generated D3 or Observable Plot code against the selected local collection.

[Narrated walkthrough](demo/walkthrough.mp4) · [System design (PDF)](design/architecture.pdf) · [Recorded runs](examples/runs/) · [Data provenance](data/README.md)

## Run the workspace

Install Python 3.11+, Node 22.12+ with npm, and Google Chrome or Chromium. For live questions, create a DeepSeek API key and enter it when prompted by the first command. If you already export `DEEPSEEK_API_KEY`, or only want to browse saved examples, start with the second command. [Get a DeepSeek API key](https://platform.deepseek.com/api_keys)

```sh
make configure-deepseek
make start
```

If your system’s `python3` is older than 3.11, use `make start PYTHON=python3.11`. Open **http://127.0.0.1:8765**. Ask a question to use DeepSeek, or select **Saved examples** to inspect a recorded run offline. The backend calls the model directly and runs queries and charts on your machine. You can also use another Chat Completions API or an existing Codex or Claude Code login. [Provider settings](BACKEND.md#model-provider)

## Try the VIS collection

The opening view lets you select a conference year, filter by track and search paper titles. These controls run locally. Open **Saved examples** to follow the first three questions in one session, or enter a new question to run the agents.

| Question | What to inspect |
| --- | --- |
| How did the three tracks grow from 2013 through 2020? | [Select a year](http://127.0.0.1:8765/?thread=vis-walkthrough&run=1c6db5b4e3c243c8) for the three publication counts. |
| Which three InfoVis papers did VAST papers cite most? | [Select a paper in the force layout](http://127.0.0.1:8765/?thread=vis-walkthrough&run=vis-reviewed-force). The most cited has 26 incoming links from VAST papers. |
| Can I see the same citations grouped by track? | [Open the radial bundle](http://127.0.0.1:8765/?thread=vis-walkthrough&run=vis-reviewed-bundle). Select one of the 68 VAST papers to trace its links to the three InfoVis papers. |
| Which authors published most across all three tracks? | [Select an author](http://127.0.0.1:8765/?thread=vis-authors&run=vis-authors) to see the count and its breakdown across tracks. |

DeepSeek generated the SQL and chart drafts for all four questions. Local edits to the two network views and the author chart are documented with their original outputs. All four open without an API call. [Validation and model records](examples/vis-validation/README.md)

For a single number, Atlas displays the queried value directly. Shared displays include rankings, grouped bars, time trends, part-to-whole breakdowns, scatterplots, equal-width histograms, heatmaps and sortable record tables. Select a mark or row for details. Line and scatter views also have a point selector for overlapping observations. The agents select a display and bind its fields to the data. For other requests they can generate custom D3 or Observable Plot views, including networks. An empty result, a missing value and a measured zero are shown separately.

[Explore directed citation flows locally](http://127.0.0.1:8765/?thread=layout-dec7-flows&run=990b1b23cc984f66). For this additional question the agent generated a directed chord diagram and arrow-shaped ribbons. Each ribbon selects one of nine ordered track pairs. All nine counts matched a separate count from the source CSVs, including 275 InfoVis-to-VAST citations and 551 in the reverse direction. The [saved run](examples/runs/990b1b23cc984f66.json) includes the plan, generated code and retry history.

Three saved analyses exercise the analyst tools on the VIS collection. The [2015 count](examples/runs/400c264a31b5454e.json) distinguishes 127 papers from their 574 author credits. The [PageRank comparison](examples/runs/6323d91a87834618.json) ranks all 1,003 papers before showing the top five and their local citation counts. The [citation path](examples/runs/dbba753f554d4fe6.json) traces a directed link between two named papers.

## What happens to a question

1. The coordinator reads the question, database catalog and previous successful result. It decides whether the follow-up needs new rows.
2. The analyst writes SQL. For requested counts the coordinator names the entity and output column. SQLGlot traces count expressions through direct projections and CTEs. When joins may repeat an entity, the host compares the result with distinct identifiers and asks the analyst to repair a mismatch. A separate, read-only SQLite worker enforces query and output limits. The result keeps its named data tables and executed queries.
3. For standard components the analyst supplies field bindings for the host to verify and render. A shared Pydantic contract specifies which SQL fields must appear when the reader selects a record, in both standard and custom views. The view agent inspects the returned fields and values, searches installed library APIs, and writes the layout. A browser tries the interactions at desktop and phone widths and checks the readout against the planned fields and actual SQL rows. The view agent can repair just the failing lines and preview the result again using the same data.
4. The workspace exposes Chart, Data, Query and Source for that version. Run activity shows who called each tool. A later question can reuse a result or calculate a new one. A temporary model-service failure gets one automatic retry of that step. On restart, LangGraph resumes interrupted runs from a local SQLite checkpoint. If the analysis stops before returning rows, **Retry analysis** resumes from the saved plan when available. If drawing fails after the query succeeds, open the failed run to inspect its Data or Query. **Retry chart** redraws those rows with at most one new model call.

![How a question becomes a verifiable view](design/architecture.png)

*Figure 1. The coordinator sets the counting unit. SQLGlot checks counts after joins, and NetworkX supplies PageRank and shortest paths for graph questions. The browser checks selections against the query results. In the 2013–2020 IEEE VIS collection, the selected ribbon represents 275 citations from InfoVis papers to VAST papers.*

The production roles use the same tools for new questions. The example SQL and chart code are published run outputs, accessible through the same interface.

## Data and dependencies

IEEE VIS is the default collection. It includes 361 InfoVis, 249 SciVis and 393 VAST research papers presented in 2013–2020. Citation links join papers within this collection. OpenAlex also supplies a worldwide citation count for each paper. Switch to **NJU HCI** on the start screen to explore the original 58 papers and 40 shared references. Each conversation and its saved results use a single collection. [VIS data and inclusion criteria](data/ieee-vis/README.md)

| Component | Use |
| --- | --- |
| [VisPubData](https://www.vispubdata.org/) | VIS conference years, tracks, bylines and citations. |
| [OpenAlex](https://openalex.org/) | Frozen CC0 bibliographic records and citation edges. |
| Python / LangGraph / SQLite | Local HTTP API, checkpointed agent workflow, restricted SQL worker. |
| NetworkX / SQLGlot | Whole-collection PageRank, directed or undirected shortest paths, and SQL count checks. |
| Pydantic / OpenAI Python SDK | Validate the shared selection contract and send bounded Chat Completions requests to the configured provider. |
| [DeepSeek API](https://api-docs.deepseek.com/) or another compatible Chat Completions endpoint | Separate model calls for coordination, analysis and chart generation. |
| [D3](https://d3js.org/) 7.9 / [Observable Plot](https://observablehq.com/plot/) 0.6.17 | Locally bundled visual encodings, layouts and interaction primitives selected by the model. |
| [React](https://react.dev/) / [Vite](https://vite.dev/) / [Playwright](https://playwright.dev/) | Workspace, production build and preview of generated code in Chromium. |

See [backend details](BACKEND.md) and the [frontend README](web/README.md) for model settings, local execution, prerequisites and smoke checks. `make verify` checks snapshot integrity, direction, and backend behavior. The reviewed snapshot ships in the repository. The OpenAlex API is needed only when collecting new data.

## Earlier DeepSeek evaluation on NJU HCI

[Original narrated NJU walkthrough](demo/nju-walkthrough.mp4)

DeepSeek completed three of four full runs. It counted the 58 seed papers by year, answered a follow-up with fresh SQL for median citations, and answered a Chinese question about the topics covered by cited references. Selecting 2022 showed 14 papers and a median of 3.5 citations, which matched an independent calculation from the CSV. The fourth run returned the requested network tables, but three attempts to generate its chart reached the output limit. Two subsequent View calls and the local edits to their outputs are documented separately. [Live run records, browser checks and token usage](examples/deepseek-live/README.md)

Choose **NJU HCI**, then open **Saved examples** to reopen the annual chart, its median follow-up, the Chinese topic analysis or either reviewed network layout. In the force view, select *Device-free gesture tracking using acoustic signals* to see its 13 citing papers. In the hierarchical bundle, select *QGesture* to highlight its two cross-topic citations. The **Data**, **Query** and **Source** tabs expose the rows, SQL and rendering code behind each saved result. Reopening a saved example uses no model calls. [Open the reviewed force view locally](http://127.0.0.1:8765/?thread=ds-checked-network&run=ds-reviewed-force) · [Open the reviewed bundle locally](http://127.0.0.1:8765/?thread=ds-checked-network&run=ds-reviewed-bundle)

## Earlier CLI evaluations on NJU HCI

| What a reviewer can try | Evidence |
| --- | --- |
| Hover a year, then inspect its SQL and counts. Six groups sum to 58 seed papers. | [Desktop](evidence/annual-desktop.png) · [Mobile](evidence/annual-mobile.png) |
| Find a shared reference and inspect the papers citing it. The force layout shows 18 seed papers and four references. | [Selected reference](evidence/network-force.png) |
| Trace which edges span research topics. Reusing all 22 papers and 45 directed links, the grouped layout exposes 21 cross-topic citations. | [Compare the two layouts](examples/network-comparison.md) · [Bundled layout](evidence/network-bundle.png) |
| Ask an unseen topic-level question, including a zero-coverage topic. Four proportions matched an independent CSV calculation. | [Question, attempts and numerical checks](examples/holdout.md) |
| Select titles with or without a colon in an earlier held-out run. Each group contains 29 of the 58 seed papers. | [Title-metadata run](examples/final-holdout.md) |
| Select points on a Lorenz curve generated for a fresh question. The least-cited half of the papers received 6.6% of the snapshot citations. All 59 curve coordinates matched a separate CSV calculation. | [Question and independent check](examples/generalization.md) · [Selected point](evidence/lorenz-selection.png) |
| Inspect a failed request. One earlier model response omitted a valid data action. The subsequent release added a diagnostic retry. | [Original run and expected result](examples/reviewer-check.md) |

The earlier runs in this table used CLI providers with Node 22.19 and Chromium 158. New model calls can produce different queries or views.
