import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { mountView } from "./render.js";
import "./style.css";
import CollectionBrowser from "./CollectionBrowser";
import ModelSettings from "./ModelSettings";
import nju from "../../data/manifest.json";
import vis from "../../data/ieee-vis/manifest.json";

const collections = {
  vis: { title: "IEEE VIS research papers", subtitle: "InfoVis, SciVis and VAST", period: "VisPubData + OpenAlex · 2013–2020", sample: vis },
  nju: { title: "Nanjing University HCI papers", subtitle: "Human–Computer Interaction", period: "OpenAlex · 2018–2023", sample: nju },
};
function recordCollection(r) {
  return r?.collection || (r?.dataset_version?.startsWith("Nanjing University") ? "nju" : undefined);
}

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
function position(thread, run, collection) {
  const url = new URL(location.href);
  url.searchParams.set("thread", thread);
  url.searchParams.set("collection", collection);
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
    send: <path d="M10 16V4m-5.5 5.5L10 4l5.5 5.5" />,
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
  const chartFailed = record.status === "failed" && Boolean(record.data_run_id) && Object.keys(record.datasets || {}).length > 0;
  const available = record.status === "succeeded" ? Object.keys(panes) : [];
  if (record.status === "failed" || (isRunning(record.status) && record.data_run_id)) {
    if (Object.keys(record.datasets || {}).length) available.push("Data");
    if (Object.keys(record.queries || {}).length) available.push("Query");
  }
  const pane = available.includes(selectedPane) ? selectedPane : available[0];
  return (
    <section className="result">
      {record.status !== "succeeded" && (
        <p role="status" className={"status " + record.status}>{chartFailed ? "Data ready · Chart unavailable" : statusName(record.status)}</p>
      )}
      <h1>{record.title || record.question}</h1>
      {record.status === "failed" && (
        <>
          <p className="error" role="alert">{clean(record.error || "This run did not complete.")}</p>
          {onRetry && (
            <button className="retry-chart" disabled={retryDisabled} onClick={onRetry}>
              {record.data_run_id && Object.keys(record.datasets || {}).length && record.delegation ? "Retry chart" : "Retry analysis"}
            </button>
          )}
        </>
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
  const [chosen, setChosen] = useState(() => params.get("collection") === "nju" ? "nju" : "vis");
  const [saved, setSaved] = useState([]);
  const [thread, setThread] = useState(
    () => params.get("thread") || localStorage.getItem("atlas-thread-v2") || uid(),
  );
  const [selected, setSelected] = useState(() => params.get("run") || "");
  const [runs, setRuns] = useState([]);
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [gallery, setGallery] = useState(() => window.innerWidth > 750);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const formRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(null),
    generation = useRef(0);
  const submittedRun = useRef(null);
  const collection = recordCollection(record) || recordCollection(runs[0]) || chosen;
  const info = collections[collection];
  const paperCount = info.sample.seed_count.toLocaleString("en-US");
  const edgeCount = info.sample.edge_count.toLocaleString("en-US");
  const galleryItems = saved.filter(s => s.collection === collection);
  const revision = () => setRefresh((v) => v + 1);
  useEffect(() => {
    json("/examples/index.json")
      .then((v) => setSaved(Array.isArray(v) ? v : []))
      .catch(() => {});
  }, []);
  useEffect(() => {
    let alive = true;
    localStorage.setItem("atlas-thread-v2", thread);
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
    position(thread, selected, collection);
  }, [thread, selected, collection]);
  useEffect(() => {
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
      if (recordCollection(r)) setChosen(recordCollection(r));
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
  function choose(t, id = "", nextCollection = collection) {
    setChosen(nextCollection);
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
    setGallery(window.innerWidth > 750);
    setHistoryOpen(false);
    setError("");
    if (thread === t && selected === id) revision();
  }
  function newSession() {
    choose(uid());
    setTimeout(() => formRef.current?.focus(), 60);
  }
  async function submit(question, retryOf) {
    if (!question || sending || busy || offline) return;
    const gen = generation.current;
    if (request.current?.question !== question || request.current?.retry_of !== retryOf)
      request.current = { question, request_id: uid(), retry_of: retryOf, collection };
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
      if (!retryOf) setDraft("");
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
  const latestResult = runs.filter((r) => r.status === "succeeded").at(-1);
  const showFollowupContext = record && latestResult && latestResult.run_id !== selected;
  const sendLabel = busy ? "Running…" : sending ? "Sending…" : "Run analysis";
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
      <header className="appbar">
        <a
          className="brand"
          href="./"
          onClick={(e) => {
            e.preventDefault();
            newSession();
          }}
          aria-label="Atlas home"
        >
          <span>Citation Atlas</span>
        </a>
        <div className="header-actions">
          {!offline && <ModelSettings request={json} />}
          <button onClick={newSession}>
            <Icon name="plus" size={16} />
            New session
          </button>
        </div>
      </header>
      <div className="layout">
        <aside>
          <div className="data-scope">
            <label className="collection-choice">Collection
              <select value={collection} onChange={e => choose(uid(), "", e.target.value)}>
                <option value="vis">IEEE VIS</option><option value="nju">NJU HCI</option>
              </select>
            </label>
            <div className="collection-meta">
              <span>{info.period.split(" · ")[0]} · <time>{info.period.split(" · ")[1]}</time></span>
              <dl><dt>Research papers</dt><dd>{paperCount}</dd><dt>Citation links</dt><dd>{edgeCount}</dd></dl>
            </div>
          </div>
          {galleryItems.length > 0 && <section className="saved-views">
            <button className="side-heading" onClick={() => setGallery(!gallery)} aria-expanded={gallery}>
              Saved examples <span aria-hidden="true">{gallery ? "▾" : "▸"}</span>
            </button>
            {gallery && <nav className="gallery" aria-label="Saved examples">
              {galleryItems.map(s => <button key={s.run_id} aria-current={s.run_id === selected ? "page" : undefined}
                onClick={() => choose(s.thread_id,s.run_id,s.collection)}>{s.title || s.question}</button>)}
            </nav>}
          </section>}
          {historyRows.length > 0 && <div className="history">
            <h2 className="side-heading">Session history</h2>{historyRows}
          </div>}
        </aside>
        <main className="workspace">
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
                rows="1"
                ref={formRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={record ? "Ask a follow-up…" : "Ask about these papers…"}
                enterKeyHint="send"
                aria-describedby={showFollowupContext ? "followup-context" : undefined}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                  e.preventDefault();
                  if (!e.repeat) e.currentTarget.form.requestSubmit();
                }}
              />
              <div className="composer-foot">
                <div className="composer-meta">
                  {showFollowupContext && <span id="followup-context">Follow-ups use the latest completed result.</span>}
                  <span role="status">{busy ? "Running analysis…" : sending ? sendLabel : ""}</span>
                  {!busy && !sending && !showFollowupContext && (
                    <span className="composer-shortcut">Shift + Enter for a new line</span>
                  )}
                </div>
                <button type="submit" aria-label={sendLabel} title={sendLabel}
                  disabled={!draft.trim() || sending || busy}>
                  <Icon name="send" size={20} />
                </button>
              </div>
            </form>
          )}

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
            <CollectionBrowser key={collection} collection={collection} title={info.title} />
          )}
          {error && (
            <p role="alert" className="error system-error">
              {error}
            </p>
          )}
        </main>
      </div>
    </>
  );
}
createRoot(document.getElementById("app")).render(<App />);
