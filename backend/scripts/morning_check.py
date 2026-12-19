"""Score Jaipur -> Delhi for the next 05:30 departure.

python scripts/morning_check.py [dense-fog-demo] [--inject FROM_KM TO_KM]
"""

import json
import sys
import time
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import app  # noqa: E402
from frostguard.timeutil import now_ist  # noqa: E402

args = sys.argv[1:]
inject = None
if "--inject" in args:
    i = args.index("--inject")
    inject = {"from_km": float(args[i + 1]), "to_km": float(args[i + 2])}
    args = args[:i] + args[i + 3:]
scenario = args[0] if args else None

now = now_ist()
dep = now.replace(hour=5, minute=30, second=0, microsecond=0)
if dep <= now:
    dep += timedelta(days=1)

event = {
    "rawPath": "/api/route-risk",
    "body": json.dumps({
        "origin": {"lat": 26.9124, "lon": 75.7873},
        "destination": {"lat": 28.6139, "lon": 77.2090},
        "waypoints": [{"lat": 27.7030, "lon": 76.1990}],
        "departure": dep.isoformat(),
        "scenario": scenario,
        "inject_fog": inject,
    }),
    "requestContext": {"http": {"method": "POST", "sourceIp": "127.0.0.1"}},
}
t = time.time()
resp = app.handler(event)
elapsed = time.time() - t
res = json.loads(resp["body"])
if resp["statusCode"] != 200:
    sys.exit(f"error {resp['statusCode']}: {res}")
print(f"status {resp['statusCode']} in {elapsed:.1f}s, {len(resp['body']) / 1024:.0f} KB, route {res['route']}")
print("summary", res["summary"])
print("zones:")
for z in res["zones"]:
    print(f"  {z['name']:<34} {z['length_km']:>5} km {z['level']:<8} max {z['max_score']} {z['eta_start']}-{z['eta_end']}")
print("departures:")
for o in res["departure_options"]:
    print(f"  {o['departure_local']} max {o['summary']['max_score']:>3} km {o['summary']['km']} {'BEST' if o['is_best'] else ''}")
print("warning", res["warning"])
print("disclaimers", res["disclaimers"][:2])
