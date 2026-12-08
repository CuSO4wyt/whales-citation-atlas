"""Local model settings and the server-side Chat Completions client."""

import getpass
import json
import os
import tempfile
import time
from dataclasses import asdict, dataclass, field
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit

from httpx import Client as HttpClient
from openai import APIConnectionError, APIStatusError, OpenAI, Omit


class TemporaryModelError(RuntimeError):
    def __init__(self, message, retry_after=2):
        super().__init__(message)
        self.retry_after = retry_after


def retry_delay(header):
    if header:
        try:
            return max(0, int(header))
        except ValueError:
            try:
                return max(0, parsedate_to_datetime(header).timestamp() - time.time())
            except (TypeError, ValueError, OverflowError):
                pass
    return 2


def key_path():
    return Path.home() / ".config" / "citation-atlas" / "deepseek-api-key"


def configure_deepseek():
    key = getpass.getpass("DeepSeek API key (hidden): ").strip()
    if not key:
        raise SystemExit("No key entered.")
    path = key_path()
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as temp:
        temp.write(key + "\n")
    os.replace(temp.name, path)
    print("Key saved for Citation Atlas. Open http://127.0.0.1:8765 to ask a question.")


def deepseek_key():
    key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if not key:
        try:
            key = key_path().read_text().strip()
        except FileNotFoundError:
            pass
    return key


DEEPSEEK_URL = "https://api.deepseek.com"
DEFAULT_MODELS = {"deepseek": "deepseek-flash", "api": "", "codex": "gpt-6.2-sol", "claude": "CLI configured model"}


@dataclass(frozen=True)
class Connection:
    provider: str
    model: str
    base_url: str
    api_key: str = field(default="", repr=False)

    def public(self):
        return {"provider": self.provider, "model": self.model, "base_url": self.base_url,
                "has_key": bool(self.api_key)}


def endpoint(base):
    parts = urlsplit(base)
    if (parts.scheme not in ("http", "https") or not parts.hostname or parts.username is not None
            or parts.query or parts.fragment or any(ch.isspace() for ch in base)):
        raise ValueError("Enter the API base URL, including its version path if required.")
    try:
        parts.port
    except ValueError:
        raise ValueError("Enter a valid port in the base URL.") from None
    if parts.path.rstrip("/").endswith("/chat/completions"):
        raise ValueError("Use the API base URL without /chat/completions.")
    return base.rstrip("/")


def inherited_key(provider, base):
    if provider == "deepseek":
        return deepseek_key()
    if provider == "api" and base and base == os.getenv("ATLAS_BASE_URL", "").strip().rstrip("/"):
        return os.getenv("ATLAS_API_KEY", "").strip()
    return ""


def startup_connection():
    provider = os.getenv("ATLAS_PROVIDER", "deepseek").strip().lower()
    if provider not in DEFAULT_MODELS:
        raise ValueError("ATLAS_PROVIDER must be deepseek, api, codex or claude.")
    model = os.getenv("ATLAS_MODEL", "").strip() or DEFAULT_MODELS[provider]
    base = DEEPSEEK_URL if provider == "deepseek" else ""
    if provider == "api" and os.getenv("ATLAS_BASE_URL", "").strip():
        base = endpoint(os.environ["ATLAS_BASE_URL"].strip())
    return Connection(provider, model, base, inherited_key(provider, base))


def saved_connection(folder):
    try:
        raw = (folder / "model-api.json").read_text()
    except FileNotFoundError:
        return None
    return Connection(**json.loads(raw))


def effective_connection(saved):
    if saved is None:
        return startup_connection()
    return Connection(saved.provider, saved.model, saved.base_url,
                      saved.api_key or inherited_key(saved.provider, saved.base_url))


