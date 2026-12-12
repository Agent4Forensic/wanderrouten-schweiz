"""Tiny file cache for HTTP GETs so repeated runs work without network.

Each response is stored as JSON with the request URL, parameters and the retrieval date, so the
date can be cited as the source date. Set WANDER_OFFLINE=1 to forbid network access entirely.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import time
from pathlib import Path
from typing import Any

from .config import HTTP_CACHE, USER_AGENT


class OfflineCacheMiss(RuntimeError):
    pass


def _key(url: str, params: dict[str, Any]) -> str:
    raw = url + "?" + json.dumps(params, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


def cached_get_json(
    url: str, params: dict[str, Any], cache_dir: Path = HTTP_CACHE, pause_s: float = 0.2
) -> tuple[Any, str]:
    """Return (json_body, retrieved_iso_date)."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    path = cache_dir / f"{_key(url, params)}.json"
    if path.exists():
        entry = json.loads(path.read_text(encoding="utf-8"))
        return entry["body"], entry["retrieved"]
    if os.environ.get("WANDER_OFFLINE") == "1":
        raise OfflineCacheMiss(f"not cached: {url} {params}")

    import requests  # imported lazily so offline tests need no network stack

    for attempt in range(4):
        resp = requests.get(url, params=params, headers={"User-Agent": USER_AGENT}, timeout=60)
        if resp.status_code in (429, 502, 503, 504):
            time.sleep(2**attempt)
            continue
        resp.raise_for_status()
        break
    else:
        resp.raise_for_status()
    body = resp.json()
    retrieved = dt.date.today().isoformat()
    path.write_text(
        json.dumps({"url": url, "params": params, "retrieved": retrieved, "body": body},
                   ensure_ascii=False),
        encoding="utf-8",
    )
    time.sleep(pause_s)
    return body, retrieved


def cached_post_json(
    url: str, params: dict[str, Any], payload: Any, cache_dir: Path = HTTP_CACHE, pause_s: float = 0.3,
    compress: bool = False,
) -> tuple[Any, str]:
    """POST a JSON payload; cached like cached_get_json (key includes the payload).
    compress=True stores gzip files (used for the large, unversioned catalogue cache)."""
    import gzip

    cache_dir.mkdir(parents=True, exist_ok=True)
    key_params = {**params, "_payload_sha256": hashlib.sha256(
        json.dumps(payload, sort_keys=True).encode()).hexdigest()}
    path = cache_dir / f"{_key(url, key_params)}.json{'.gz' if compress else ''}"
    if path.exists():
        if compress:
            with gzip.open(path, "rt", encoding="utf-8") as f:
                entry = json.load(f)
        else:
            entry = json.loads(path.read_text(encoding="utf-8"))
        return entry["body"], entry["retrieved"]
    if os.environ.get("WANDER_OFFLINE") == "1":
        raise OfflineCacheMiss(f"not cached: POST {url} {params}")

    import requests

    for attempt in range(4):
        resp = requests.post(url, params=params, json=payload,
                             headers={"User-Agent": USER_AGENT}, timeout=120)
        if resp.status_code in (429, 502, 503, 504):
            time.sleep(2**attempt)
            continue
        resp.raise_for_status()
        break
    else:
        resp.raise_for_status()
    body = resp.json()
    retrieved = dt.date.today().isoformat()
    text = json.dumps({"url": url, "params": key_params, "retrieved": retrieved, "body": body},
                      ensure_ascii=False)
    if compress:
        with gzip.open(path, "wt", encoding="utf-8") as f:
            f.write(text)
    else:
        path.write_text(text, encoding="utf-8")
    time.sleep(pause_s)
    return body, retrieved
