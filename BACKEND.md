# Running the analysis service

Use Python 3.11+, Node 20.19+ or 22.12+, and Chrome or Chromium. The Makefile creates a project-local Python environment and installs the pinned backend and web dependencies:

```sh
make start
```

Open **http://127.0.0.1:8765**. Saved examples work offline. A new question or follow-up uses the selected model service and may incur provider charges.

## Model provider

In the workspace, open **Model API**. Select DeepSeek or a service that implements Chat Completions. For a compatible service, enter the API base URL (including any version prefix), its model ID and optionally a key. Save applies to new analyses. Saving does not call the provider. A running analysis keeps the connection it started with.

The local backend keeps these settings in `model-api.json` inside the server state directory (default `.atlas/`), readable only by your OS account. The browser receives only an indication of whether a key is available. Leaving the field blank keeps the key for the same provider and URL. Switching endpoints requires that endpoint’s own key if it uses authentication. **Restore startup settings** removes the saved override and selects the environment or CLI configuration below.

**DeepSeek** is the default. Run `make configure-deepseek` and enter your key at the hidden terminal prompt. Atlas stores it locally in `~/.config/citation-atlas/deepseek-api-key`. The next request picks up the saved key, even if the server is already running. You can instead set `DEEPSEEK_API_KEY` in the server environment. The default model is `deepseek-flash`. To use another available DeepSeek model, set `ATLAS_MODEL` before starting the server. [DeepSeek API documentation](https://api-docs.deepseek.com/)

**Other Chat Completions APIs.** Set `ATLAS_PROVIDER=api`, `ATLAS_BASE_URL` to your provider's API base (include `/v1` if required), and `ATLAS_MODEL` to its model ID. Atlas appends `/chat/completions` to the base. If the service requires authentication, set `ATLAS_API_KEY` for that endpoint. Export the variables in the shell that starts the server.

**CLI providers.** The recorded runs used Codex CLI and Claude Code. To use your existing login, run `ATLAS_PROVIDER=codex make start` or `ATLAS_PROVIDER=claude make start`. Codex defaults to `gpt-6.2-sol` and Claude Code uses its configured model. Both accept `ATLAS_MODEL` as an override. Atlas locates the CLI on PATH and can also find the Codex executable bundled with ChatGPT on macOS. The Codex CLI must support `exec --ephemeral --ignore-user-config`.

Use `.venv/bin/python -m backend.server --help` for local port and state directory options. Set `ATLAS_CHROME` if Chromium is installed outside a standard path. Analyst and coordinator calls default to 180 seconds, view generation to 420 seconds and the whole request to 1,200 seconds. Override them with `ATLAS_MODEL_TIMEOUT`, `ATLAS_VIEW_TIMEOUT` and `ATLAS_RUN_TIMEOUT`.

## Model usage and caching

DeepSeek and compatible API responses are cached in the local state directory after Atlas validates the plan, executes the SQL or previews the chart. Repeating an identical request with the same provider, model, context and data can reuse all three roles. A cache hit still runs the SQL or previews the chart, including its saved interaction check. An accepted repair also serves the original request. Opening a saved example makes no model requests.

The Python SDK sends Chat Completions requests with its built-in retries disabled. A question has one automatic retry for a temporary model-service error (rate limiting, a temporary server error, a timeout or an interrupted connection). Atlas resends just the failed model request after two seconds or the provider's requested wait, up to 30 seconds and within the run budget. The run records each attempted API call and the retry in its activity. Authentication and balance errors return immediately. An explicit chart-only retry keeps its existing one-call limit.

Run activity marks a local hit as `model_cache`. The run JSON records attempted API calls and any usage the provider returns, including DeepSeek’s input-cache hits and misses. The stable catalog precedes the question so the provider can reuse matching prompt prefixes. DeepSeek chart generation uses non-thinking mode to reserve the output budget for the render function. [DeepSeek context caching](https://api-docs.deepseek.com/guides/kv_cache/)

## From a question to an inspected result

1. The coordinator sees the question, the table catalog and the last successful run in the conversation. It delegates an analysis task and a view task. It can reuse existing data when the follow-up changes only the presentation. A malformed delegation is returned to the coordinator once with the validation error. Invalid model JSON in analysis or visualization uses that role’s existing repair budget.
2. For a new computation, the analyst reads the schema and sampling conventions, writes one or more named SQLite queries, and receives execution errors for revision. Each query runs in a short-lived worker with a read-only database, an allowlist of SQLite operations and resource limits. The host retains the executed SQL, returned rows and column names.
3. A Pydantic selection contract names the SQL table and fields the reader should see for standard and custom charts. The analyst returns those fields and Chromium receives the same contract. The view agent sees sample rows, row counts, distinct-value counts and up to five API excerpts per search from the installed D3 and Plot packages. D3 lookup includes factory and instance methods indexed from the installed TypeScript declarations at build time. It can request one additional lookup during automatic generation. It writes an interactive render function. For single-row interactions the agent names the table, key and detail fields, then attaches the marks to the shared `selectRows` handler. The runtime resolves the selected key against SQL rows and owns click, keyboard and detail rendering. The agent can still supply an arbitrary layout and selection styling. For a planned record selection, Chromium checks that every record has a selectable mark, then tests up to 48 selections and compares the visible detail fields with SQL. For curved links it tries points along the stroke that actually receive pointer events. Group counts and multi-row lists retain the single-column check with `data-atlas-probe` and `data-atlas-readout`. A mismatch is returned to the view agent for repair.
4. A successful preview publishes a new version. The run record stores the request, parent, role calls, tool outcomes, generated code, SQL, rows and data origin. A failed follow-up is visible in history and the prior successful version remains available. If the queries completed, Data and Query stay accessible on the failed run. **Retry chart** reuses those rows and the original plan. It makes at most one new View call per click and saves a separate run. When preview rejects a draft, the failed run retains it so a retry can revise it using the diagnostic. On startup, LangGraph resumes interrupted runs at the next unfinished stage, using its SQLite checkpointer in the state directory. Completed queries and saved drafts survive a restart. An API request in flight when the process stops can be issued again within the original run budget.

The host never selects a chart by matching a question to a preset. The model receives a general rendering contract, installed library descriptions and the current result. LangGraph routes a plan through new SQL or saved rows, then draft generation and Chromium validation. A failed view check sends its diagnostic to the view agent while preserving the query results. It uses SQLite for a portable frozen snapshot. SQLite is a local worker process with restricted SQL and memory/time/output limits. All previews render at 900 and 390 pixels. The view agent chooses the algorithm from the request and query results. For connections it can pass its own SVG path to the shared picking helper, which uses the same geometry for the visible line and its hit area. The generic preview verifies interaction and readouts. Layout geometry can also be tested independently for a particular analysis. The offline network regression separately checks all node selections and the geometry of the two saved hierarchical layouts.

Only a loopback deployment is supported. Requests are processed once per conversation, caller-chosen request ID and server state directory. Run at most one server process per state directory. User questions, sampled bibliographic metadata and prior view artifacts go to the chosen model service. The backend supplies API credentials to the configured service. CLI authentication is managed by the selected CLI. Generated JavaScript receives data and libraries inside an opaque-origin frame. View scope, saved SQL and event logs are visible in the workspace.

## API

| Method | Path | Payload / result |
| --- | --- | --- |
| GET | /api/catalog | VIS table definitions and inclusion rules. Add `?collection=nju` for the NJU catalog. |
| POST | /api/threads/THREAD/runs | JSON `{"question":"…","request_id":"unique-id"}` returns a run ID |
| GET | /api/threads/THREAD/runs | Conversation history in creation order |
| GET | /api/runs/RUN | Status, events, data, SQL, source and parent run |

When a failed run has saved chart code and an interaction check, Retry chart first revalidates that draft locally. Only a failed replay needs another view call. To retry a failed analysis or chart, send the original question, a new request ID and `retry_of` containing the failed run ID. The server restores the original conversation context, reuses the saved plan when applicable and automatically chooses chart-only retry when the rows exist. The previous `retry_view_of` request still supports chart-only retries. The resulting run records its source, its unchanged data origin and its own model usage.

The service loads saved examples from `examples/runs/` and private local history from `.atlas/runs/`. It builds a SQLite database for each collection. New sessions default to IEEE VIS. A session keeps its collection across follow-ups and retries. Previously saved NJU runs reopen against the NJU data. A rendering-only follow-up retains the same `data_run_id` and the exact rows from the earlier run.

```sh
make verify
```

These checks compare seed counts and citation direction with the original snapshot, verify the SQL execution boundary, and verify recovery of interrupted sessions. A loopback HTTP regression also submits a failing follow-up with an unavailable provider, repeats the same request ID and confirms the previous SQL, data and chart remain retrievable after restart. The tests do not call the model.
