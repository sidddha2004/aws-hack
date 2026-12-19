"""Transparent, rules-based road-risk scoring.

    R = w_fog * F + w_hist * H + w_road * S + w_time * T      (each factor 0..100)

then raised to a safety floor when a single factor is severe enough on its own
(for example, visibility under 200 m is always Critical).

The weights are starting values for calibration, not validated coefficients.
Temperature alone is never used to infer frost or ice on the road.
"""

from __future__ import annotations

from datetime import datetime

WEIGHTS = {"fog": 0.45, "history": 0.20, "road": 0.20, "time": 0.15}

LEVELS = [(76, "critical"), (51, "high"), (26, "moderate"), (0, "low")]

FOG_CODES = {45, 48}  # WMO weather codes for fog / depositing rime fog


def classify(score: float) -> str:
    for threshold, name in LEVELS:
        if score >= threshold:
            return name
    return "low"


def visibility_risk(vis_m: float | None) -> float:
    if vis_m is None:
        return 0.0
    for limit, risk in ((50, 100), (200, 90), (500, 70), (1000, 50), (2000, 30), (5000, 12)):
        if vis_m <= limit:
            return float(risk)
    return 0.0


def fog_signature(w: dict) -> tuple[float, list[str]]:
    """Score how strongly the atmosphere matches radiation-fog conditions."""
    reasons: list[str] = []
    t, td = w.get("temperature_2m"), w.get("dew_point_2m")
    rh, wind = w.get("relative_humidity_2m"), w.get("wind_speed_10m")
    low_cloud, code = w.get("cloud_cover_low"), w.get("weather_code")
    s = 0.0
    if t is not None and td is not None:
        spread = t - td
        if spread <= 1:
            s += 45
            reasons.append(f"Air is almost saturated (temperature-dew point gap {spread:.1f} °C)")
        elif spread <= 2:
            s += 30
            reasons.append(f"Small temperature-dew point gap ({spread:.1f} °C)")
        elif spread <= 3:
            s += 15
    if rh is not None:
        if rh >= 97:
            s += 30
            reasons.append(f"Very high humidity ({rh:.0f}%)")
        elif rh >= 93:
            s += 20
            reasons.append(f"High humidity ({rh:.0f}%)")
        elif rh >= 88:
            s += 10
    if wind is not None:
        if wind <= 5:
            s += 15
            reasons.append(f"Calm wind ({wind:.0f} km/h) lets fog settle")
        elif wind <= 10:
            s += 8
    if low_cloud is not None and low_cloud >= 80 and s >= 30:
        s += 10
        reasons.append(f"Low cloud/fog cover {low_cloud:.0f}%")
    if code in FOG_CODES:
        s = max(s, 85)
        reasons.append("Forecast model reports fog at this hour")
    return min(s, 100.0), reasons


def time_risk(when: datetime, is_day: int | None) -> tuple[float, str]:
    h = when.hour
    if 4 <= h < 9:
        r, why = 80.0, "Early morning: peak fog hours and low sun"
    elif h >= 22 or h < 4:
        r, why = 70.0, "Late night driving in darkness"
    elif 18 <= h < 22:
        r, why = 50.0, "Evening darkness"
    elif 9 <= h < 11 or 16 <= h < 18:
        r, why = 25.0, "Transition hours"
    else:
        r, why = 10.0, "Daylight"
    if is_day == 0 and r < 50:
        r, why = 50.0, "Dark at this hour"
    return r, why


def rain_risk(precip_mm: float | None) -> tuple[float, str | None]:
    if not precip_mm:
        return 0.0, None
    if precip_mm >= 2:
        return 40.0, f"Rain forecast ({precip_mm:.1f} mm/h): wet road surface"
    if precip_mm >= 0.5:
        return 25.0, f"Light rain forecast ({precip_mm:.1f} mm/h)"
    return 0.0, None


def score_segment(
    weather: dict | None,
    when: datetime,
    history: dict,
    reports: dict,
) -> dict:
    """Combine factor scores into a final risk score with an explanation.

    history: {"score": 0..100, "reasons": [...]}
    reports: {"score": 0..100, "reasons": [...], "floor_reason": str | None}
    """
    reasons: list[str] = []
    floors: list[tuple[int, str]] = []

    if weather:
        vis = weather.get("visibility")
        vis_r = visibility_risk(vis)
        sig, sig_reasons = fog_signature(weather)
        fog = max(vis_r, sig * 0.9)
        source = "SIMULATED demo" if weather.get("simulated") else "Forecast"
        if vis is not None and vis_r > 0:
            reasons.append(f"{source} visibility about {vis:,.0f} m")
        reasons.extend(sig_reasons)
        if vis is not None and vis <= 200:
            floors.append((76, f"Dense fog: {source.lower()} visibility 200 m or less"))
        elif vis is not None and vis <= 500:
            floors.append((51, f"Thick fog: {source.lower()} visibility 500 m or less"))
        rain, rain_reason = rain_risk(weather.get("precipitation"))
        is_day = weather.get("is_day")
    else:
        fog, rain, rain_reason, is_day = 0.0, 0.0, None, None
        reasons.append("Weather forecast unavailable for this time; score uses other factors only")

    t_risk, t_reason = time_risk(when, is_day)
    road = max(reports["score"], rain)
    if rain_reason:
        reasons.append(rain_reason)
    reasons.extend(reports["reasons"])
    reasons.extend(history["reasons"])
    if t_risk >= 50:
        reasons.append(t_reason)
    if reports.get("floor_reason"):
        floors.append((51, reports["floor_reason"]))

    factors = [
        {"key": "fog", "label": "Fog & visibility", "value": round(fog), "weight": WEIGHTS["fog"]},
        {"key": "history", "label": "Accident history", "value": round(history["score"]), "weight": WEIGHTS["history"]},
        {"key": "road", "label": "Road reports & rain", "value": round(road), "weight": WEIGHTS["road"]},
        {"key": "time", "label": "Time of day", "value": round(t_risk), "weight": WEIGHTS["time"], "detail": t_reason},
    ]
    for f in factors:
        f["contribution"] = round(f["value"] * f["weight"], 1)
    weighted = sum(f["value"] * f["weight"] for f in factors)

    floor_value, floor_reason = max(floors, default=(0, None))
    score = round(max(weighted, floor_value))
    return {
        "score": score,
        "level": classify(score),
        "weighted_score": round(weighted, 1),
        "floor": {"value": floor_value, "reason": floor_reason} if floor_value > weighted else None,
        "factors": factors,
        "reasons": reasons,
    }
