"""Small geometry helpers. Points are (lat, lon) tuples throughout the backend."""

from __future__ import annotations

import math

EARTH_RADIUS_KM = 6371.0088

# Rough bounding box for India, used to reject obviously wrong coordinates.
INDIA_BBOX = (6.0, 38.5, 68.0, 98.0)  # min_lat, max_lat, min_lon, max_lon

Point = tuple[float, float]


def haversine_km(a: Point, b: Point) -> float:
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(h))


def interpolate(a: Point, b: Point, t: float) -> Point:
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def densify(coords: list[Point], step_km: float = 0.5) -> list[Point]:
    """Insert points so no two consecutive points are more than step_km apart."""
    if len(coords) < 2:
        return list(coords)
    out: list[Point] = [coords[0]]
    for a, b in zip(coords, coords[1:]):
        d = haversine_km(a, b)
        n = max(1, math.ceil(d / step_km))
        for i in range(1, n + 1):
            out.append(interpolate(a, b, i / n))
    return out


def thin(coords: list[Point], min_step_km: float = 0.3) -> list[Point]:
    """Drop points closer than min_step_km to the previous kept point."""
    if len(coords) < 3:
        return list(coords)
    out = [coords[0]]
    for p in coords[1:-1]:
        if haversine_km(out[-1], p) >= min_step_km:
            out.append(p)
    out.append(coords[-1])
    return out


def cumulative_km(coords: list[Point]) -> list[float]:
    acc = [0.0]
    for a, b in zip(coords, coords[1:]):
        acc.append(acc[-1] + haversine_km(a, b))
    return acc


def distance_to_polyline_km(p: Point, coords: list[Point]) -> float:
    """Approximate distance from p to a densified polyline (nearest vertex)."""
    return min(haversine_km(p, c) for c in coords) if coords else float("inf")


def in_india(lat: float, lon: float) -> bool:
    min_lat, max_lat, min_lon, max_lon = INDIA_BBOX
    return min_lat <= lat <= max_lat and min_lon <= lon <= max_lon


def parse_point(obj: object, field: str) -> Point:
    """Validate a {"lat": .., "lon": ..} object from untrusted input."""
    if not isinstance(obj, dict):
        raise ValueError(f"{field} must be an object with lat and lon")
    try:
        lat = float(obj["lat"])
        lon = float(obj["lon"])
    except (KeyError, TypeError, ValueError):
        raise ValueError(f"{field} must contain numeric lat and lon") from None
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise ValueError(f"{field} coordinates must be finite")
    if not in_india(lat, lon):
        raise ValueError(f"{field} must be inside India")
    return (lat, lon)
