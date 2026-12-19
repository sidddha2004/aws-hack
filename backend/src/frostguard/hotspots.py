"""Historical accident hotspots.

IMPORTANT: the entries below are ILLUSTRATIVE placeholders positioned on towns along
NH48 so the demo has something to show. They are NOT verified black-spot locations.
Replace them with entries from MoRTH / state PWD black-spot lists (with the source
document recorded in `source`) before presenting them as real.
"""

from __future__ import annotations

from . import geo

ILLUSTRATIVE = "Illustrative placeholder - replace with MoRTH black-spot data"

HOTSPOTS = [
    {"id": "hs-shahpura", "name": "Shahpura stretch", "lat": 27.3880, "lon": 75.9590, "weight": 55,
     "note": "Placeholder: highway passes through a busy town section", "source": ILLUSTRATIVE, "verified": False},
    {"id": "hs-kotputli", "name": "Kotputli stretch", "lat": 27.7030, "lon": 76.1990, "weight": 80,
     "note": "Placeholder: heavy truck traffic and winter fog exposure", "source": ILLUSTRATIVE, "verified": False},
    {"id": "hs-behror", "name": "Behror stretch", "lat": 27.8890, "lon": 76.2860, "weight": 60,
     "note": "Placeholder: frequent crossings and roadside activity", "source": ILLUSTRATIVE, "verified": False},
    {"id": "hs-shahjahanpur", "name": "Shahjahanpur border", "lat": 28.0050, "lon": 76.4280, "weight": 65,
     "note": "Placeholder: state border slowdown and merging traffic", "source": ILLUSTRATIVE, "verified": False},
    {"id": "hs-dharuhera", "name": "Dharuhera stretch", "lat": 28.2050, "lon": 76.7970, "weight": 70,
     "note": "Placeholder: industrial traffic in low-lying fog area", "source": ILLUSTRATIVE, "verified": False},
    {"id": "hs-manesar", "name": "Manesar stretch", "lat": 28.3540, "lon": 76.9380, "weight": 50,
     "note": "Placeholder: dense mixed traffic", "source": ILLUSTRATIVE, "verified": False},
]

# Towns used only to give segments a readable name.
TOWNS = [
    ("Jaipur", 26.9124, 75.7873), ("Amer", 26.9855, 75.8513), ("Chandwaji", 27.1650, 75.9450),
    ("Shahpura", 27.3880, 75.9590), ("Paota", 27.5280, 76.0680), ("Kotputli", 27.7030, 76.1990),
    ("Behror", 27.8890, 76.2860), ("Neemrana", 27.9880, 76.3860), ("Shahjahanpur", 28.0050, 76.4280),
    ("Bawal", 28.0790, 76.5830), ("Rewari", 28.1990, 76.6190), ("Dharuhera", 28.2050, 76.7970),
    ("Manesar", 28.3540, 76.9380), ("Gurugram", 28.4595, 77.0266), ("Delhi", 28.6139, 77.2090),
    ("Alwar", 27.5530, 76.6346), ("Dausa", 26.8930, 76.3370), ("Agra", 27.1767, 78.0081),
    ("Mathura", 27.4924, 77.6737), ("Palwal", 28.1487, 77.3320), ("Faridabad", 28.4089, 77.3178),
    ("Sonipat", 28.9931, 77.0151), ("Panipat", 29.3909, 76.9635), ("Karnal", 29.6857, 76.9905),
    ("Kurukshetra", 29.9695, 76.8783), ("Ambala", 30.3782, 76.7767), ("Chandigarh", 30.7333, 76.7794),
    ("Ludhiana", 30.9010, 75.8573), ("Jalandhar", 31.3260, 75.5762), ("Amritsar", 31.6340, 74.8723),
    ("Aligarh", 27.8974, 78.0880), ("Etawah", 26.7856, 79.0158), ("Kanpur", 26.4499, 80.3319),
    ("Lucknow", 26.8467, 80.9462),
]


def nearest_town(p: geo.Point, max_km: float = 20.0) -> str | None:
    best = min(TOWNS, key=lambda t: geo.haversine_km(p, (t[1], t[2])))
    return best[0] if geo.haversine_km(p, (best[1], best[2])) <= max_km else None


def for_segment(coords: list[geo.Point], radius_km: float = 2.0) -> tuple[list[dict], dict]:
    hits = [h for h in HOTSPOTS if geo.distance_to_polyline_km((h["lat"], h["lon"]), coords) <= radius_km]
    if not hits:
        return [], {"score": 0.0, "reasons": []}
    top = max(hits, key=lambda h: h["weight"])
    label = "historical accident hotspot" + ("" if top["verified"] else " (illustrative data)")
    return hits, {"score": float(top["weight"]), "reasons": [f"{top['name']}: {label}"]}
