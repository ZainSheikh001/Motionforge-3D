"""Time helpers — every stored timestamp is timezone-aware UTC (TIMESTAMPTZ, migration 010) and
every API timestamp is ISO 8601 with 'Z'. Local calendar days use the session's own timezone."""
from datetime import datetime, timezone


def utcnow() -> datetime:
    """Aware UTC now (never naive)."""
    return datetime.now(timezone.utc)


def as_utc(dt: datetime | None) -> datetime | None:
    """Aware UTC; a naive value is taken to be UTC (rows written before migration 010)."""
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def iso(dt: datetime | None) -> str | None:
    """ISO 8601 in UTC with a 'Z' suffix, e.g. 2026-10-14T18:47:08.245Z."""
    if dt is None:
        return None
    s = as_utc(dt).isoformat(timespec="milliseconds")
    return s.replace("+00:00", "Z")
