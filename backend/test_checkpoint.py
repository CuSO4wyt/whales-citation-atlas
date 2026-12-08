"""Kill the API process after the draft checkpoint and reopen it against the same state."""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen

from backend import data


class LocalModel(BaseHTTPRequestHandler):
    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        role = request["messages"][0]["content"].split(" in Research Atlas")[0].split("You are the ")[1]
        self.server.calls.append(role)
        if role == "Coordinator":
            reply = {"data": "query", "counts":{"counts":{"n":"papers"}}, "view_layout": "metric", "analysis_task": "Count 2015 papers",
                     "view_task": "Show the total"}
        elif role == "Analyst":
            reply = {"queries": {"counts": "SELECT count(*) AS n FROM works WHERE year=2015"},
                     "display": {"component": "metric", "title": "2015 papers", "table": "counts",
                                 "channels": {"value": "n"}, "labels": {"n": "Papers"}}}
        else:
            self.send_error(500)
            return
        out = json.dumps({"model": "test", "choices": [{"finish_reason": "stop",
                         "message": {"role": "assistant", "content": json.dumps(reply)}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *args):
        pass


def api(base, path, body=None):
    req = Request(base + path, data=json.dumps(body).encode() if body else None,
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=5) as response:
        return json.load(response)


class CheckpointTests(unittest.TestCase):
    def test_service_restart_resumes_before_preview(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        peer = self.enterContext(ThreadingHTTPServer(("127.0.0.1", 0), LocalModel))
        peer.calls = []
        threading.Thread(target=peer.serve_forever, daemon=True).start()
        self.addCleanup(peer.shutdown)
        env = {**os.environ, "ATLAS_PROVIDER": "api", "ATLAS_BASE_URL": f"http://127.0.0.1:{peer.server_port}/v1",
               "ATLAS_API_KEY": "fixture", "ATLAS_MODEL": "test"}
        def start(program):
            process = subprocess.Popen([sys.executable, "-u", "-c", program, "--state", str(tmp), "--port", "0"],
                                       cwd=data.ROOT, env=env, stdout=subprocess.PIPE,
                                       stderr=subprocess.DEVNULL, text=True)
            self.addCleanup(process.stdout.close)
            def stop():
                if process.poll() is None:
                    process.terminate()
                    process.wait(timeout=10)
            self.addCleanup(stop)
            base = process.stdout.readline().strip().removeprefix("Research Atlas: ")
            self.assertTrue(base.startswith("http://127.0.0.1:"), base)
            return process, base

        # The first process exits at the browser boundary. SQL and checkpointing are real.
        first, base = start("from backend import agents,server; import os; agents.preview_view=lambda *a,**kw: os._exit(93); server.main()")
        run = api(base, "/api/threads/recovery/runs", {"question": "Count 2015 papers", "request_id": "one"})["run_id"]
        self.assertEqual(first.wait(timeout=25), 93)
        self.assertEqual(peer.calls, ["Coordinator", "Analyst"])
        _, base = start("from backend import server; server.main()")
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            result = api(base, "/api/runs/" + run)
            if result["status"] in ("failed", "succeeded"):
                break
            time.sleep(0.1)
        self.assertEqual(result["status"], "succeeded", result.get("error"))
        self.assertEqual(result["datasets"]["counts"], [{"n": 127}])
        self.assertEqual(peer.calls, ["Coordinator", "Analyst"])
        self.assertEqual(sum(e["tool"] == "query" for e in result["events"]), 1)
        self.assertTrue(any(e["tool"] == "resume" and "validate" in e["outcome"] for e in result["events"]))
