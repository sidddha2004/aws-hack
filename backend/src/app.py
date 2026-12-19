"""API Lambda: one function behind Amazon API Gateway (HTTP API), routed by path.

Routes
  GET  /api/health
  GET  /api/places?q=
  GET  /api/hotspots
  GET  /api/corridor?id=nh48-jaipur-delhi   latest scheduled assessment (computed on demand if missing)
  POST /api/route-risk                      {origin, destination, waypoints?, departure?}
  GET  /api/reports
  POST /api/reports                         {location, category?, severity?, description?}
  POST /api/speak                           {text, language?}   Amazon Polly
  POST /api/subscribe                       {email}             Amazon SNS
"""

from __future__ import annotations

import base64
import json
import logging
import os
from datetime import datetime, timedelta

from frostguard import analysis, aws_extras, geo, hotspots, reports, routing
from frostguard.store import get_store
from frostguard.timeutil import IST, now_ist, parse_departure

logging.getLogger().setLevel(os.environ.get("LOG_LEVEL", "INFO"))
log = logging.getLogger(__name__)

CORRIDOR_MAX_AGE_MIN = 45
MAX_BODY_BYTES = 16_000


def _response(status: int, body) -> dict:
    return {
        "statusCode": status,
        "headers": {
            "content-type": "application/json",
            "access-control-allow-origin": os.environ.get("ALLOWED_ORIGIN", "*"),
            "cache-control": "no-store",
        },
        "body": json.dumps(body, default=str),
    }


def _body(event) -> dict:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    if len(raw) > MAX_BODY_BYTES:
        raise ValueError("request body too large")
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        raise ValueError("body must be JSON") from None
    if not isinstance(data, dict):
        raise ValueError("body must be a JSON object")
    return data


def _route_risk(body: dict) -> dict:
    origin = geo.parse_point(body.get("origin"), "origin")
    destination = geo.parse_point(body.get("destination"), "destination")
    wps = body.get("waypoints") or []
    if not isinstance(wps, list) or len(wps) > 5:
        raise ValueError("waypoints must be a list of at most 5 points")
    waypoints = [geo.parse_point(w, "waypoint") for w in wps]
    if geo.haversine_km(origin, destination) < 5:
        raise ValueError("origin and destination are too close")
    if geo.haversine_km(origin, destination) > 1500:
        raise ValueError("routes over 1500 km are not supported in this demo")
    departure = parse_departure(body.get("departure"))
    scenario = body.get("scenario") or None
    return analysis.analyse_route(origin, destination, waypoints, departure, get_store(), scenario=scenario,
                                  inject_fog=body.get("inject_fog"))


def _corridor(query: dict) -> dict:
    cid = query.get("id", "nh48-jaipur-delhi")
    if cid not in analysis.CORRIDORS:
        raise ValueError("unknown corridor")
    store = get_store()
    doc = store.get_doc(f"CORRIDOR#{cid}", "LATEST")
    if doc:
        age = now_ist() - datetime.fromisoformat(doc["generated_at"]).astimezone(IST)
        if age < timedelta(minutes=CORRIDOR_MAX_AGE_MIN):
            doc["source"] = "scheduled"
            return doc
    doc = analysis.analyse_corridor(cid, store)
    store.put_doc(f"CORRIDOR#{cid}", "LATEST", doc)
    doc["source"] = "on-demand"
    return doc


def handler(event, context=None):
    method = event.get("requestContext", {}).get("http", {}).get("method", "GET").upper()
    path = event.get("rawPath", "/").rstrip("/") or "/"
    query = event.get("queryStringParameters") or {}
    source_ip = event.get("requestContext", {}).get("http", {}).get("sourceIp")

    try:
        if method == "OPTIONS":
            return _response(204, {})
        if path == "/api/health":
            return _response(200, {"ok": True, "time": now_ist().isoformat(timespec="seconds"),
                                   "routing": os.environ.get("ROUTING_PROVIDER", "osrm"),
                                   "bedrock": bool(os.environ.get("BEDROCK_MODEL_ID")),
                                   "polly": aws_extras.polly_enabled(),
                                   "sns": bool(os.environ.get("TOPIC_ARN")),
                                   "store": "dynamodb" if os.environ.get("TABLE_NAME") else "local-file"})
        if path == "/api/places" and method == "GET":
            return _response(200, {"places": routing.search_places(query.get("q", ""))})
        if path == "/api/hotspots" and method == "GET":
            return _response(200, {"hotspots": hotspots.HOTSPOTS})
        if path == "/api/corridor" and method == "GET":
            return _response(200, _corridor(query))
        if path == "/api/route-risk" and method == "POST":
            return _response(200, _route_risk(_body(event)))
        if path == "/api/reports" and method == "GET":
            return _response(200, {"reports": reports.active_reports(get_store())})
        if path == "/api/reports" and method == "POST":
            return _response(201, {"report": reports.create_report(_body(event), get_store(), source_ip)})
        if path == "/api/speak" and method == "POST":
            b = _body(event)
            return _response(200, aws_extras.synthesize(str(b.get("text", "")), str(b.get("language", "en-IN"))))
        if path == "/api/subscribe" and method == "POST":
            return _response(200, aws_extras.subscribe_email(str(_body(event).get("email", ""))))
        return _response(404, {"error": "not found"})
    except ValueError as exc:
        return _response(400, {"error": str(exc)})
    except PermissionError as exc:
        return _response(429, {"error": str(exc)})
    except NotImplementedError as exc:
        return _response(501, {"error": str(exc)})
    except Exception:
        log.exception("unhandled error on %s %s", method, path)
        return _response(500, {"error": "internal error"})
