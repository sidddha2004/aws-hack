"""Community hazard reports: validation, confidence and per-segment influence."""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timedelta

from . import ai, geo, scoring
from .timeutil import IST, now_ist

SEVERITY_SCORE = {"low": 30, "medium": 60, "high": 90}

# How long a report stays active. DynamoDB TTL removes it after this.
TTL_HOURS = {
    "dense_fog": 2, "poor_visibility": 2, "accident": 3, "obstruction": 3,
    "slippery_road": 4, "poor_lighting": 24 * 7, "other": 2,
}
FOG_FAMILY = {"dense_fog", "poor_visibility"}
FLOOR_CATEGORIES = {"dense_fog", "accident", "obstruction"}

CORROBORATION_KM = 3.0
CORROBORATION_MIN = 90
SEGMENT_RADIUS_KM = 2.0
MAX_REPORTS_PER_SOURCE_10MIN = 5
LOOKBACK_HOURS = 24 * 7


def _same_family(a: str, b: str) -> bool:
    return a == b or (a in FOG_FAMILY and b in FOG_FAMILY)


def _source_hash(source_ip: str | None) -> str:
    # Store a salted hash, never the raw IP.
    return hashlib.sha256(f"frostguard:{source_ip or 'unknown'}".encode()).hexdigest()[:16]


def active_reports(store) -> list[dict]:
    since = (now_ist() - timedelta(hours=LOOKBACK_HOURS)).isoformat(timespec="seconds")
    reports = store.list_reports(since)
    return [with_confidence(r, reports) for r in reports]


def with_confidence(report: dict, all_reports: list[dict]) -> dict:
    """Confidence = 0.4 base, +0.2 per independent nearby report (max +0.4), +0.2 if weather agrees."""
    created = datetime.fromisoformat(report["created_at"])
    p = (report["lat"], report["lon"])
    corroborating = {
        other["source"]
        for other in all_reports
        if other["id"] != report["id"]
        and other["source"] != report["source"]
        and _same_family(other["category"], report["category"])
        and abs((datetime.fromisoformat(other["created_at"]) - created).total_seconds()) <= CORROBORATION_MIN * 60
        and geo.haversine_km(p, (other["lat"], other["lon"])) <= CORROBORATION_KM
    }
    confidence = 0.4 + min(0.4, 0.2 * len(corroborating)) + (0.2 if report.get("weather_supports") else 0.0)
    out = dict(report)
    out["confidence"] = round(min(confidence, 1.0), 2)
    out["corroborating_reports"] = len(corroborating)
    out["validated"] = out["confidence"] >= 0.6
    out.pop("source", None)  # do not expose the source hash
    return out


def _weather_supports(category: str, lat: float, lon: float) -> bool | None:
    """Does the forecast at the report location agree with a fog/visibility report?"""
    if category not in FOG_FAMILY:
        return None
    from .weather import fetch_forecasts

    try:
        w = fetch_forecasts([(lat, lon)])[0].at(now_ist())
    except Exception:
        return None
    if not w:
        return None
    sig, _ = scoring.fog_signature(w)
    return scoring.visibility_risk(w.get("visibility")) >= 50 or sig >= 60


def create_report(body: dict, store, source_ip: str | None) -> dict:
    lat, lon = geo.parse_point(body.get("location"), "location")
    description = str(body.get("description") or "").strip()[:500]
    category = body.get("category") or ""
    severity = body.get("severity") or ""

    classification = ai.classify_report(description) if description else None
    if category not in ai.CATEGORIES:
        if classification:
            category = classification["hazard_type"]
        else:
            raise ValueError(f"category must be one of {ai.CATEGORIES}")
    if severity not in ai.SEVERITIES:
        severity = classification["severity"] if classification else "medium"

    source = _source_hash(source_ip)
    recent_since = (now_ist() - timedelta(minutes=10)).isoformat(timespec="seconds")
    if sum(1 for r in store.list_reports(recent_since) if r["source"] == source) >= MAX_REPORTS_PER_SOURCE_10MIN:
        raise PermissionError("Too many reports from this device. Please wait a few minutes.")

    now = now_ist()
    expires = now + timedelta(hours=TTL_HOURS[category])
    report = {
        "id": uuid.uuid4().hex[:12],
        "lat": round(lat, 5),
        "lon": round(lon, 5),
        "category": category,
        "severity": severity,
        "description": description,
        "classification": classification,
        "weather_supports": _weather_supports(category, lat, lon),
        "created_at": now.isoformat(timespec="seconds"),
        "expires_at": expires.isoformat(timespec="seconds"),
        "expires_at_epoch": int(expires.timestamp()),
        "source": source,
    }
    store.put_report(report)
    all_recent = store.list_reports((now - timedelta(hours=LOOKBACK_HOURS)).isoformat(timespec="seconds"))
    return with_confidence(report, all_recent)


def near_segment(coords: list[geo.Point], reports: list[dict]) -> list[dict]:
    """Reports within SEGMENT_RADIUS_KM of a segment (time-independent prefilter)."""
    return [r for r in reports if geo.distance_to_polyline_km((r["lat"], r["lon"]), coords) <= SEGMENT_RADIUS_KM]


def for_segment(coords: list[geo.Point], reports: list[dict], when: datetime) -> tuple[list[dict], dict]:
    """Report factor for a segment at the time the driver will reach it."""
    hits = []
    for r in reports:
        if geo.distance_to_polyline_km((r["lat"], r["lon"]), coords) > SEGMENT_RADIUS_KM:
            continue
        created = datetime.fromisoformat(r["created_at"]).astimezone(IST)
        expires = datetime.fromisoformat(r["expires_at"]).astimezone(IST)
        if not (created - timedelta(minutes=30) <= when <= expires):
            continue  # report will have expired (or is not yet relevant) when the driver arrives
        lifetime = max((expires - created).total_seconds(), 1)
        decay = 1 - 0.5 * min(max((when - created).total_seconds() / lifetime, 0), 1)
        weight = 1.0 if r["validated"] else 0.5
        hits.append((SEVERITY_SCORE[r["severity"]] * weight * decay, r))

    if not hits:
        return [], {"score": 0.0, "reasons": [], "floor_reason": None}

    hits.sort(key=lambda x: x[0], reverse=True)
    top_score, top = hits[0]
    validated = [r for _, r in hits if r["validated"]]
    label = top["category"].replace("_", " ")
    reasons = [f"{len(hits)} recent driver report(s), strongest: {label} ({top['severity']}"
               f"{', validated' if top['validated'] else ', awaiting validation'})"]
    floor_reason = None
    if any(r["category"] in FLOOR_CATEGORIES and r["severity"] == "high" for r in validated):
        floor_reason = "Validated high-severity driver report on this stretch"
    return [r for _, r in hits], {"score": top_score, "reasons": reasons, "floor_reason": floor_reason}
