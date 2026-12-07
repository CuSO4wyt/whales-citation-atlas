import React, { useEffect, useState } from "react";
import { csvParse } from "d3";
import visPapers from "../../data/ieee-vis/works.csv?url";
import njuPapers from "../../data/works.csv?url";

const trackColors = {InfoVis: "#477aa6", SciVis: "#ae6a3c", VAST: "#588773", HCI: "#477aa6"};
const PAGE_SIZE = 7;

export default function CollectionBrowser({ collection, title }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [year, setYear] = useState("");
  const [track, setTrack] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(collection === "vis" ? visPapers : njuPapers, {signal: controller.signal})
      .then(response => {
        if (!response.ok) throw Error("Could not load the paper index.");
        return response.text();
      })
      .then(text => setRows(csvParse(text).filter(d => d.is_seed === "1")
        .sort((a,b) => b.year.localeCompare(a.year) || a.title.localeCompare(b.title))))
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [collection]);
  if (error) return <p role="alert">{error}</p>;
  if (!rows) return <p role="status">Loading papers…</p>;
  const tracks = collection === "vis" ? ["InfoVis", "SciVis", "VAST"] : ["HCI"];
  const years = Array.from(new Set(rows.map(r => r.year))).sort();
  const counts = Object.fromEntries(years.map(y => [y,Object.fromEntries(tracks.map(t => [t,0]))]));
  for (const row of rows) counts[row.year][row.track || "HCI"]++;
  const visible = track ? [track] : tracks;
  const total = y => visible.reduce((n,t) => n + counts[y][t], 0);
  const peak = Math.max(...years.map(total));
  const step = peak > 80 ? 40 : peak > 40 ? 20 : peak > 20 ? 10 : 5;
  const max = Math.ceil(peak/step)*step;
  const filtered = rows.filter(r => (!track || r.track === track) && (!year || r.year === year) &&
    (!search.trim() || r.title.toLowerCase().includes(search.trim().toLowerCase())));
  const first = page * PAGE_SIZE;
  function chooseYear(y) { setYear(year === y ? "" : y); setPage(0); }
  return <section className="collection-browser">
    <h1>{title}</h1>
    <section className="year-section" aria-label="Publication counts">
      <div className="view-heading"><h2>Publications by year</h2>
        <div className="legend">{visible.map(t => <span key={t}><i style={{background:trackColors[t]}} />{t}</span>)}</div>
      </div>
      <div className="year-plot">
        {Array.from({length:max/step+1},(_,i) => i*step).map(v =>
          <div className="grid-line" key={v} style={{bottom:(100*v/max)+"%"}}><span>{v}</span></div>)}
        <div className="year-columns">{years.map(y =>
          <button type="button" key={y} onClick={() => chooseYear(y)} aria-pressed={year===y}
            aria-label={y+", "+total(y)+" papers"} title={y+" · "+visible.map(t => t+" "+counts[y][t]).join(", ")}
            className={"year-column"+(year && year !== y ? " dim" : "")}>
            <span className="stack" style={{height:(100*total(y)/max)+"%"}}>
              {visible.map(t => <i key={t} style={{flexGrow:counts[y][t],background:trackColors[t]}} />)}
            </span><span className="year-tick">{y}</span>
          </button>
        )}</div>
      </div>
    </section>
    <div className="index-toolbar">
      <h2>Paper index</h2>
      {year && <button className="clear-year" onClick={() => chooseYear(year)} aria-label={"Clear year "+year}>{year} ×</button>}
      <div className="index-filters">
        {collection==="vis" && <select aria-label="Conference track" value={track} onChange={e=>{setTrack(e.target.value);setPage(0);}}>
          <option value="">All tracks</option>{tracks.map(t=><option key={t}>{t}</option>)}</select>}
        <input type="search" aria-label="Find a paper by title" placeholder="Find a title…" value={search}
          onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
      </div>
    </div>
    <table className="paper-table"><thead><tr><th>Paper</th><th>Year</th><th>{collection==="vis" ? "Track" : "Topic"}</th></tr></thead>
      <tbody>{filtered.slice(first, first+PAGE_SIZE).map(r=><tr key={r.id}>
        <td><a href={(collection==="vis"?"https://doi.org/":"https://openalex.org/")+r.id} target="_blank" rel="noreferrer">{r.title}</a></td>
        <td>{r.year}</td><td>{r.track || r.topic}</td></tr>)}</tbody>
    </table>
    <div className="index-pages"><span>{filtered.length ? (first+1)+"–"+Math.min(first+PAGE_SIZE,filtered.length)+" of "+filtered.length.toLocaleString("en-US")+" papers" : "No matching papers"}</span>
      <button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      <button disabled={first+PAGE_SIZE>=filtered.length} onClick={()=>setPage(page+1)}>Next</button></div>
  </section>;
}
