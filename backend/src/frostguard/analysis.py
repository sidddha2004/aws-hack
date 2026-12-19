"""Route analysis: split a route into ~2 km micro-segments, score each one at the
time the driver will reach it, and compare alternative departure times.

Weather is sampled every ~15 km (Open-Meteo's model grid is a few km, so denser
sampling adds API calls but no information) and interpolated along the route.
Hotspots and driver reports are matched per micro-segment, so local hazards are
not averaged away.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

from . import ai, geo, hotspots, reports, routing, scoring
from .timeutil import iso, now_ist
from .weather import fetch_forecasts

log = logging.getLogger(__name__)

SEGMENT_KM = 2.0
WEATHER_SAMPLE_KM = 15.0
OPTION_COUNT = 10  # departure options, one per hour
LEVEL_ORDER = ["low", "moderate", "high", "critical"]
NUMERIC_WEATHER = ["temperature_2m", "relative_humidity_2m", "dew_point_2m", "visibility", "wind_speed_10m",
                   "precipitation", "cloud_cover", "cloud_cover_low"]

CORRIDORS = {
    "nh48-jaipur-delhi": {
        "id": "nh48-jaipur-delhi",
        "name": "NH48 Jaipur → Delhi",
        "origin": {"name": "Jaipur", "lat": 26.9124, "lon": 75.7873},
        "destination": {"name": "Delhi", "lat": 28.6139, "lon": 77.2090},
        "waypoints": [{"name": "Kotputli", "lat": 27.7030, "lon": 76.1990}],
    }
}

DISCLAIMERS = [
    "Weather values are Open-Meteo numerical forecasts, not road-side sensor observations.",
    "Accident hotspots are illustrative placeholders until verified MoRTH black-spot data is loaded.",
    "Driver reports are user-submitted and marked validated only when corroborated.",
    "Risk weights are initial values for calibration, not a validated accident-prediction model.",
]

SCENARIOS = {"dense-fog-demo"}
SIMULATED_DISCLAIMER = (
    "DEMO SCENARIO: weather on the middle third of the route between 04:00 and 10:00 is SIMULATED dense fog, "
    "not a real forecast."
)
INJECTED_DISCLAIMER = "DEMO: a SIMULATED fog pocket was injected at km {a:.0f}–{b:.0f}. It is not a real forecast."
MAX_INJECT_KM = 30.0


def build_segments(route: dict, seg_km: float = SEGMENT_KM) -> tuple[list[dict], list[geo.Point], list[float]]:
    """Return (segments, densified route coords, cumulative km)."""
    coords = geo.densify(route["coords"], 0.25)
    cum = geo.cumulative_km(coords)
    total = cum[-1]
    n = max(1, round(total / seg_km))
    step = total / n
    segments, start_idx = [], 0
    for i in range(n):
        end_km = step * (i + 1) if i < n - 1 else total
        end_idx = start_idx
        while end_idx < len(coords) - 1 and cum[end_idx] < end_km:
            end_idx += 1
        seg_coords = coords[start_idx : end_idx + 1]
        if len(seg_coords) < 2:
            continue
        mid = seg_coords[len(seg_coords) // 2]
        town = hotspots.nearest_town(mid)
        start_km, stop_km = cum[start_idx], cum[end_idx]
        km_label = f"km {start_km:.0f}–{stop_km:.0f}"
        segments.append({
            "id": f"seg-{len(segments)}",
            "index": len(segments),
            "name": f"Near {town} ({km_label})" if town else km_label.capitalize(),
            "start_km": round(start_km, 2),
            "end_km": round(stop_km, 2),
            "midpoint": mid,
            "coords": geo.thin(seg_coords, 0.25),
        })
        start_idx = end_idx
    return segments, coords, cum


def weather_samples(coords: list[geo.Point], cum: list[float], every_km: float = WEATHER_SAMPLE_KM) -> list[tuple[float, geo.Point]]:
    total = cum[-1]
    n = max(1, round(total / every_km))
    targets = [total * i / n for i in range(n + 1)]
    out, j = [], 0
    for t in targets:
        while j < len(cum) - 1 and cum[j] < t:
            j += 1
        out.append((cum[j], coords[j]))
    return out


def _interp_weather(sample_km: list[float], forecasts: list, km: float, eta: datetime) -> dict | None:
    """Linearly interpolate the forecast between the two samples around `km` at hour `eta`."""
    if not forecasts or forecasts[0] is None:
        return None
    hi = next((i for i, k in enumerate(sample_km) if k >= km), len(sample_km) - 1)
    lo = max(0, hi - 1)
    a, b = forecasts[lo].at(eta), forecasts[hi].at(eta)
    if a is None or b is None:
        return a or b
    span = sample_km[hi] - sample_km[lo]
    t = 0.0 if span <= 0 else min(max((km - sample_km[lo]) / span, 0.0), 1.0)
    nearer = a if t < 0.5 else b
    out = dict(nearer)
    for v in NUMERIC_WEATHER:
        if a.get(v) is not None and b.get(v) is not None:
            out[v] = round(a[v] + (b[v] - a[v]) * t, 1)
    return out


def _simulate_fog(weather: dict | None, frac: float, eta: datetime) -> dict | None:
    """Overlay simulated radiation fog on the middle of the route during early-morning hours."""
    if not (0.33 <= frac <= 0.67 and 4 <= eta.hour < 10):
        return weather
    core = 0.43 <= frac <= 0.57
    lifting = eta.hour >= 9
    return _fog_values(weather, eta, 900.0 if lifting else (150.0 if core else 400.0), lifting)


def _fog_values(weather: dict | None, eta: datetime, visibility: float, lifting: bool = False) -> dict:
    sim = dict(weather or {"time": eta.replace(minute=0).isoformat(timespec="minutes")})
    sim.update({
        "visibility": visibility,
        "temperature_2m": 7.0,
        "dew_point_2m": 6.6 if not lifting else 5.5,
        "relative_humidity_2m": 98 if not lifting else 92,
        "wind_speed_10m": 3.0,
        "cloud_cover_low": 95,
        "weather_code": 45,
        "precipitation": 0.0,
        "simulated": True,
    })
    return sim


def _parse_injection(value) -> tuple[float, float] | None:
    if value in (None, ""):
        return None
    if not isinstance(value, dict):
        raise ValueError("inject_fog must be an object with from_km and to_km")
    try:
        a, b = float(value["from_km"]), float(value["to_km"])
    except (KeyError, TypeError, ValueError):
        raise ValueError("inject_fog must contain numeric from_km and to_km") from None
    if not (0 <= a < b) or b - a > MAX_INJECT_KM:
        raise ValueError(f"inject_fog range must be increasing and at most {MAX_INJECT_KM:.0f} km")
    return a, b


def _evaluate(segments, ctx, departure: datetime, scenario: str | None, injection) -> list[dict]:
    route = ctx["route"]
    total_km = segments[-1]["end_km"] or route["distance_km"]
    out = []
    for seg in segments:
        mid_km = (seg["start_km"] + seg["end_km"]) / 2
        eta = departure + timedelta(seconds=route["duration_s"] * (mid_km / total_km))
        weather = _interp_weather(ctx["sample_km"], ctx["forecasts"], mid_km, eta)
        if scenario == "dense-fog-demo":
            weather = _simulate_fog(weather, mid_km / total_km, eta)
        if injection and injection[0] <= mid_km <= injection[1]:
            edge = min(mid_km - injection[0], injection[1] - mid_km)
            weather = _fog_values(weather, eta, 60.0 if edge >= 1.5 else 250.0)
        hs_hits, history = ctx["hotspots"][seg["id"]]
        rp_hits, rep = reports.for_segment(seg["coords"], ctx["near_reports"][seg["id"]], eta)
        result = scoring.score_segment(weather, eta, history, rep)
        out.append({
            **{k: seg[k] for k in ("id", "index", "name", "start_km", "end_km")},
            "eta": iso(eta),
            "eta_local": eta.strftime("%H:%M"),
            "weather": weather,
            "hotspots": hs_hits,
            "report_ids": [r["id"] for r in rp_hits],
            **result,
        })
    return out


def _summary(evaluated: list[dict]) -> dict:
    counts = {lvl: 0 for lvl in LEVEL_ORDER}
    km = {lvl: 0.0 for lvl in LEVEL_ORDER}
    for s in evaluated:
        counts[s["level"]] += 1
        km[s["level"]] += s["end_km"] - s["start_km"]
    worst = max(evaluated, key=lambda s: s["score"])
    return {
        "max_score": worst["score"],
        "max_level": worst["level"],
        "mean_score": round(sum(s["score"] for s in evaluated) / len(evaluated), 1),
        "counts": counts,
        "km": {k: round(v, 1) for k, v in km.items()},
        "worst_segment_id": worst["id"],
    }


def hazard_zones(evaluated: list[dict], gap_km: float = 2.0) -> list[dict]:
    """Merge consecutive High/Critical micro-segments (allowing one short gap) into zones."""
    zones: list[dict] = []
    for s in evaluated:
        if s["level"] not in ("high", "critical"):
            continue
        z = zones[-1] if zones else None
        if z and s["start_km"] - z["end_km"] <= gap_km:
            z["end_km"] = s["end_km"]
            z["segment_ids"].append(s["id"])
            z["eta_end"] = s["eta_local"]
            if s["score"] > z["max_score"]:
                z.update(max_score=s["score"], level=s["level"], worst_segment_id=s["id"], name=s["name"])
        else:
            zones.append({
                "start_km": s["start_km"], "end_km": s["end_km"], "segment_ids": [s["id"]],
                "eta_start": s["eta_local"], "eta_end": s["eta_local"], "max_score": s["score"],
                "level": s["level"], "worst_segment_id": s["id"], "name": s["name"],
            })
    for i, z in enumerate(zones):
        z["id"] = f"zone-{z['segment_ids'][0]}"
        z["index"] = i
        z["length_km"] = round(z["end_km"] - z["start_km"], 1)
        town = z["name"].split(" (")[0]
        z["name"] = f"{town} (km {z['start_km']:.0f}–{z['end_km']:.0f})"
    return zones


def _pick_best(options: list[dict]) -> dict:
    """Least critical/high distance first; then the earliest departure whose worst
    stretch is within 3 points of the lowest achievable worst-stretch score."""
    def severe(o):
        k = o["summary"]["km"]
        return (round(k["critical"]), round(k["high"]))

    least_severe = min(severe(o) for o in options)
    pool = [o for o in options if severe(o) == least_severe]
    floor = min(o["summary"]["max_score"] for o in pool)
    return next(o for o in pool if o["summary"]["max_score"] <= floor + 3)


def analyse_route(origin, destination, waypoints, departure: datetime, store, include_options: bool = True,
                  include_warning: bool = True, scenario: str | None = None, inject_fog=None) -> dict:
    if scenario is not None and scenario not in SCENARIOS:
        raise ValueError(f"scenario must be one of {sorted(SCENARIOS)}")
    injection = _parse_injection(inject_fog)

    route = routing.get_route(origin, destination, waypoints)
    segments, coords, cum = build_segments(route)
    samples = weather_samples(coords, cum)
    try:
        forecasts = fetch_forecasts([p for _, p in samples])
    except Exception as exc:
        log.warning("weather fetch failed: %s", exc)
        forecasts = [None] * len(samples)
    active = reports.active_reports(store)

    # Time-independent matching, done once and reused for every departure option.
    ctx = {
        "route": route,
        "sample_km": [k for k, _ in samples],
        "forecasts": forecasts,
        "hotspots": {s["id"]: hotspots.for_segment(s["coords"]) for s in segments},
        "near_reports": {s["id"]: reports.near_segment(s["coords"], active) for s in segments},
    }

    evaluated = _evaluate(segments, ctx, departure, scenario, injection)
    for seg, src in zip(evaluated, segments):
        seg["coords"] = [[round(p[0], 5), round(p[1], 5)] for p in src["coords"]]
    summary = _summary(evaluated)

    options = []
    if include_options:
        start = departure.replace(minute=0, second=0, microsecond=0)
        if start < departure:
            start += timedelta(hours=1)
        candidates = [departure] + [start + timedelta(hours=h) for h in range(OPTION_COUNT - 1)]
        for dep in candidates:
            # An injected pocket models fog appearing mid-drive, so it is left out of the departure comparison.
            ev = _evaluate(segments, ctx, dep, scenario, None)
            options.append({
                "departure": iso(dep),
                "departure_local": dep.strftime("%a %H:%M"),
                "arrival": iso(dep + timedelta(seconds=route["duration_s"])),
                "summary": _summary(ev),
                "is_requested": dep == departure,
            })
        best = _pick_best(options)
        for o in options:
            o["is_best"] = o is best

    warning = None
    worst = next(s for s in evaluated if s["id"] == summary["worst_segment_id"])
    if include_warning and worst["level"] in ("high", "critical"):
        warning = {"segment_id": worst["id"], **ai.driver_warning(worst)}

    disclaimers = list(DISCLAIMERS)
    if injection:
        disclaimers.insert(0, INJECTED_DISCLAIMER.format(a=injection[0], b=injection[1]))
    if scenario:
        disclaimers.insert(0, SIMULATED_DISCLAIMER)

    return {
        "generated_at": iso(now_ist()),
        "departure": iso(departure),
        "arrival": iso(departure + timedelta(seconds=route["duration_s"])),
        "route": {
            "distance_km": round(route["distance_km"], 1),
            "duration_min": round(route["duration_s"] / 60),
            "provider": route["provider"],
            "segment_km": SEGMENT_KM,
            "weather_samples": len(samples),
        },
        "summary": summary,
        "segments": evaluated,
        "zones": hazard_zones(evaluated),
        "departure_options": options,
        "warning": warning,
        "reports": active,
        "scenario": scenario,
        "injected_fog": {"from_km": injection[0], "to_km": injection[1]} if injection else None,
        "disclaimers": disclaimers,
    }


def analyse_corridor(corridor_id: str, store, departure: datetime | None = None) -> dict:
    c = CORRIDORS[corridor_id]
    pt = lambda p: (p["lat"], p["lon"])  # noqa: E731
    result = analyse_route(
        pt(c["origin"]), pt(c["destination"]), [pt(w) for w in c["waypoints"]],
        departure or now_ist(), store,
    )
    result["corridor"] = {k: c[k] for k in ("id", "name", "origin", "destination", "waypoints")}
    return result
