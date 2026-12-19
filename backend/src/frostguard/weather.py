"""Hourly weather forecasts from Open-Meteo, batched for many points in one request.

These are numerical-model forecasts, not road-side observations. The UI labels them that way.
"""

from __future__ import annotations

import time
from datetime import datetime

from .geo import Point
from .http import get_json
from .timeutil import IST

HOURLY_VARS = [
    "temperature_2m",
    "relative_humidity_2m",
    "dew_point_2m",
    "visibility",
    "wind_speed_10m",
    "precipitation",
    "cloud_cover",
    "cloud_cover_low",
    "weather_code",
    "is_day",
]

_CACHE: dict[tuple, tuple[float, list[dict]]] = {}
_CACHE_TTL_S = 600
_MAX_POINTS_PER_CALL = 50


class Forecast:
    """Hourly series for one location."""

    def __init__(self, raw: dict):
        hourly = raw.get("hourly", {})
        self.times = [datetime.fromisoformat(t).replace(tzinfo=IST) for t in hourly.get("time", [])]
        self.series = {v: hourly.get(v, []) for v in HOURLY_VARS}
        self.elevation = raw.get("elevation")

    def at(self, when: datetime) -> dict | None:
        """Values for the hour containing `when`, or None outside the forecast window."""
        if not self.times:
            return None
        when = when.astimezone(IST)
        if when < self.times[0] or when >= self.times[-1].replace(minute=59):
            return None
        idx = max(0, min(len(self.times) - 1, int((when - self.times[0]).total_seconds() // 3600)))
        values = {v: (self.series[v][idx] if idx < len(self.series[v]) else None) for v in HOURLY_VARS}
        values["time"] = self.times[idx].isoformat(timespec="minutes")
        return values


def _fetch_batch(points: list[Point]) -> list[dict]:
    data = get_json(
        "https://api.open-meteo.com/v1/forecast",
        {
            "latitude": ",".join(f"{p[0]:.4f}" for p in points),
            "longitude": ",".join(f"{p[1]:.4f}" for p in points),
            "hourly": ",".join(HOURLY_VARS),
            "timezone": "Asia/Kolkata",
            "past_days": 1,
            "forecast_days": 3,
        },
        timeout=12.0,
    )
    return data if isinstance(data, list) else [data]


def fetch_forecasts(points: list[Point]) -> list[Forecast]:
    key = tuple((round(p[0], 3), round(p[1], 3)) for p in points)
    cached = _CACHE.get(key)
    if cached and time.time() - cached[0] < _CACHE_TTL_S:
        return [Forecast(r) for r in cached[1]]

    raw: list[dict] = []
    for i in range(0, len(points), _MAX_POINTS_PER_CALL):
        raw.extend(_fetch_batch(points[i : i + _MAX_POINTS_PER_CALL]))
    _CACHE[key] = (time.time(), raw)
    return [Forecast(r) for r in raw]
