"""Local HTTP API. Run with python3 -m backend.server after building web/."""

import argparse
import json
import os
import re
import threading
import uuid
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import agents, data, model_api

NAME = r"[a-zA-Z0-9_-]{1,80}"


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class Store:
    def __init__(self, folder):
        self.folder = folder
        folder.mkdir(exist_ok=True, parents=True)
        self.lock = threading.RLock()
        self.rows = {}
        for location in (data.ROOT / "examples" / "runs", folder):
            for p in location.glob("*.json"):
                row = json.loads(p.read_text())
                if row.get("status") in ("running", "queued") and not row.get("checkpointed"):
                    row.update(
                        status="failed", error="Server stopped before publication."
                    )
                    self.save(row)
                else:
                    self.rows[row["run_id"]] = row

    def save(self, row):
        with self.lock:
            path = self.folder / (row["run_id"] + ".json")
            tmp = path.with_suffix(".tmp")
            raw = json.dumps(row, ensure_ascii=False, allow_nan=False)
            tmp.write_text(raw)
            os.replace(tmp, path)
            self.rows[row["run_id"]] = json.loads(raw)

    def list(self, thread):
        with self.lock:
            return sorted(
                (r for r in self.rows.values() if r["thread_id"] == thread),
                key=lambda r: r["created_at"],
            )

    def submit(self, thread, question, request_id, databases, preview_url, retry_view_of=None, collection=None, retry_of=None):
        with self.lock:
            rows = self.list(thread)
            existing = data.collection_for(rows[0]) if rows else None
            if existing and collection and existing != collection:
                raise ValueError("Start a new session to switch collections.")
            collection = existing or collection or "vis"
            if collection not in databases:
                raise ValueError("Unknown paper collection.")
            for row in rows:
                if row.get("request_id") == request_id:
                    return row["run_id"]
            if any(r["status"] in ("queued", "running") for r in rows):
                raise BlockingIOError(
                    "A request is already running in this conversation."
                )
            if (
                sum(r["status"] in ("queued", "running") for r in self.rows.values())
                >= 4
            ):
                raise BlockingIOError(
                    "Four requests are running. Try again when one finishes."
                )
            old = next((r for r in reversed(rows) if r["status"] == "succeeded"), None)
            retry = None
            chart_retry = None
            if retry_of is not None or retry_view_of is not None:
                if retry_of is not None and retry_view_of is not None:
                    raise ValueError("Specify a single run to retry.")
                retry = self.rows.get(retry_of if retry_of is not None else retry_view_of)
                if not retry or retry["thread_id"] != thread or retry["status"] != "failed":
                    raise ValueError("Choose a failed run from this session.")
                if question != retry["question"]:
                    raise ValueError("A retry must keep the original question.")
                old = self.rows.get(retry.get("parent_run_id"))
                if retry.get("datasets") and retry.get("delegation") and retry.get("data_run_id"):
                    chart_retry = retry
                elif retry_view_of is not None:
                    raise ValueError("Choose a failed chart with completed query results.")
            rid = uuid.uuid4().hex[:16]
            row = dict(
                run_id=rid,
                thread_id=thread,
                request_id=request_id,
                parent_run_id=old["run_id"] if old else None,
                created_at=now(),
                collection=collection,
                dataset_version=data.catalog(collection)["version"],
                question=question,
                title="",
                summary="",
                events=[],
                datasets={},
                queries={},
                source="",
                status="queued",
                checkpointed=True,
                error=None,
            )
            if retry:
                row["retry_of"] = retry["run_id"]
            if chart_retry:
                row.update(retry_view_of=chart_retry["run_id"], dataset_version=chart_retry["dataset_version"])
            self.save(row)

            self.start(row, databases, preview_url)
            return rid

    def resume_interrupted(self, databases, preview_url):
        with self.lock:
            for row in list(self.rows.values()):
                if row.get("checkpointed") and row["status"] in ("running", "queued"):
                    self.start(row, databases, preview_url, resume=True)

    def start(self, row, databases, preview_url, *, resume=False):
        retry = self.rows.get(row.get("retry_of"))
        chart_retry = retry if row.get("retry_view_of") else None
        saved_plan = None
        if retry and not chart_retry and retry.get("dataset_version") == row["dataset_version"]:
            saved_plan = retry.get("delegation")
        old = self.rows.get(row.get("parent_run_id"))
        db = databases[data.collection_for(row)]

        def process():
            row["status"] = "running"
            self.save(row)
            try:
                agents.run_job(row, old, db, preview_url, self.save, retry_view=chart_retry,
                               saved_plan=saved_plan, resume=resume)
                row["status"] = "succeeded"
            except Exception as exc:
                row.update(status="failed", error=str(exc)[:1100])
            row["finished_at"] = now()
            self.save(row)

        threading.Thread(target=process, daemon=True).start()


