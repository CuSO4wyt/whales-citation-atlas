import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { mountView } from "./render.js";
import "./style.css";
import sample from "../../data/manifest.json";

const uid = () => crypto.randomUUID();
const params = new URLSearchParams(location.search);
const isRunning = (s) => s === "queued" || s === "running";
const clean = (s) => (typeof s === "string" ? s : JSON.stringify(s));
const statusName = (s) =>
  ({
    succeeded: "Complete",
    failed: "Failed",
    queued: "Queued",
    running: "Running",
  })[s] || s;
function position(thread, run) {
  const url = new URL(location.href);
  url.searchParams.set("thread", thread);
  if (run) url.searchParams.set("run", run);
  else url.searchParams.delete("run");
  history.replaceState(null, "", url);
}
async function json(url, options) {
  const res = await fetch(url, options);
  let obj;
  try {
    obj = await res.json();
  } catch {
    throw new Error("The analysis service is unavailable.");
  }
  if (!res.ok)
    throw new Error(clean(obj.detail || obj.error || res.statusText));
  return obj;
}
function Icon({ name, size = 18 }) {
  const paths = {
    chart: (
      <>
        <path d="M3 3v14h15" />
        <path d="m5 12 4-5 4 3 4-6" />
      </>
    ),
    data: (
      <>
        <rect x="3" y="4" width="14" height="12" rx="1.6" />
        <path d="M3 8h14m-9 0v8" />
      </>
    ),
    query: (
      <>
        <path d="m7.2 6-4.4 4 4.4 4m5.6-8 4.4 4-4.4 4" />
      </>
    ),
    source: (
      <>
        <path d="m6 7-3 3 3 3m8-6 3 3-3 3m-3-9-2 12" />
      </>
    ),
    arrow: (
      <>
        <path d="M4 10h12m-5-5 5 5-5 5" />
      </>
    ),
    plus: <path d="M10 3v14M3 10h14" />,
    library: (
      <>
        <path d="M3 5v12m4-14v14m4-12v12m3-13 3 12" />
      </>
    ),
    chevron: <path d="m5 8 5 5 5-5" />,
    note: (
      <>
        <path d="M4 4h12v11H8l-4 3z" />
        <path d="M7 8h6m-6 3h4" />
      </>
    ),
    activity: <path d="M1 10h4l2-5 4 10 2-5h5" />,
  };
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
function Chart({ record }) {
  const stage = useRef(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setError("");
    if (!record.source || !stage.current) return;
    return mountView(
      stage.current,
      record.source,
      record.datasets || {},
      (v) => {
        if (!v.ok) setError(v.error);
      },
    );
  }, [record.run_id, record.source]);
  return (
    <div className="chart-pane">
      {error && (
        <p role="alert" className="error">
          Chart preview: {error}
        </p>
      )}
      <div ref={stage} />
    </div>
  );
}
function DatasetView({ datasets, queries, pane }) {
  const keys = Object.keys(pane === "Query" ? queries : datasets);
  const [selected, setSelected] = useState(keys[0]);
  const [page, setPage] = useState(0);
  const key = keys.includes(selected) ? selected : keys[0];
  const rows = datasets[key] || [];
  const cols = Object.keys(rows[0] || {});
  const end = Math.min((page + 1) * 30, rows.length);
  return (
    <div className="inspect">
      {keys.length > 0 && (
        <div className="inspect-bar">
          <label>
            {pane === "Query" ? "Query" : "Dataset"}{" "}
            <select
              value={key}
              onChange={(e) => {
                setSelected(e.target.value);
                setPage(0);
              }}
            >
              {keys.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          {pane === "Data" && <span>{rows.length.toLocaleString()} rows</span>}
        </div>
      )}
      {pane === "Query" ? (
        <pre>{queries[key] || "No SQL was recorded for this run."}</pre>
      ) : rows.length === 0 ? (
        <p className="muted">The query returned no rows.</p>
      ) : (
        <>
          <div
            className="table-scroll"
            tabIndex="0"
            aria-label="Scrollable query results"
          >
            <table>
              <thead>
                <tr>
                  {cols.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * 30, end).map((r, i) => (
                  <tr key={i}>
                    {cols.map((c) => (
                      <td key={c}>
                        {r[c] == null ? (
                          <span className="muted">null</span>
                        ) : (
                          clean(r[c])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 30 && (
            <div className="pages">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <span>
                {page * 30 + 1}–{end} of {rows.length}
              </span>
              <button
                disabled={end === rows.length}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
const panes = {
  Chart: "chart",
  Data: "data",
  Query: "query",
  Source: "source",
};
function Result({ record, onRetry, retryDisabled }) {
  const [selectedPane, setPane] = useState("Chart");
  const [log, setLog] = useState(false);
  if (!record) return null;
  const available = record.status === "succeeded" ? Object.keys(panes) : [];
  if (record.status === "failed") {
    if (Object.keys(record.datasets || {}).length) available.push("Data");
    if (Object.keys(record.queries || {}).length) available.push("Query");
  }
  const pane = available.includes(selectedPane) ? selectedPane : available[0];
  return (
    <section className="result">
      {record.status !== "succeeded" && (
        <p role="status" className={"status " + record.status}>{statusName(record.status)}</p>
      )}
      <h1>{record.title || record.question}</h1>
      {record.status === "failed" && (
        <p className="error" role="alert">
          {clean(record.error || "This run did not complete.")}
        </p>
      )}
      {record.scope && (
        <details className="scope">
          <summary>
            Data used in this analysis
          </summary>
          <p>{record.scope}</p>
        </details>
      )}
      {available.length > 0 && (
        <>
          <div className="tabbar">
            <div className="tabs" role="tablist" aria-label="Analysis result">
              {available.map((k, i) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={pane === k}
                  aria-controls="result-content"
                  id={"tab-" + k}
                  tabIndex={pane === k ? 0 : -1}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                    e.preventDefault();
                    const step = e.key === "ArrowRight" ? 1 : -1;
                    const next = available[(i + step + available.length) % available.length];
                    setPane(next);
                    document.getElementById("tab-" + next)?.focus();
                  }}
                  onClick={() => setPane(k)}
                >
                  <Icon name={panes[k]} size={16} />
                  {k}
                </button>
              ))}
            </div>
            {record.status === "failed" && available.includes("Data") && onRetry && (
              <button className="retry-chart" disabled={retryDisabled} onClick={onRetry}>
                Retry chart
              </button>
            )}
          </div>
          <div
            className="result-content"
            role="tabpanel"
            id="result-content"
            aria-labelledby={"tab-" + pane}
          >
            {pane === "Chart" ? (
              <Chart record={record} />
            ) : pane === "Source" ? (
              <pre>{record.source}</pre>
            ) : (
              <DatasetView
                key={pane + record.run_id}
                datasets={record.datasets || {}}
                queries={record.queries || {}}
                pane={pane}
              />
            )}
          </div>
          {pane === "Chart" && record.summary && <p className="summary">{record.summary}</p>}
        </>
      )}
      {record.events?.length > 0 && (
        <div className="activity">
          <button
            className="activity-toggle"
            aria-expanded={log || isRunning(record.status)}
            onClick={() => setLog(!log)}
          >
            <Icon name="activity" />
            Run activity <small>{record.events.length}</small>
            <Icon name="chevron" size={15} />
          </button>
          {(log || isRunning(record.status)) && (
            <ol>
              {record.events.map((e, i) => (
                <li key={i}>
                  <strong>{e.actor}</strong>
                  <span>
                    {e.tool}
                    {e.tool && e.outcome ? " · " : ""}
                    {clean(e.outcome)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
function App() {
  const [saved, setSaved] = useState([]);
  const [thread, setThread] = useState(
    () => params.get("thread") || localStorage.getItem("atlas-thread") || uid(),
  );
  const [selected, setSelected] = useState(() => params.get("run") || "");
  const [runs, setRuns] = useState([]);
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const formRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(null),
    generation = useRef(0);
  const submittedRun = useRef(null);
  const revision = () => setRefresh((v) => v + 1);
  useEffect(() => {
    json("/examples/index.json")
      .then((v) => setSaved(Array.isArray(v) ? v : []))
      .catch(() => {});
  }, []);
  useEffect(() => {
    let alive = true;
    localStorage.setItem("atlas-thread", thread);
    async function load() {
      let list = [];
      try {
        const data = await json(
          "/api/threads/" + encodeURIComponent(thread) + "/runs",
        );
        list = Array.isArray(data) ? data : data.runs || [];
      } catch (e) {
        if (alive && !saved.some((s) => s.thread_id === thread))
          setError(e.message);
      }
      if (!alive) return;
      if (!list.length)
        list = saved
          .filter((s) => s.thread_id === thread)
          .map((s) => ({
            ...s,
            question: s.question || s.title,
            status: "succeeded",
          }));
      setRuns(list);
      setBusy(list.some((r) => isRunning(r.status)));
      if (!selected && list.length) {
        const latest = list.at(-1);
        setSelected(latest.status === "failed" && latest.parent_run_id
          ? latest.parent_run_id : latest.run_id);
      }
    }
    load();
    const timer = busy ? setInterval(load, 1200) : null;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [thread, selected, refresh, busy, saved]);
  useEffect(() => {
    position(thread, selected);
    if (!selected) {
      setRecord(null);
      setOffline(false);
      return;
    }
    let alive = true,
      poll;
    const id = encodeURIComponent(selected);
    async function load() {
      let r,
        cache = false;
      try {
        r = await json("/api/runs/" + id);
      } catch (e) {
        try {
          r = await json("/examples/" + id + ".json");
          cache = true;
        } catch {
          if (alive) setError(e.message);
          return;
        }
      }
      if (!alive) return;
      if (r.run_id === submittedRun.current && !isRunning(r.status)) {
        submittedRun.current = null;
        if (r.status === "failed" && r.parent_run_id) {
          setSelected(r.parent_run_id);
          revision();
          return;
        }
      }
      setRecord(r);
      setOffline(cache);
      if (cache) setError("");
      if (isRunning(r.status)) {
        poll = setTimeout(load, 700);
      } else revision();
    }
    setRecord(null);
    load();
    return () => {
      alive = false;
      clearTimeout(poll);
    };
  }, [selected, thread]);
  function choose(t, id = "") {
    generation.current++;
    request.current = null;
    submittedRun.current = null;
    setThread(t);
    setSelected(id);
    setRecord(null);
    setRuns([]);
    setDraft("");
    setOffline(false);
    setBusy(false);
    setGallery(false);
    setHistoryOpen(false);
    setError("");
    if (thread === t && selected === id) revision();
  }
  function newSession() {
    choose(uid());
    setTimeout(() => formRef.current?.focus(), 60);
  }
  async function submit(question, retryViewOf) {
    if (!question || sending || busy || offline) return;
    const gen = generation.current;
    if (request.current?.question !== question || request.current?.retry_view_of !== retryViewOf)
      request.current = { question, request_id: uid(), retry_view_of: retryViewOf };
    setSending(true);
    setError("");
    try {
      const { run_id } = await json(
        "/api/threads/" + encodeURIComponent(thread) + "/runs",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request.current),
        },
      );
      if (gen !== generation.current) return;
      request.current = null;
      submittedRun.current = run_id;
      if (!retryViewOf) setDraft("");
      setSelected(run_id);
      setBusy(true);
      revision();
    } catch (e) {
      if (gen === generation.current) setError(e.message);
    } finally {
      setSending(false);
    }
  }
  function inspectRun(id) {
    submittedRun.current = null;
    setSelected(id);
    setError("");
    setHistoryOpen(false);
  }
  const latest = runs.at(-1);
  const historyRows = runs.map((r) => (
    <button
      key={r.run_id}
      className={"history-row " + (r.run_id === selected ? "active" : "")}
      onClick={() => inspectRun(r.run_id)}
    >
      <span>
        <strong title={r.question}>{r.question || r.title}</strong>
        {r.status !== "succeeded" && <small>{statusName(r.status)}</small>}
      </span>
    </button>
  ));
  return (
    <>
      <header>
        <a
          className="brand"
          href="./"
          onClick={(e) => {
            e.preventDefault();
            newSession();
          }}
          aria-label="Atlas home"
        >
          <svg width="31" height="31" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="#224c46" />
            <path
              d="M6 24 14 7h4l8 17h-4l-2-4H12l-2 4zm7-7h6l-3-7z"
              fill="#fcfaf3"
            />
          </svg>
          <span>Citation Atlas</span>
        </a>
        <div className="header-actions">
          {saved.length > 0 && (
            <button
              aria-expanded={gallery}
              onClick={() => setGallery(!gallery)}
            >
              <Icon name="library" size={16} />
              Saved examples
            </button>
          )}
          <button onClick={newSession}>
            <Icon name="plus" size={16} />
            New session
          </button>
        </div>
      </header>
      {gallery && (
        <nav className="gallery" aria-label="Saved examples">
          {saved.map((s) => (
            <button
              key={s.run_id}
              onClick={() => {
                if (s.run_id === selected) {
                  setGallery(false);
                  return;
                }
                choose(s.thread_id, s.run_id);
              }}
            >
              {s.title || s.question}
              <Icon name="arrow" size={15} />
            </button>
          ))}
        </nav>
      )}
      <div className={selected ? "layout" : "layout landing"}>
        {selected && <aside>
          <div className="data-scope">
            <h2>Nanjing University</h2>
            <p>Human–Computer Interaction</p>
            <span className="data-meta">
              OpenAlex <b>·</b> 2018–2023
            </span>
            <div className="coverage">
              {sample.seed_count} papers <b>·</b> {sample.context_count} shared
              references
            </div>
          </div>
          <div className="history">
            <div className="history-head">
              <span>Questions in this session</span>
            </div>
            {historyRows.length ? (
              historyRows
            ) : (
              <p className="muted">Your analyses will appear here.</p>
            )}
          </div>
        </aside>}
        <main className="workspace">
          {selected && runs.length > 0 && <button
            className="mobile-history"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            Session history ({runs.length}) <Icon name="chevron" size={15} />
          </button>}
          {historyOpen && (
            <div className="mobile-list">
              {historyRows.length ? historyRows : "No runs yet."}
            </div>
          )}
          {latest?.status === "failed" && latest.parent_run_id === selected && (
            <p className="saved-info" role="status">
              The follow-up failed.{" "}
              <button onClick={() => inspectRun(latest.run_id)}>View failed run</button>
            </p>
          )}
          {selected ? (
            <Result
              key={selected}
              record={record}
              onRetry={offline ? undefined : () => submit(record.question, record.run_id)}
              retryDisabled={sending || busy}
            />
          ) : (
            <div className="collection">
              <h1>Nanjing University HCI papers</h1>
              <p>OpenAlex, 2018–2023 · {sample.seed_count} papers · {sample.context_count} shared references</p>
            </div>
          )}
          {error && (
            <p role="alert" className="error system-error">
              {error}
            </p>
          )}
          {offline ? (
            <div className="saved-info">
              You are viewing a saved run.{" "}
              <button onClick={newSession}>
                Start a live session <Icon name="arrow" size={14} />
              </button>
            </div>
          ) : (
            <form className="composer" onSubmit={(e) => {
              e.preventDefault();
              submit(draft.trim());
            }}>
              <label className="sr-only" htmlFor="question">{record ? "Follow-up question" : "Your question"}</label>
              <textarea
                id="question"
                rows="2"
                ref={formRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  record
                    ? "Ask a follow-up or change this view…"
                    : "Ask about these papers or their citations…"
                }
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter")
                    e.currentTarget.form.requestSubmit();
                }}
              />
              <div className="composer-foot">
                {record && selected !== runs.filter((r) => r.status === "succeeded").at(-1)?.run_id && runs.some((r) => r.status === "succeeded") && (
                  <span>Follow-ups use the latest completed result.</span>
                )}
                <button
                  type="submit"
                  disabled={!draft.trim() || sending || busy}
                >
                  {busy ? "Running…" : "Run analysis"}
                  <Icon name="arrow" size={16} />
                </button>
              </div>
            </form>
          )}
        </main>
      </div>
    </>
  );
}
createRoot(document.getElementById("app")).render(<App />);
