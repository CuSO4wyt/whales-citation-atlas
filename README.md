# Citation Atlas

Ask a question about Nanjing University's HCI papers, inspect the SQL and rows behind the answer, and revise the visualization in the same conversation. A coordinator, an analyst and a view author make separate model calls. Their tools execute SQL and generated D3 or Observable Plot code against a frozen OpenAlex snapshot.

[Narrated walkthrough, 1 min 35 s](demo/walkthrough.mp4) · [System design (PDF)](design/architecture.pdf) · [Recorded runs](examples/runs/) · [Data provenance](data/README.md)

## Run the workspace

Install Python 3.11+, Node 22.12+ with npm, and Google Chrome or Chromium. For live questions, create a DeepSeek API key and enter it when prompted by the first command. If you already export `DEEPSEEK_API_KEY`, or only want to browse saved examples, start with the second command. [Get a DeepSeek API key](https://platform.deepseek.com/api_keys)

```sh
make configure-deepseek
make start
```

Open **http://127.0.0.1:8765**. Ask a question to use DeepSeek, or select **Saved examples** to inspect a recorded run offline. The backend calls the model directly and runs queries and charts on your machine. You can also use another Chat Completions API or an existing Codex or Claude Code login. [Provider settings](BACKEND.md#model-provider)

## What happens to a question

1. The coordinator reads the question, database catalog and previous successful result. It decides whether the follow-up needs new rows.
2. The analyst writes SQL. A separate, read-only SQLite worker enforces query and output limits. The result keeps its named data tables and executed queries.
3. The view agent searches the installed libraries, chooses how to encode the data and writes an interactive render function. An isolated browser preview returns errors for repair. A successful preview publishes a new version.
4. The workspace exposes Chart, Data, Query and Source for that version. Run activity shows who called each tool. A later question can reuse a result or calculate a new one.

![How a question becomes a verifiable view](design/architecture.png)

The production roles use the same tools for new questions. The example SQL and chart code are published run outputs, accessible through the same interface.

## Data and dependencies

The snapshot covers all 58 works matching the institutional and primary-subfield filters over 2018–2023. It adds 40 shared references for network analysis. Its 250 directed edges point from the citing paper to the cited work. Publication counts use the 58 seed papers. A network can use a smaller, explicitly defined subset to keep links legible.

| Component | Use |
| --- | --- |
| [OpenAlex](https://openalex.org/) | Frozen CC0 bibliographic records and citation edges. |
| Python / SQLite | Local HTTP API, persistent run files, restricted SQL worker. |
| [DeepSeek API](https://api-docs.deepseek.com/) or another compatible Chat Completions endpoint | Separate model calls for coordination, analysis and chart generation. |
| [D3](https://d3js.org/) 7.9 / [Observable Plot](https://observablehq.com/plot/) 0.6.17 | Locally bundled visual encodings, layouts and interaction primitives selected by the model. |
| [React](https://react.dev/) / [Vite](https://vite.dev/) / [Playwright](https://playwright.dev/) | Workspace, production build and preview of generated code in Chromium. |

See [backend details](BACKEND.md) and the [frontend README](web/README.md) for model settings, local execution, prerequisites and smoke checks. `make verify` checks snapshot integrity, direction, and backend behavior. The reviewed snapshot ships in the repository. The OpenAlex API is needed only when collecting new data.

## Recorded evaluations

| What a reviewer can try | Evidence |
| --- | --- |
| Hover a year, then inspect its SQL and counts. Six groups sum to 58 seed papers. | [Desktop](evidence/annual-desktop.png) · [Mobile](evidence/annual-mobile.png) |
| Find a shared reference and inspect the papers citing it. The force layout shows 18 seed papers and four references. | [Selected reference](evidence/network-force.png) |
| Trace which edges span research topics. Reusing all 22 papers and 45 directed links, the grouped layout exposes 21 cross-topic citations. | [Compare the two layouts](examples/network-comparison.md) · [Bundled layout](evidence/network-bundle.png) |
| Ask an unseen topic-level question, including a zero-coverage topic. Four proportions matched an independent CSV calculation. | [Question, attempts and numerical checks](examples/holdout.md) |
| Select titles with or without a colon in an earlier held-out run. Each group contains 29 of the 58 seed papers. | [Title-metadata run](examples/final-holdout.md) |
| Select points on a Lorenz curve generated for a fresh question. The least-cited half of the papers received 6.6% of the snapshot citations. All 59 curve coordinates matched a separate CSV calculation. | [Question and independent check](examples/generalization.md) · [Selected point](evidence/lorenz-selection.png) |
| Inspect a failed request. One earlier model response omitted a valid data action. The subsequent release added a diagnostic retry. | [Original run and expected result](examples/reviewer-check.md) |

These recorded runs used the CLI providers with Node 22.19 and Chromium 158. The direct API path has a local Chat Completions protocol test. A new model call can produce a different query or design. Rendering in a browser verifies that the code draws. Numerical and interaction checks for the recorded examples are listed above.
