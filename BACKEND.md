# Running the analysis service

Use Python 3.11 or later, Node 20.19+ or 22.12+, a local Chrome/Chromium installation, and a configured Codex or Claude Code CLI. Run `codex login` if needed. Set `ATLAS_PROVIDER=claude` to use Claude Code and its configured model instead. New questions make paid or subscription-backed model calls through the selected CLI. Published example results work without a model login. The server listens only on localhost.

```sh
(cd web && npm ci && npm run build)
python3 -m backend.server
```

Open http://127.0.0.1:8765. Use `--port` and `--state` to choose another port or a separate run directory. Set `ATLAS_CHROME` to the Chromium executable if installed outside a standard path. `ATLAS_MODEL` overrides the default model, `gpt-6.2-sol`, for all Codex roles. For Claude Code the same variable overrides its local model setting. Use a model provided by the signed-in account. Atlas uses the CLI on the server’s PATH. On macOS it can also use the Codex executable bundled with ChatGPT. Analyst and coordinator calls default to 180 seconds, view generation to 420 seconds, and the entire request to 1,200 seconds. Override these with `ATLAS_MODEL_TIMEOUT`, `ATLAS_VIEW_TIMEOUT` and `ATLAS_RUN_TIMEOUT` respectively. Both CLIs are requested to use low reasoning effort. The current CLI must support `codex exec --ephemeral --ignore-user-config`. Dependencies for the web renderer and browser verifier are locked in `web/package-lock.json`. Python uses only its standard library.

## From a question to an inspected result

1. The coordinator sees the question, the table catalog and the last successful run in the conversation. It delegates an analysis task and a view task. It can reuse existing data when the follow-up changes only the presentation. A malformed delegation is returned to the coordinator once with the validation error. Invalid model JSON in analysis or visualization uses that role’s existing repair budget.
2. For a new computation, the analyst reads the schema and sampling conventions, writes one or more named SQLite queries, and receives execution errors for revision. Each query runs in a short-lived worker with a read-only database, an allowlist of SQLite operations and resource limits. The host retains the executed SQL, returned rows and column names.
3. The view agent receives column types as JSON values, result sizes, a row preview, the previous source where applicable, and relevant API names drawn from the installed D3 and Plot packages. It writes a JavaScript render function. The host renders it in Chromium in the same isolated frame as the website and reports runtime errors to the agent for correction.
4. A successful preview publishes a new version. The run record stores the request, parent, role calls, tool outcomes, generated code, SQL, rows and data origin. A failed follow-up is visible in history and the prior successful version remains available. Restarting marks interrupted jobs as failed.

The host never selects a chart by matching a question to a preset. The model receives a general rendering contract, installed library descriptions and the current result. The system uses a small host-owned coordinator, a separate Codex call for each role and an explicit tool contract. It uses SQLite for a portable frozen snapshot. SQLite is a local worker process with restricted SQL and memory/time/output limits. Publication checks for runtime errors and visible content. Whether a particular encoding answers the question is evaluated separately on the demo cases.

Only a loopback deployment is supported. Requests are processed once per conversation, caller-chosen request ID and server state directory. Run at most one server process per state directory. User questions, sampled bibliographic metadata and prior view artifacts go to the chosen model service. Credentials stay with the CLI. Generated JavaScript receives data and libraries inside an opaque-origin frame. View scope, saved SQL and event logs are visible in the workspace.

## API

| Method | Path | Payload / result |
| --- | --- | --- |
| GET | /api/catalog | Snapshot table definitions and inclusion rules |
| POST | /api/threads/THREAD/runs | JSON `{"question":"…","request_id":"unique-id"}` returns a run ID |
| GET | /api/threads/THREAD/runs | Conversation history in creation order |
| GET | /api/runs/RUN | Status, events, data, SQL, source and parent run |

The service loads saved examples from `examples/runs/` and private local history from `.atlas/runs/`. It builds its query database from the two shipped CSVs. A rendering-only follow-up retains the same `data_run_id` and the exact rows from the earlier run.

```sh
python3 -m unittest backend.test_harness
```

These checks compare seed counts and citation direction with the original snapshot, verify the SQL execution boundary, and verify recovery of interrupted sessions. A loopback HTTP regression also submits a failing follow-up with an unavailable provider, repeats the same request ID and confirms the previous SQL, data and chart remain retrievable after restart. The tests do not call the model.
