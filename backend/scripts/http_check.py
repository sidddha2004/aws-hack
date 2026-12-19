"""Hit the running dev stack through the Vite proxy: python scripts/http_check.py [base_url]"""

import json
import sys
import time
import urllib.error
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173"
TRIP = {
    "origin": {"lat": 26.9124, "lon": 75.7873}, "destination": {"lat": 28.6139, "lon": 77.209},
    "waypoints": [{"lat": 27.703, "lon": 76.199}],
}


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method, headers={"content-type": "application/json"})
    t = time.time()
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, resp.read(), time.time() - t
    except urllib.error.HTTPError as e:
        return e.code, e.read(), time.time() - t


s, raw, t = req("GET", "/")
print("index", s, b'id="root"' in raw)
s, raw, t = req("GET", "/src/main.tsx")
print("main.tsx served", s)
s, raw, t = req("GET", "/api/health")
print("health", s, raw.decode())
s, raw, t = req("GET", "/api/corridor")
doc = json.loads(raw)
print(f"corridor {s} {len(raw) // 1024}KB {t:.1f}s source={doc.get('source')} max={doc['summary']['max_level']} "
      f"segments={len(doc['segments'])} zones={len(doc['zones'])}")
s, raw, t = req("POST", "/api/route-risk", {**TRIP, "scenario": "dense-fog-demo"})
doc = json.loads(raw)
print(f"route-risk fog-demo {s} {t:.1f}s max={doc['summary']['max_level']} zones={[(z['name'], z['level']) for z in doc['zones']]}")
s, raw, t = req("POST", "/api/route-risk", {**TRIP, "inject_fog": {"from_km": 60, "to_km": 68}})
doc = json.loads(raw)
print(f"route-risk inject {s} {t:.1f}s zones={[(z['start_km'], z['end_km'], z['level']) for z in doc['zones']]} injected={doc['injected_fog']}")
s, raw, t = req("POST", "/api/route-risk", {**TRIP, "inject_fog": {"from_km": 60, "to_km": 200}})
print("inject too long (expect 400)", s, raw.decode())
s, raw, t = req("POST", "/api/reports", {"location": {"lat": 27.889, "lon": 76.286},
                                         "description": "टोल प्लाज़ा के आगे बहुत घना कोहरा है, ट्रक खड़ा है"})
rep = json.loads(raw)["report"]
print("hindi report", s, rep["category"], rep["severity"], rep["classification"]["method"])
s, raw, t = req("GET", "/api/reports")
print("reports", s, len(json.loads(raw)["reports"]))
s, raw, t = req("POST", "/api/speak", {"text": "test", "language": "hi-IN"})
print("speak (expect 501 locally)", s)
