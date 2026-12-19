from __future__ import annotations

from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30), name="IST")


def now_ist() -> datetime:
    return datetime.now(IST)


def parse_departure(value: object) -> datetime:
    """Parse an ISO timestamp from the client. Naive values are treated as IST."""
    if value in (None, ""):
        return now_ist()
    if not isinstance(value, str) or len(value) > 40:
        raise ValueError("departure must be an ISO-8601 string")
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("departure must be an ISO-8601 string") from None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=IST)
    dt = dt.astimezone(IST)
    now = now_ist()
    if dt < now - timedelta(hours=6) or dt > now + timedelta(hours=60):
        raise ValueError("departure must be within the next 60 hours")
    return dt


def iso(dt: datetime) -> str:
    return dt.astimezone(IST).isoformat(timespec="minutes")
