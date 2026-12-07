# Atlas web workspace

From the repository root, run `npm ci --prefix web && npm run build --prefix web`, then `python3 -m backend.server`. Visit http://127.0.0.1:8765. For frontend development with hot reload, keep the backend running and use `npm run dev --prefix web`.

A question starts a versioned run. The history shows each attempt, including failed ones. A follow-up uses the latest successful run in that session. The Chart, Data, Query and Source tabs use artifacts from the selected run. Open Run activity to inspect the recorded tool calls.

The workspace takes its layout cue from Voyager 2 (CHI 2017, Figure 1). A persistent data panel sits next to the current view. The opening chart filters a browsable paper index. Selecting a year, narrowing the conference track and searching titles all run locally. [Voyager 2, UW Interactive Data Lab](https://idl.uw.edu/papers/voyager2)

## Generated visualizations

Each view defines `render(root, datasets, {d3, Plot})`. The same renderer serves the chart tab and automated preview. The view receives the complete named data results and the installed D3 7.9.0 and Observable Plot 0.6.17 libraries. The host never evaluates the generated source. An iframe with an opaque origin executes it under a restrictive content security policy. Each new view gets a fresh frame.

The headless preview reports browser exceptions and checks for visible content. Semantic correctness, readability and interaction are checked separately. A fixed fixture exercises chart interaction, tab navigation, narrow-screen overflow and preview diagnostics:

```sh
cd web
npm ci && npm run build
CHROME_BIN=/path/to/chromium node tests/workspace.mjs
```

## Saved sessions

Place captured successful run JSON files under `examples/runs/` at the repository root, then rebuild. Use **Saved examples** or a permalink of the form `/?thread=<thread_id>&run=<run_id>`. Opening a saved result does not require a model call. When served as static files without the backend, saved results remain available for inspection. New analyses require the backend and configured model.
