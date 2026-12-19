"""Run the API locally without AWS: python local_server.py  (serves http://localhost:8000)

Uses a JSON file instead of DynamoDB, OSRM instead of Amazon Location, and the
keyword classifier instead of Bedrock, unless you set the matching env vars.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "src"))
os.environ.setdefault("LOCAL_STORE_PATH", str(Path(__file__).parent / ".localdata.json"))

import app  # noqa: E402

PORT = int(os.environ.get("PORT", "8000"))


class Handler(BaseHTTPRequestHandler):
    def _dispatch(self):
        parsed = urllib.parse.urlparse(self.path)
        length = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(length).decode("utf-8") if length else ""
        event = {
            "rawPath": parsed.path,
            "queryStringParameters": {k: v[0] for k, v in urllib.parse.parse_qs(parsed.query).items()},
            "body": body,
            "requestContext": {"http": {"method": self.command, "sourceIp": self.client_address[0]}},
        }
        resp = app.handler(event)
        self.send_response(resp["statusCode"])
        for k, v in resp["headers"].items():
            self.send_header(k, v)
        self.send_header("access-control-allow-methods", "GET,POST,OPTIONS")
        self.send_header("access-control-allow-headers", "content-type")
        self.end_headers()
        if resp["statusCode"] != 204:
            self.wfile.write(resp["body"].encode("utf-8"))

    do_GET = do_POST = do_OPTIONS = _dispatch

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.command, self.path))


if __name__ == "__main__":
    print(f"FrostGuard API on http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
