"""Minimal JSON-over-HTTPS client using the standard library (no extra Lambda deps)."""

from __future__ import annotations

import json
import urllib.parse
import urllib.request

USER_AGENT = "FrostGuard/0.1 (hackathon project; https://www.wemakedevs.org/aws/winter)"


def get_json(url: str, params: dict | None = None, timeout: float = 8.0):
    if params:
        url = f"{url}?{urllib.parse.urlencode(params, safe=',')}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https hosts
        return json.loads(resp.read().decode("utf-8"))
