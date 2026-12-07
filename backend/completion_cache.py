"""Local cache of host-validated model responses for the paid API providers."""

import hashlib
import json
import os
import tempfile
from pathlib import Path


# Bump when changing generation settings or the host's acceptance contract.
GENERATION_POLICY_VERSION = 1


def entry_path(folder, provider, base_url, model, role, instructions, payload, context):
    request = [
        GENERATION_POLICY_VERSION, provider, base_url, model,
        role, instructions, payload, context,
    ]
    normalized = json.dumps(
        request, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    )
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
    return folder / (digest + ".json")


def read(path, request=None):
    try:
        entry = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    # The original request and the exact successful repair share one record.
    # A different repair prompt must obtain its own response.
    if request is not None and request != path and entry.get("accepted_request") != request.name:
        return None
    return entry


def store(path, response, model, request=None):
    entry = {"response": response, "model": model}
    if request is not None and request != path:
        entry["accepted_request"] = request.name
    path.parent.mkdir(parents=True, exist_ok=True)
    # Jobs from separate threads can finish the same request simultaneously.
    temp = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False)
    try:
        with temp as file:
            json.dump(entry, file, ensure_ascii=False, allow_nan=False)
        os.replace(temp.name, path)
    finally:
        Path(temp.name).unlink(missing_ok=True)
