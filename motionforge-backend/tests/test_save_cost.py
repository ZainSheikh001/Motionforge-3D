"""SQL round trips decide speed on the Supabase link (~280 ms each from Pakistan, ~4 s per new
connection).
  * 14 Oct: the summary stayed "XP pending" — the save must answer well inside the app's timeout.
  * 15 Oct: the Dashboard level card sometimes never loaded — GET /gamification/me ran the full
    sync (with writes) on every read (~17 statements). With nothing to sync it is now a short,
    write-free read."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import event

from app.database import engine
from tests.conftest import make_record

NOW = datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)


def count_statements(fn):
    seen = []
    listener = lambda conn, cursor, statement, *a: seen.append(statement.lstrip().split(None, 1)[0].upper())  # noqa: E731
    event.listen(engine, "before_cursor_execute", listener)
    try:
        fn()
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    return seen


def test_save_and_me_use_a_bounded_number_of_queries(client, user):
    _, h = user
    for d in range(30, 0, -1):                       # a month of history: 30 sessions, ~5 weeks
        client.post("/api/v1/sessions/complete", json=make_record(NOW - timedelta(days=d)), headers=h)
    save = count_statements(lambda: client.post("/api/v1/sessions/complete", json=make_record(NOW - timedelta(minutes=5)), headers=h))
    first = count_statements(lambda: client.get("/api/v1/gamification/me?tz=Asia/Karachi", headers=h))
    again = count_statements(lambda: client.get("/api/v1/gamification/me?tz=Asia/Karachi", headers=h))
    print(f"\nstatements: save {len(save)}, first me {len(first)}, me {len(again)}")
    assert len(save) <= 40, len(save)
    assert len(again) <= 10, again
    writes = [s for s in again if s in ("INSERT", "UPDATE", "DELETE", "SAVEPOINT")]
    assert writes == [], writes                        # nothing to sync → no writes at all


def test_me_still_syncs_when_something_needs_it(client, user, db):
    """A session saved without an award (e.g. before gamification) is still picked up by GET /me."""
    from sqlalchemy import text
    u, h = user
    client.post("/api/v1/sessions/complete", json=make_record(NOW - timedelta(hours=2)), headers=h)
    db.execute(text("DELETE FROM xp_events WHERE user_id = :u"), {"u": u.id})
    db.commit()
    m = client.get("/api/v1/gamification/me?tz=UTC", headers=h).json()
    assert m["xp_points"] > 0 and m["total_sessions"] == 1