def update_connection(folder, values):
    path = folder / "model-api.json"
    provider = values.get("provider")
    if provider == "startup":
        path.unlink(missing_ok=True)
        return
    if provider not in ("deepseek", "api"):
        raise ValueError("Choose DeepSeek or an OpenAI-compatible API.")
    model = values.get("model", "").strip()
    if not model:
        raise ValueError("Enter the model ID from your provider.")
    base = DEEPSEEK_URL if provider == "deepseek" else endpoint(values.get("base_url", "").strip())
    saved = saved_connection(folder)
    key = values.get("api_key", "").strip()
    if key and (not key.isascii() or not key.isprintable() or any(ch.isspace() for ch in key)):
        raise ValueError("The API key contains spaces or invalid characters.")
    if "api_key" not in values and saved and (provider, base) == (saved.provider, saved.base_url):
        key = saved.api_key
    settings = Connection(provider, model, base, key)
    if provider == "deepseek" and not effective_connection(settings).api_key:
        raise ValueError("Enter your DeepSeek API key.")
    with tempfile.NamedTemporaryFile(mode="w", dir=folder, delete=False) as temp:
        json.dump(asdict(settings), temp)
    os.replace(temp.name, path)


def chat_completion(connection, system, payload, timeout, *, role=None, usage_hook=None):
    provider, model, key = connection.provider, connection.model, connection.api_key
    if not model:
        raise ValueError("Enter a model ID in Model API settings or set ATLAS_MODEL.")
    base = endpoint(connection.base_url)
    # An unchanged catalog should precede the variable question in the provider's prefix cache.
    if "catalog" in payload:
        payload = {"catalog": payload["catalog"], **payload}
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
        ],
        "stream": False,
    }
    if provider == "deepseek":
        if not key:
            raise RuntimeError("Open Model API settings to enter your DeepSeek API key.")
        body.update(
            response_format={"type": "json_object"},
            reasoning_effort="none" if role == "View agent" else "low",
            max_tokens=8192,
        )
    # Atlas owns the per-run call budget; every resend must appear in its usage log.
    headers = {} if key else {"Authorization": Omit()}
    try:
        with OpenAI(api_key=key or "local", admin_api_key="", organization="", project="",
                    base_url=base, timeout=timeout, max_retries=0,
                    http_client=HttpClient(follow_redirects=False)) as client:
            completion = client.chat.completions.create(**body, extra_headers=headers)
            if not hasattr(completion, "model_dump"):
                raise ValueError("The API did not return a JSON chat completion.")
            reply = completion.model_dump()
    except APIStatusError as exc:
        code = exc.status_code
        if code in {408, 429, 500, 502, 503, 504}:
            reason = "The model service is rate-limiting requests." if code == 429 else "The model service is temporarily unavailable."
            raise TemporaryModelError(f"{reason} (HTTP {code})", retry_delay(exc.response.headers.get("Retry-After"))) from None
        detail = {
            401: "Check the configured API key.",
            402: "Check your API account balance.",
            403: "Check the API key and model permissions.",
            404: "Check the base URL and model name.",
        }.get(code, "Check the model configuration and provider status.")
        raise RuntimeError(f"Model API returned HTTP {code}. {detail}") from None
    except APIConnectionError:
        raise TemporaryModelError("The connection to the model API timed out or was interrupted.") from None
    if usage_hook is not None and isinstance(reply, dict) and isinstance(reply.get("usage"), dict):
        usage = reply["usage"]
        counts = {key: usage[key] for key in (
            "prompt_tokens", "completion_tokens", "total_tokens",
            "prompt_cache_hit_tokens", "prompt_cache_miss_tokens",
        ) if isinstance(usage.get(key), int)}
        for detail, field, output in (
            ("completion_tokens_details", "reasoning_tokens", "reasoning_tokens"),
            ("prompt_tokens_details", "cached_tokens", "prompt_cache_hit_tokens"),
        ):
            details = usage.get(detail)
            if isinstance(details, dict) and isinstance(details.get(field), int):
                counts.setdefault(output, details[field])
        usage_hook(counts)
    try:
        choice = reply["choices"][0]
        if choice.get("finish_reason") == "length":
            raise ValueError("The model reached its output limit. Return a shorter JSON response.")
        content = choice["message"]["content"]
    except (AttributeError, IndexError, KeyError, TypeError):
        raise ValueError("The API did not return a chat completion with message content.") from None
    if not isinstance(content, str) or not content.strip():
        raise ValueError("The API returned empty message content. Return one JSON object.")
    return content, reply.get("model") or model


if __name__ == "__main__":
    configure_deepseek()
