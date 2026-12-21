"""Bug (e2e 14 Oct): a session just finished showed "5 h ago" — timestamps were stored naive and
returned without an offset, so the browser read UTC as local time. Now: TIMESTAMPTZ columns
(migration 010), every API timestamp ISO 8601 with 'Z', local days in the session's own zone."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from tests.conftest import make_record


def _utc(s: str) -> datetime:
    assert s.endswith("Z"), f"no UTC marker: {s}"
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def test_session_timestamps_are_utc_with_z(client, user):
    _, h = user
    started = datetime(2026, 10, 14, 18, 47, 8, 245000)      # = 23:47 in Karachi
    body = client.post("/api/v1/sessions/complete", json=make_record(started, tz="Asia/Karachi"), headers=h).json()
    assert _utc(body["started_at"]) == started.replace(tzinfo=timezone.utc)
    assert _utc(body["ended_at"]) == (started + timedelta(minutes=5)).replace(tzinfo=timezone.utc)
    row = client.get("/api/v1/sessions", headers=h).json()["items"][0]
    assert _utc(row["started_at"]) == started.replace(tzinfo=timezone.utc)
    detail = client.get(f"/api/v1/sessions/{body['id']}", headers=h).json()
    assert _utc(detail["started_at"]) == started.replace(tzinfo=timezone.utc)
    ov = client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()
    assert _utc(ov["recent_sessions"][0]["started_at"]) == started.replace(tzinfo=timezone.utc)


def test_gamification_timestamps_are_utc_with_z(client, user):
    _, h = user
    client.post("/api/v1/sessions/complete", json=make_record(datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=1)), headers=h)
    g = client.get("/api/v1/gamification/me?tz=Asia/Karachi", headers=h).json()
    assert all(_utc(e["created_at"]) for e in g["recent_xp_events"])
    assert all(_utc(c["ends_at"]) for c in g["active_challenges"])
    assert _utc(next(b for b in g["badges"] if b["earned"])["earned_at"])


def test_columns_are_timestamptz(db):
    rows = dict(db.execute(text("""
        SELECT table_name || '.' || column_name, data_type FROM information_schema.columns
        WHERE (table_name, column_name) IN (('workout_sessions','started_at'), ('workout_sessions','ended_at'),
              ('xp_events','created_at'), ('user_badges','earned_at'), ('rep_data','created_at'))""")).all())
    assert rows and set(rows.values()) == {"timestamp with time zone"}, rows


def test_karachi_local_day_and_week(client, user):
    """00:30 Monday in Karachi = 19:30 UTC Sunday: it belongs to Monday's day and week."""
    _, h = user
    client.post("/api/v1/sessions/complete", json=make_record(datetime(2026, 10, 18, 19, 30), tz="Asia/Karachi"), headers=h)
    from app.analytics import service as A
    from datetime import date
    old = A._today
    A._today = lambda tz: date(2026, 10, 19)
    try:
        day = client.get("/api/v1/analytics/progress?period=day&tz=Asia/Karachi", headers=h).json()
        week = client.get("/api/v1/analytics/progress?period=week&tz=Asia/Karachi", headers=h).json()
    finally:
        A._today = old
    assert sum(b["sessions"] for b in day["buckets"]) == 1           # counted on Monday the 19th (Karachi)
    mon = next(b for b in week["buckets"] if b["sessions"])
    assert week["start"] == "2026-10-19" and mon is week["buckets"][0]
