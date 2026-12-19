"""Quick end-to-end check of the API handler without a server: python scripts/smoke_test.py"""

import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
os.environ["LOCAL_STORE_PATH"] = str(Path(tempfile.gettempdir()) / "frostguard-smoke.json")
Path(os.environ["LOCAL_STORE_PATH"]).unlink(missing_ok=True)

import app  # noqa: E402


def call(method, path, body=None, query=None):
    event = {
        "rawPath": path,
        "queryStringParameters": query or {},
        "body": json.dumps(body) if body is not None else "",
        "requestContext": {"http": {"method": method, "sourceIp": "127.0.0.1"}},
    }
    resp = app.handler(event)
    return resp["statusCode"], json.loads(resp["body"])


status, health = call("GET", "/api/health")
print("health", status, health)

jaipur = {"lat": 26.9124, "lon": 75.7873}
delhi = {"lat": 28.6139, "lon": 77.2090}
kotputli = {"lat": 27.7030, "lon": 76.1990}

status, rep = call("POST", "/api/reports", {"location": kotputli, "description": "Extremely dense fog near the toll plaza, vehicles crawling"})
print("report", status, {k: rep["report"][k] for k in ("category", "severity", "confidence", "validated", "classification")})

status, res = call("POST", "/api/route-risk", {"origin": jaipur, "destination": delhi, "waypoints": [kotputli]})
print("route-risk", status, res.get("error") or res["route"])
if status == 200:
    print("summary", res["summary"])
    for s in res["segments"]:
        w = s["weather"] or {}
        print(f"  {s['name']:<38} eta {s['eta_local']} score {s['score']:>3} {s['level']:<9} vis={w.get('visibility')} rh={w.get('relative_humidity_2m')}")
    for o in res["departure_options"]:
        print(f"  dep {o['departure_local']} max {o['summary']['max_score']:>3} counts {o['summary']['counts']} {'BEST' if o['is_best'] else ''}")
    print("warning", res["warning"])

status, bad = call("POST", "/api/route-risk", {"origin": {"lat": 0, "lon": 0}, "destination": delhi})
print("validation", status, bad)
