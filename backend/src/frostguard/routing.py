"""Route geometry and geocoding.

Provider chain:
1. Amazon Location Service (Routes / Places APIs) when ROUTING_PROVIDER=amazon-location.
2. Public OSRM demo server (fine for a hackathon demo, not for production traffic).
3. A bundled Jaipur -> Delhi (NH48) corridor so the demo still works offline.
"""

from __future__ import annotations

import logging
import os

from . import geo
from .http import get_json

log = logging.getLogger(__name__)

# Simplified OSRM geometry for Jaipur -> Kotputli -> Delhi, fetched on 18 Dec 2026.
# [lon, lat] order, as returned by OSRM. Distance ~277 km, duration ~3h38m.
_NH48_LONLAT = [
    [75.787311, 26.912383], [75.848874, 26.918318], [75.883547, 27.028802], [75.951016, 27.091338],
    [75.956646, 27.369812], [76.042387, 27.463621], [76.078187, 27.593111], [76.198978, 27.702942],
    [76.268857, 27.866421], [76.397668, 27.977412], [76.455322, 28.00346], [76.646089, 28.13243],
    [76.622784, 28.216627], [76.69637, 28.30315], [76.789448, 28.314267], [76.812824, 28.365503],
    [76.960982, 28.429887], [76.968779, 28.464288], [77.049262, 28.553], [77.111427, 28.53551],
    [77.147089, 28.586441], [77.208773, 28.613927],
]
_NH48_DURATION_S = 13085.0

PRESET_PLACES = [
    {"name": "Jaipur", "lat": 26.9124, "lon": 75.7873},
    {"name": "Delhi", "lat": 28.6139, "lon": 77.2090},
    {"name": "Kotputli", "lat": 27.7030, "lon": 76.1990},
    {"name": "Neemrana", "lat": 27.9880, "lon": 76.3860},
    {"name": "Gurugram", "lat": 28.4595, "lon": 77.0266},
    {"name": "Alwar", "lat": 27.5530, "lon": 76.6346},
    {"name": "Agra", "lat": 27.1767, "lon": 78.0081},
    {"name": "Mathura", "lat": 27.4924, "lon": 77.6737},
    {"name": "Chandigarh", "lat": 30.7333, "lon": 76.7794},
    {"name": "Ambala", "lat": 30.3782, "lon": 76.7767},
    {"name": "Lucknow", "lat": 26.8467, "lon": 80.9462},
    {"name": "Kanpur", "lat": 26.4499, "lon": 80.3319},
    {"name": "Amritsar", "lat": 31.6340, "lon": 74.8723},
    {"name": "Ludhiana", "lat": 30.9010, "lon": 75.8573},
]


def _provider() -> str:
    return os.environ.get("ROUTING_PROVIDER", "osrm").lower()


def _region() -> str | None:
    return os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION")


def _from_lonlat(coords) -> list[geo.Point]:
    return [(float(c[1]), float(c[0])) for c in coords]


def _amazon_location_route(origin: geo.Point, destination: geo.Point, waypoints: list[geo.Point]) -> dict:
    import boto3  # imported lazily so local runs work without boto3

    client = boto3.client("geo-routes", region_name=_region())
    kwargs = {
        "Origin": [origin[1], origin[0]],
        "Destination": [destination[1], destination[0]],
        "TravelMode": "Car",
        "LegGeometryFormat": "Simple",
    }
    if waypoints:
        kwargs["Waypoints"] = [{"Position": [w[1], w[0]]} for w in waypoints]
    resp = client.calculate_routes(**kwargs)
    route = resp["Routes"][0]
    lonlat: list = []
    for leg in route.get("Legs", []):
        lonlat.extend(leg.get("Geometry", {}).get("LineString", []))
    if len(lonlat) < 2:
        raise RuntimeError("Amazon Location returned no geometry")
    coords = _from_lonlat(lonlat)
    summary = route.get("Summary", {})
    distance_km = float(summary.get("Distance", 0)) / 1000 or geo.cumulative_km(coords)[-1]
    duration_s = float(summary.get("Duration", 0)) or distance_km / 60 * 3600
    return {"coords": coords, "distance_km": distance_km, "duration_s": duration_s, "provider": "Amazon Location Service"}


