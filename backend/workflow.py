"""LangGraph owns the boundaries between planning, SQL, generation and browser validation."""
import subprocess
from typing import TypedDict

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph

from . import agents, counts, data, info_views
from .contracts import SelectionReadout


class AnalysisState(TypedDict, total=False):
    plan: dict
    results: dict
    binding: dict | None
    draft: dict | None
    receipt: dict
    error: str
    attempts: int
    looked_up: bool
    result: dict


class AnalysisRun:
    def __init__(self, record, old, db, preview_url, save, retry_view, saved_plan):
        self.record, self.old, self.db = record, old, db
        self.preview_url, self.save = preview_url, save
        self.retry_view, self.saved_plan = retry_view, saved_plan
        self.model = agents.RunModels(record, old, db, save, retry_view is not None)
        previous = {}
        if old:
            previous = {k: old.get(k) for k in ("question", "title", "summary", "scope", "queries")}
            previous["result_columns"] = old.get("columns", {})
        self.context = {"question": record["question"], "previous": previous,
                        "catalog": data.catalog(data.collection_for(record))}

    def coordinate(self, state):
        if self.retry_view:
            plan = self.retry_view["delegation"]
        elif self.saved_plan:
            plan = self.saved_plan
            self.model.log("Coordinator", "reuse", "Resuming with the original analysis plan.")
        else:
            plan = agents.plan_request(self.model.call, self.model.log, self.context, self.model.reject)
            self.model.accept()
        self.record["delegation"] = plan
        return {"plan": plan}

    def reuse_rows(self, state):
        previous = self.retry_view or self.old
        results = {k: previous[k] for k in ("datasets", "queries", "columns", "scope", "data_run_id")}
        self.record.update(results)
        self.model.log("Host", "reuse", "Reused query results from " + results["data_run_id"])
        return {"results": results}

    def query(self, state):
        plan = state["plan"]
        component = plan.get("view_layout") if plan.get("view_layout") in info_views.CHANNELS else None
        readout = plan.get("readout")
        self.model.log(
            "Analyst",
            "catalog",
            "Read works, citations, field definitions and sampling boundary.",
        )
        task = {**self.context, "task": plan["analysis_task"], "view_needs": plan["view_task"]}
        count_fields = plan.get("counts", {})
        task["requested_counts"] = count_fields
        analyst_prompt = agents.ANALYST + " Use the exact tables, column aliases and units in requested_counts. For papers after a one-to-many join, count DISTINCT work identifiers."
        if readout:
            task["required_readout"] = readout
            analyst_prompt += " Name the SQL result table and readable columns exactly as required_readout specifies."
        if component:
            analyst_prompt += "\nFor a standard display, include its binding under display alongside queries and scope. For a custom chart omit display. " + info_views.GUIDE
            task["requested_component"] = component
            if component == "histogram":
                task["histogram_bins"] = plan.get("histogram_bins", {})
                analyst_prompt += " Use SQL aliases bin_start, bin_end, frequency for the three channels. Return numeric half-open interval boundaries [bin_start, bin_end), including for integer data: width 2 starting at 0 has bounds 0 and 2, then 2 and 4. Bind lower to bin_start, upper to bin_end and value to frequency in display.channels. Materialize a row with count zero for every empty bin from the requested start through the last bin. Include the requested first bin even if all observed values fall later. Use a recursive CTE and a left join if needed."
        for attempt in range(3):
            action = None
            try:
                action = self.model.call("Analyst", analyst_prompt, task)
                queries = action["queries"]
                if not isinstance(queries, dict) or not 1 <= len(queries) <= 5:
                    raise ValueError("Return one to five named SQL queries.")
                datasets, columns = {}, {}
                for name, sql in queries.items():
                    result = data.execute(self.db, sql)
                    datasets[name] = result["rows"]
                    columns[name] = result["columns"]
                    self.model.log("Analyst", "query", f"{name} · {len(result['rows'])} rows")
                display = action.get("display")
                if readout and len(queries) == 1 and readout["table"] not in queries:
                    original, = queries
                    table = readout["table"]
                    if set(readout["columns"]).issubset(columns[original]):
                        queries = {table: queries[original]}
                        datasets, columns = {table: datasets[original]}, {table: columns[original]}
                        if isinstance(display, dict) and display.get("table") == original:
                            display = {**display, "table": table}
                for table, fields in count_fields.items():
                    if table not in queries:
                        raise ValueError("Return the planned count table: " + table)
                    counts.verify(self.db, queries[table], fields, {"rows": datasets[table], "columns": columns[table]}, data.execute)
                agents.validate_readout(readout, columns)
                if component == "histogram":
                    hist_channels = {"lower": "bin_start", "upper": "bin_end", "value": "frequency"}
                    tables = [name for name, fields in columns.items() if set(hist_channels.values()) <= set(fields)]
                    if len(tables) != 1:
                        raise ValueError("Return one histogram result with numeric bin_start, exclusive bin_end and frequency.")
                    table = tables[0]
                    contract = {"component": "histogram", "table": table, "channels": hist_channels,
                                "title": "Histogram", "labels": {field: field for field in hist_channels.values()}}
                    info_views.bind_view(contract, datasets, columns)
                    info_views.check_bins(contract, datasets, plan.get("histogram_bins"))
                    if isinstance(display, dict):
                        display = {**display, "component": "histogram", "channels": hist_channels, "table": table}
                results = dict(
                    datasets=datasets,
                    queries=queries,
                    columns=columns,
                    scope=action.get("scope", ""),
                    data_run_id=self.record["run_id"],
                )
                self.model.accept()
                self.record.update(results)
                self.save(self.record)
                return {"results": results, "binding": display}
            except (ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as exc:
                self.model.reject()
                self.model.log("Analyst", "query", str(exc))
                if attempt == 2:
                    raise
                task.update(previous_attempt=action, error=str(exc))


    def lookup(self, terms):
        hits = agents.library_search(terms)
        self.model.log("View agent", "search_docs", terms + " → " + (", ".join(h["API"] for h in hits) or "no matches"))
        return hits

    def candidate(self, state):
        """Start with the analyst's binding or a saved draft before buying a view call."""
        plan, results = state["plan"], state["results"]
        component = plan.get("view_layout") in info_views.CHANNELS
        attempts = state.get("attempts", 0)
        error = state.get("error", "")
        previous = state.get("draft") or {}
        if not error and not attempts:
            if component and isinstance(state.get("binding"), dict):
                return {"draft": state["binding"], "receipt": {}}
            if self.retry_view:
                previous = self.retry_view.get("unpublished_view") or {}
                if previous.get("interaction_check"):
                    self.model.log("Host", "replay_view", "Checking the saved chart against its original query results.")
                    return {"draft": previous, "receipt": {}}
        if error:
            self.model.log("View agent", "retry", "Revising the chart using the saved rows and preview feedback.")
        task = {**self.context, "task": plan["view_task"],
                "source_of_previous_view": self.old.get("source", "") if self.old else "",
                "selection": results["scope"], "queries": results["queries"],
                "results": agents.profile(results["datasets"], results["columns"]),
                "required_readout": plan.get("readout")}
        if component:
            prompt = info_views.GUIDE
            task["requested_component"] = plan["view_layout"]
        else:
            prompt = agents.VIEW + "\n" + agents.CUSTOM_TOOLS
            task["installed_library_apis"] = self.lookup(plan.get("docs_query") or plan["view_task"])
            task["lookup_available"] = not self.retry_view and not state.get("looked_up")
        if self.retry_view:
            task["previous_chart_error"] = self.retry_view.get("error") or "No chart was published."
            task["repair_task"] = ("Use the saved data. Return JavaScript for custom graphics, or a metric binding "
                                   "for a single number in an older run. SQL belongs in the query step.")
            if not component and not plan.get("readout"):
                prompt += "\n" + info_views.GUIDE
        if previous:
            task["previous_attempt"] = previous
        if error:
            task["error"] = error
        diagnostic = error or task.get("previous_chart_error")
        if diagnostic and (context := agents.library_error_context(diagnostic)):
            task["error_in_installed_library"] = context

        looked_up = state.get("looked_up", False)
        try:
            reply = self.model.call("View agent", prompt, task)
            if "lookup" in reply and task.get("lookup_available"):
                terms = reply["lookup"]
                if not isinstance(terms, str) or not terms.strip():
                    raise ValueError("Give search terms for installed library APIs.")
                looked_up = True
                task.update(additional_library_apis=self.lookup(terms), lookup_available=False)
                reply = self.model.call("View agent", prompt, task)
            if "edits" in reply:
                reply = agents.apply_view_edits(reply, previous)
            return {"draft": reply, "receipt": self.model.draft_receipt(), "attempts": attempts + 1,
                    "error": "", "looked_up": looked_up}
        except (KeyError, ValueError) as exc:
            self.model.reject()
            self.model.log("View agent", "validate_view", str(exc))
            if attempts + 1 >= self.view_limit:
                raise
            return {"draft": previous, "receipt": {}, "attempts": attempts + 1,
                    "error": str(exc), "looked_up": looked_up}

    @property
    def view_limit(self):
        return 1 if self.retry_view else 3

    def validate(self, state):
        plan, draft, results = state["plan"], state["draft"], state["results"]
        datasets = results["datasets"]
        readout = plan.get("readout")
        self.model.restore_draft(state.get("receipt", {}), draft)
        try:
            layout = plan.get("view_layout")
            if layout in info_views.CHANNELS or (self.retry_view and not readout and "component" in draft):
                spec = info_views.bind_view(draft, datasets, results["columns"],
                                            layout if layout in info_views.CHANNELS else None)
                layout = spec["component"]
                if layout == "histogram":
                    info_views.check_bins(spec, datasets, plan.get("histogram_bins"))
                if readout:
                    required = SelectionReadout.model_validate(readout)
                    if spec["table"] != required.table:
                        raise ValueError(f"The selection must use the planned table {required.table}.")
                    required.check_columns({spec["table"]: spec["labels"].keys()})
                check = None
                if datasets[spec["table"]]:
                    check = ({"action": "metric", "table": spec["table"], "column": spec["channels"]["value"]}
                             if layout == "metric" else {"action": "select_rows", "table": spec["table"]})
                output = {"source": info_views.render_source(spec), "title": spec["title"], "summary": "", "display": spec}
            else:
                if not all(isinstance(draft.get(k), str) and draft[k].strip() for k in ("title", "summary")):
                    raise ValueError("Supply a nonempty title and summary for the view.")
                code = draft.get("source")
                if not isinstance(code, str) or not 20 < len(code) < 65000:
                    raise ValueError("Expected a bounded JavaScript render function.")
                if code.strip() in results["queries"].values():
                    raise ValueError("The view contains SQL. Return a display binding or JavaScript.")
                check = None
                if any(datasets.values()):
                    check = ({"action": "select_rows"} if readout and datasets[readout["table"]]
                             else draft.get("interaction_check"))
                    if not isinstance(check, dict) or (check.get("action") != "select_rows" and
                            not all(isinstance(check.get(k), str) and check[k].strip() for k in ("action", "table"))):
                        raise ValueError("Supply the action and SQL table to verify.")
                    check = {k: check[k] for k in ("action", "table", "where", "column", "columns") if k in check}
                layout = "custom"
                output = {k: draft[k] for k in ("source", "title", "summary")}
            diagnostic = agents.preview_view(output["source"], datasets, self.preview_url, check, layout, readout=readout)
            self.model.log("Host", "preview", diagnostic)
            if check:
                output["interaction_check"] = check
            self.model.accept(draft)
            return {"result": output, "error": ""}
        except (KeyError, ValueError, subprocess.TimeoutExpired) as exc:
            self.model.reject()
            if isinstance(draft.get("source"), str) and len(draft["source"]) < 65000:
                self.record["unpublished_view"] = {k: draft[k] for k in ("source", "title", "summary", "interaction_check") if k in draft}
            self.model.log("View agent", "validate_view", str(exc))
            if state.get("attempts", 0) >= self.view_limit:
                raise
            return {"error": str(exc)}

    def run(self, *, resume=False):
        graph = StateGraph(AnalysisState)
        graph.add_node("coordinate", self.coordinate)
        graph.add_node("query", self.query)
        graph.add_node("reuse_rows", self.reuse_rows)
        graph.add_node("candidate", self.candidate)
        graph.add_node("validate", self.validate)
        graph.add_edge(START, "coordinate")
        graph.add_conditional_edges("coordinate", lambda s:
            "reuse_rows" if self.retry_view or s["plan"]["data"] == "reuse" else "query",
            ["reuse_rows", "query"])
        graph.add_edge("query", "candidate")
        graph.add_edge("reuse_rows", "candidate")
        graph.add_conditional_edges("candidate", lambda s: "candidate" if s.get("error") else "validate",
                                    ["candidate", "validate"])
        graph.add_conditional_edges("validate", lambda s: "candidate" if s.get("error") else END,
                                    ["candidate", END])
        config = {"configurable": {"thread_id": self.record["run_id"]}}
        with SqliteSaver.from_conn_string(str(self.db.parent / "checkpoints.sqlite")) as saver:
            app = graph.compile(checkpointer=saver)
            initial = {"attempts": 0, "error": ""}
            if resume:
                snapshot = app.get_state(config)
                if snapshot.created_at:
                    self.record.update(snapshot.values.get("results", {}))
                    if "plan" in snapshot.values:
                        self.record["delegation"] = snapshot.values["plan"]
                    if snapshot.next:
                        self.model.log("Host", "resume", "Resuming at " + ", ".join(snapshot.next))
                    initial = None
            state = app.invoke(initial, config, durability="sync")
            self.record.update(state["results"], **state["result"])
            self.record.pop("unpublished_view", None)
            self.save(self.record)
