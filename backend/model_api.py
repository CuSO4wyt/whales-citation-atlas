"""Server-side Chat Completions client and local DeepSeek key setup."""

import getpass
import json
import os
import tempfile
import time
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
    if not key:
        raise RuntimeError(
            "Configure your DeepSeek API key with make configure-deepseek, "
            "or set DEEPSEEK_API_KEY before starting Atlas."
        )
    return key


def chat_completion(provider, model, system, payload, timeout, *, role=None, usage_hook=None):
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
        base = "https://api.deepseek.com"
        key = deepseek_key()
        body.update(
            response_format={"type": "json_object"},
            reasoning_effort="none" if role == "View agent" else "low",
            max_tokens=8192,
        )
    else:
        base = os.environ.get("ATLAS_BASE_URL", "").strip().rstrip("/")
        parts = urlsplit(base)
        if (parts.scheme not in ("http", "https") or not parts.hostname
                or parts.query or parts.fragment or parts.username is not None):
            raise RuntimeError(
                "Set ATLAS_BASE_URL to the API base URL, including its version path if required."
            )
        key = os.environ.get("ATLAS_API_KEY", "").strip()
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