def _osrm_route(origin: geo.Point, destination: geo.Point, waypoints: list[geo.Point]) -> dict:
    pts = [origin, *waypoints, destination]
    path = ";".join(f"{p[1]:.6f},{p[0]:.6f}" for p in pts)
    data = get_json(
        f"https://router.project-osrm.org/route/v1/driving/{path}",
        {"overview": "full", "geometries": "geojson"},
    )
    if data.get("code") != "Ok" or not data.get("routes"):
        raise RuntimeError(f"OSRM error: {data.get('code')}")
    route = data["routes"][0]
    coords = _from_lonlat(route["geometry"]["coordinates"])
    return {
        "coords": coords,
        "distance_km": float(route["distance"]) / 1000,
        "duration_s": float(route["duration"]),
        "provider": "OSRM (OpenStreetMap)",
    }


def _bundled_route(origin: geo.Point, destination: geo.Point) -> dict:
    coords = _from_lonlat(_NH48_LONLAT)
    if geo.haversine_km(origin, coords[0]) > 25 or geo.haversine_km(destination, coords[-1]) > 25:
        raise RuntimeError("No routing provider available for this origin/destination")
    return {
        "coords": coords,
        "distance_km": geo.cumulative_km(coords)[-1],
        "duration_s": _NH48_DURATION_S,
        "provider": "Bundled NH48 corridor (offline fallback)",
    }


def get_route(origin: geo.Point, destination: geo.Point, waypoints: list[geo.Point] | None = None) -> dict:
    waypoints = waypoints or []
    attempts = []
    if _provider() == "amazon-location":
        attempts.append(("amazon-location", lambda: _amazon_location_route(origin, destination, waypoints)))
    attempts.append(("osrm", lambda: _osrm_route(origin, destination, waypoints)))
    attempts.append(("bundled", lambda: _bundled_route(origin, destination)))

    errors = []
    for name, fn in attempts:
        try:
            route = fn()
            route["coords"] = geo.thin(route["coords"], 0.3)
            return route
        except Exception as exc:  # provider failures fall through to the next provider
            log.warning("routing provider %s failed: %s", name, exc)
            errors.append(f"{name}: {exc}")
    raise RuntimeError("Could not calculate a route (" + "; ".join(errors) + ")")


def _amazon_location_geocode(query: str) -> list[dict]:
    import boto3

    client = boto3.client("geo-places", region_name=_region())
    resp = client.geocode(QueryText=query, MaxResults=5, Filter={"IncludeCountries": ["IND"]})
    out = []
    for item in resp.get("ResultItems", []):
        pos = item.get("Position")
        if pos:
            out.append({"name": item.get("Title", query), "lat": pos[1], "lon": pos[0]})
    return out


def _nominatim_geocode(query: str) -> list[dict]:
    data = get_json(
        "https://nominatim.openstreetmap.org/search",
        {"q": query, "format": "json", "countrycodes": "in", "limit": 5},
    )
    return [{"name": d.get("display_name", query), "lat": float(d["lat"]), "lon": float(d["lon"])} for d in data]


def search_places(query: str) -> list[dict]:
    q = query.strip()
    if not q:
        return PRESET_PLACES
    if len(q) > 100:
        raise ValueError("query too long")
    presets = [p for p in PRESET_PLACES if p["name"].lower().startswith(q.lower())]
    if presets:
        return presets
    try:
        if _provider() == "amazon-location":
            return _amazon_location_geocode(q)
        return _nominatim_geocode(q)
    except Exception as exc:
        log.warning("geocoding failed: %s", exc)
        return []
