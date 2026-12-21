"""One set = one workout session: the set fields round-trip, set progress comes from today's saved
sessions, a reached set counts even when short, base XP only for Set 1, and session counts are
WORKOUTS (one per group)."""
import uuid
from datetime import datetime, timedelta, timezone

from app.analytics import service as A
from app.database import SessionLocal
from app.sessions import service as S
from tests.conftest import make_record, make_user

TGT = {"sets": 3, "reps": 10, "rest_s": 90}


def reps(n, acc=92.0):
    return [{"rep_number": i + 1, "valid": True, "accuracy_score": acc, "duration_ms": 1500, "key_metric": 95.0,
             "side": "body", "errors": []} for i in range(n)]


def set_record(set_number, reached=True, *, group="g1", source="plan", target=TGT, at=None, n=None, **kw):
    n = n if n is not None else (target["reps"] if reached else target["reps"] - 3)
    return make_record(at or datetime(2026, 10, 16, 5, set_number), reps=reps(n), accuracy=92.0, target=target, source=source,
                       set_number=set_number, target_reached=reached, group_id=group, tz="Asia/Karachi", **kw)


def post(client, h, rec):
    r = client.post("/api/v1/sessions/complete", json=rec, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def progress(user, source="plan", target=TGT, now=datetime(2026, 10, 16, 9, 0, tzinfo=timezone.utc)):
    db = SessionLocal()
    try:
        return S.set_progress(db, user, "squat", source, target["sets"], target["reps"], "Asia/Karachi", now=now)
    finally:
        db.close()


def test_set_fields_save_and_read_back(client, user):
    _, h = user
    body = post(client, h, set_record(1))
    assert (body["target"], body["source"], body["set_number"], body["target_reached"], body["group_id"]) == (TGT, "plan", 1, True, "g1")
    row = client.get("/api/v1/sessions", headers=h).json()["items"][0]
    assert (row["set_number"], row["source"], row["target"]["sets"]) == (1, "plan", 3)


def test_old_sessions_without_set_fields_still_work(client, user):
    _, h = user
    body = post(client, h, make_record())
    assert body["status"] == "completed"
    assert (body["target"], body["source"], body["set_number"], body["group_id"]) == (None, None, None, None)


def test_set_progress_next_set_early_end_done_new_day(client, user):
    u, h = user
    assert progress(u)["next_set"] == 1
    post(client, h, set_record(1))
    assert progress(u)["next_set"] == 2
    post(client, h, set_record(2, reached=False))              # ended early: Set 2 not covered
    p = progress(u)
    assert (p["next_set"], p["sets_done"], p["group_id"]) == (2, 1, "g1")
    post(client, h, set_record(2))
    post(client, h, set_record(3))
    p = progress(u)
    assert (p["done"], p["next_set"], p["sets_done"]) == (True, None, 3)
    # the next local day starts again at Set 1
    assert progress(u, now=datetime(2026, 10, 17, 9, 0, tzinfo=timezone.utc))["next_set"] == 1


def test_custom_progress_is_separate_and_restarts_when_values_change(client, user):
    u, h = user
    post(client, h, set_record(1))                                             # plan
    custom = {"sets": 2, "reps": 5, "rest_s": 60}
    assert progress(u, "custom", custom)["next_set"] == 1
    post(client, h, set_record(1, group="c1", source="custom", target=custom))
    assert progress(u, "custom", custom)["next_set"] == 2
    assert progress(u, "custom", {"sets": 3, "reps": 8, "rest_s": 60})["next_set"] == 1   # changed values
    assert progress(u)["next_set"] == 2                                        # plan untouched


def test_set_progress_endpoint(client, user):
    _, h = user
    r = client.get("/api/v1/sessions/set-progress?exercise=squat&source=plan&sets=3&reps=10&tz=Asia/Karachi", headers=h)
    assert r.status_code == 200 and r.json()["next_set"] == 1
    assert client.get("/api/v1/sessions/set-progress?exercise=squat&source=challenge&sets=3&reps=10", headers=h).status_code == 422


def test_a_reached_set_counts_even_when_short(client, user):
    _, h = user
    tgt = {"sets": 3, "reps": 8, "rest_s": 90}
    body = post(client, h, set_record(1, target=tgt, active_seconds=12, outcome="completed"))
    assert body["status"] == "completed"
    assert body["gamification_events"]["xp_earned"] > 0
    # not reached and short: too short as before
    body = post(client, h, set_record(2, reached=False, target=tgt, active_seconds=12, outcome="too_short"))
    assert body["status"] == "incomplete"


def test_base_xp_only_for_set_1_and_workouts_counted_once(client, monkeypatch):
    from datetime import date
    monkeypatch.setattr(A, "_today", lambda tz: date(2026, 10, 16))
    u, h = make_user()
    xp = [post(client, h, set_record(n))["gamification_events"]["breakdown"] for n in (1, 2, 3)]
    assert [b["base"] for b in xp] == [50, 0, 0]
    assert all(b["rep_xp"] == 50 for b in xp)                                  # rep XP every set
    ov = client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()
    assert ov["total_sessions"] == 1                                           # one workout, three sets
    assert ov["total_valid_reps"] == 30
    me = client.get("/api/v1/gamification/me?tz=Asia/Karachi", headers=h).json()
    assert me["total_sessions"] == 1
    # a second exercise group = a second workout; an old session without a group = one more
    post(client, h, set_record(1, group="g2", at=datetime(2026, 10, 16, 6, 0)))
    post(client, h, make_record(datetime(2026, 10, 16, 7, 0), tz="Asia/Karachi"))
    assert client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()["total_sessions"] == 3


def test_same_reps_set_1_vs_a_plain_session_earn_the_same():
    """Set 1 of a group earns exactly what a manually ended single session with the same reps earns."""
    from app.gamification import engine as E
    plain = {"status": "completed", "accuracy_avg": 92, "reps": reps(10), "error_counts": {}}
    first = {**plain, "set_number": 1, "target_reached": True}
    assert E.compute_session_xp(plain) == E.compute_session_xp(first)
    later = E.compute_session_xp({**plain, "set_number": 2})
    assert later[0] == E.compute_session_xp(plain)[0] - 50
