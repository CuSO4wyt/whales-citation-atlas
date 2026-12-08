"""Exercise the model adapter with an HTTP peer; the test never needs a paid API key."""

import httpx
import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from . import agents, model_api


def completion(content, reason="stop"):
    return {
        "model": "served-model",
        "choices": [{"message": {"role": "assistant", "content": content}, "finish_reason": reason}],
    }


class Peer(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.calls.append((self.path, self.headers.get("Authorization"), body))
        status, payload = self.server.reply
        encoded = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        if getattr(self.server, "retry_after", None):
            self.send_header("Retry-After", self.server.retry_after)
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def log_message(self, format, *args):
        pass


class ApiProviderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.peer = ThreadingHTTPServer(("127.0.0.1", 0), Peer)
        cls.thread = threading.Thread(target=cls.peer.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.peer.shutdown()
        cls.thread.join()
        cls.peer.server_close()

    def setUp(self):
        self.peer.calls = []
        self.peer.retry_after = None
        self.peer.reply = (200, completion('{"data":"query"}'))
        self.settings = {
            "ATLAS_PROVIDER": "api",
            "ATLAS_BASE_URL": f"http://127.0.0.1:{self.peer.server_port}/v1/",
            "ATLAS_MODEL": "requested-model",
            "ATLAS_API_KEY": "example-custom-token",
            "DEEPSEEK_API_KEY": "example-deepseek-token",
            "NO_PROXY": "127.0.0.1",
        }
        self.enterContext(patch.dict(os.environ, self.settings))

    def ask(self, role="Coordinator"):
        return agents.ask(role, "Reply with one JSON object.", {"question": "哪些论文？"}, 2)

    def test_deepseek_is_default(self):
        with patch.dict(os.environ, {}, clear=True):
            config = model_api.startup_connection()
            self.assertEqual((config.provider, config.model), ("deepseek", "deepseek-flash"))

    def official_endpoint(self, reply):
        requests = []
        def handle(request):
            requests.append(request)
            return httpx.Response(200, json=reply)
        client = httpx.Client(transport=httpx.MockTransport(handle))
        self.enterContext(patch("backend.model_api.HttpClient", return_value=client))
        self.enterContext(patch.dict(os.environ, {"ATLAS_PROVIDER": "deepseek", "ATLAS_MODEL": ""}))
        return requests

    def test_saved_api_drives_requests_and_keeps_keys_with_the_endpoint(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        base = f"http://127.0.0.1:{self.peer.server_port}"
        first = {"provider": "api", "model": "custom-one", "base_url": base + "/first"}
        model_api.update_connection(folder, {**first, "api_key": "test-key-one"})
        connection = model_api.effective_connection(model_api.saved_connection(folder))
        self.assertEqual((folder / "model-api.json").stat().st_mode & 0o777, 0o600)
        self.assertNotIn("test-key-one", json.dumps(connection.public()))
        model_api.update_connection(folder, {**first, "model": "custom-two"})
        second = model_api.effective_connection(model_api.saved_connection(folder))
        model_api.update_connection(folder, {**first, "base_url": base + "/second"})
        third = model_api.effective_connection(model_api.saved_connection(folder))
        for config in [connection, second, third]:
            agents.ask("Coordinator", "Return JSON.", {}, 2, connection=config)
        self.assertEqual([(path, auth, b["model"]) for path, auth, b in self.peer.calls], [
            ("/first/chat/completions", "Bearer test-key-one", "custom-one"),
            ("/first/chat/completions", "Bearer test-key-one", "custom-two"),
            ("/second/chat/completions", None, "custom-one"),
        ])
        model_api.update_connection(folder, {"provider": "startup"})
        self.assertIsNone(model_api.saved_connection(folder))
        self.assertEqual(model_api.effective_connection(None).model, "requested-model")

    def test_invalid_edits_leave_the_saved_connection_intact(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        config = {"provider": "api", "model": "demo", "base_url": "http://localhost:8000/v1"}
        model_api.update_connection(folder, config)
        for edit in [{"model": ""}, {"base_url": "bad"}, {"base_url": "http://localhost/v1/chat/completions"},
                     {"api_key": "invalid test key"}]:
            with self.subTest(edit=edit), self.assertRaises(ValueError):
                model_api.update_connection(folder, {**config, **edit})
        self.assertEqual(model_api.saved_connection(folder).base_url, config["base_url"])

    def test_deepseek_sends_json_request_to_official_endpoint(self):
        requests = self.official_endpoint(completion('{"data":"query"}'))
        self.assertEqual(self.ask(), ({"data":"query"}, "served-model"))
        request, = requests
        self.assertEqual(str(request.url), "https://api.deepseek.com/chat/completions")
        self.assertEqual(request.headers["Authorization"], "Bearer example-deepseek-token")
        self.assertEqual(request.extensions["timeout"]["read"], 2)
        payload = json.loads(request.content)
        self.assertEqual(payload["model"], "deepseek-flash")
        self.assertEqual(payload["response_format"], {"type": "json_object"})

    def test_view_limits_and_usage_on_truncation(self):
        reply = completion("partial chart", "length")
        reply["usage"] = {
            "prompt_tokens": 125, "completion_tokens": 80,
            "prompt_cache_hit_tokens": 100, "prompt_cache_miss_tokens": 25,
            "completion_tokens_details": {"reasoning_tokens": 0},
        }
        usage = []
        requests = self.official_endpoint(reply)
        with self.assertRaisesRegex(ValueError, "output limit"):
            agents.ask("View agent", "Return JSON.", {"question": "test", "catalog": {}}, 2,
                       usage_hook=usage.append)
        transmitted = json.loads(requests[0].content)
        self.assertEqual(transmitted["reasoning_effort"], "none")
        self.assertEqual(list(json.loads(transmitted["messages"][1]["content"])), ["catalog", "question"])
        self.assertEqual(usage[0]["prompt_cache_hit_tokens"], 100)
        self.assertEqual(usage[0]["prompt_cache_miss_tokens"], 25)
        self.assertEqual(usage[0]["completion_tokens"], 80)

    def test_each_role_sends_messages_and_records_the_served_model(self):
        for role in ("Coordinator", "Analyst", "View agent"):
            with self.subTest(role=role):
                self.assertEqual(self.ask(role), ({"data": "query"}, "served-model"))
                path, auth, request = self.peer.calls[-1]
                self.assertEqual(path, "/v1/chat/completions")
                self.assertEqual(auth, "Bearer example-custom-token")
                self.assertEqual(request["model"], "requested-model")
                system, user = request["messages"]
                self.assertEqual(system["role"], "system")
                self.assertIn(role, system["content"])
                self.assertEqual(user["role"], "user")
                self.assertEqual(json.loads(user["content"]), {"question": "哪些论文？"})

    def test_provider_credentials_stay_with_the_selected_provider(self):
        del os.environ["ATLAS_API_KEY"]
        self.assertEqual(self.ask(), ({"data": "query"}, "served-model"))
        self.assertIsNone(self.peer.calls[-1][1])

    def test_api_error_does_not_echo_a_rejected_key(self):
        self.peer.reply = 401, {"error": {"message": "Invalid API key: example-custom-token"}}
        with self.assertRaises(RuntimeError) as failure:
            self.ask()
        self.assertNotIn("example-custom-token", str(failure.exception))
        self.assertTrue(str(failure.exception).strip())

    def test_only_temporary_provider_failures_request_a_retry(self):
        self.peer.retry_after = "7"
        for code in (429, 503, 504):
            self.peer.reply = code, {}
            with self.assertRaises(model_api.TemporaryModelError) as failure:
                self.ask()
            self.assertEqual(failure.exception.retry_after, 7)
        for code in (400, 401, 402, 403, 422):
            self.peer.reply = code, {}
            with self.assertRaises(RuntimeError) as failure:
                self.ask()
            self.assertNotIsInstance(failure.exception, model_api.TemporaryModelError)

    def test_incomplete_message_is_rejected_before_use(self):
        for envelope in (
            completion('{"data":"query"}', "length"),
            completion("   "),
            completion("[]"),
            {"choices": []},
        ):
            with self.subTest(envelope=envelope):
                self.peer.reply = 200, envelope
                with self.assertRaises((ValueError, RuntimeError)):
                    self.ask()


if __name__ == "__main__":
    unittest.main()