class Handler(SimpleHTTPRequestHandler):
    def result(self, status, value):
        body = json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def model_settings(self, changes=None):
        if not re.fullmatch(r"(?:localhost|127\.0\.0\.1)(?::[0-9]+)?", self.headers.get("Host", "")):
            return self.result(403, {"error": "Open Model API settings in the local workspace."})
        folder = self.server.store.folder.parent
        with self.server.store.lock:
            if changes is not None:
                model_api.update_connection(folder, changes)
            saved = model_api.saved_connection(folder)
            try:
                current = model_api.effective_connection(saved).public()
            except ValueError as exc:
                current = {"provider": "api", "model": "", "base_url": "", "has_key": False, "error": str(exc)}
            self.result(200, {**current, "saved": saved is not None,
                              "default_model": model_api.DEFAULT_MODELS["deepseek"]})

    def do_POST(self):
        path = urlsplit(self.path).path
        route = re.fullmatch(f"/api/threads/({NAME})/runs", path)
        if path != "/api/model-settings" and not route:
            return self.result(404, {"error": "Unknown endpoint."})
        try:
            origin = self.headers.get("Origin")
            if origin and urlsplit(origin).netloc != self.headers.get("Host"):
                return self.result(403, {"error": "Use the local workspace."})
            size = int(self.headers.get("Content-Length", 0))
            if (
                not 0 < size <= 18000
                or self.headers.get_content_type() != "application/json"
            ):
                raise ValueError("Expected a small JSON request.")
            req = json.loads(self.rfile.read(size))
            if path == "/api/model-settings":
                if not isinstance(req, dict):
                    raise ValueError("Expected model settings.")
                return self.model_settings(req)
            question = req["question"].strip()
            request_id = req["request_id"]
            if not 0 < len(question) <= 5000 or not re.fullmatch(NAME, request_id):
                raise ValueError("Invalid question or request identifier.")
            rid = self.server.store.submit(
                route[1], question, request_id, self.server.databases, self.server.preview_url, req.get("retry_view_of"), req.get("collection"), req.get("retry_of")
            )
            self.result(202, {"run_id": rid})
        except BlockingIOError as exc:
            self.result(409, {"error": str(exc)})
        except (ValueError, TypeError, AttributeError, KeyError) as exc:
            self.result(400, {"error": str(exc)})

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/model-settings":
            return self.model_settings()
        if path == "/api/catalog":
            collection = parse_qs(urlsplit(self.path).query).get("collection", ["vis"])[0]
            if collection not in data.COLLECTIONS:
                return self.result(400, {"error": "Unknown paper collection."})
            return self.result(200, data.catalog(collection))
        if m := re.fullmatch(f"/api/threads/({NAME})/runs", path):
            small = [
                {
                    k: v
                    for k, v in {**r, "collection": data.collection_for(r)}.items()
                    if k
                    in (
                        "run_id",
                        "thread_id",
                        "collection",
                        "parent_run_id",
                        "question",
                        "status",
                        "title",
                        "created_at",
                        "error",
                    )
                }
                for r in self.server.store.list(m[1])
            ]
            return self.result(200, {"runs": small})
        if m := re.fullmatch(f"/api/runs/({NAME})", path):
            with self.server.store.lock:
                row = self.server.store.rows.get(m[1])
            return self.result(200 if row else 404, row or {"error": "Run not found."})
        if path.startswith("/api/"):
            return self.result(404, {"error": "Unknown endpoint."})
        return super().do_GET()

    def list_directory(self, path):
        return self.send_error(404)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--state", type=Path, default=data.ROOT / ".atlas")
    args = parser.parse_args()
    dist = data.ROOT / "web" / "dist"
    if not (dist / "index.html").exists():
        parser.error("Build the web app first: cd web && npm ci && npm run build")
    databases = {k: data.prepare(args.state, k) for k in data.COLLECTIONS}
    host = ThreadingHTTPServer(
        ("127.0.0.1", args.port), partial(Handler, directory=str(dist))
    )
    host.store = Store(args.state / "runs")
    host.databases = databases
    host.preview_url = f"http://127.0.0.1:{host.server_port}/preview.html"
    print(f"Research Atlas: http://127.0.0.1:{host.server_port}", flush=True)
    host.store.resume_interrupted(databases, host.preview_url)
    host.serve_forever()


if __name__ == "__main__":
    main()
