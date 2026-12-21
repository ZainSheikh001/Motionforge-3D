"""Bug (2 December 2026): a brand-new account saw "You did 0 of 5 planned sessions last week. Strong → Build?" right
after registering. The weekly review judged `today − 6 … today` without checking whether the account existed then.
Fix: no review (and nothing stored) until the user's first full plan week; the start date is the earliest of the account's
creation and its first saved workout (docs/nutrition_simple_2_plan.md, item 2)."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from tests.conftest import make_user
from tests.test_phase6b import review, setup_user, workout


def _weekly_rows(db, user_id) -> int:
    return db.execute(text("select count(*) from weekly_reviews where user_id = :u"), {"u": str(user_id)}).scalar_one()


def test_new_account_gets_no_weekly_suggestion(client, db):
    u, h = make_user()
    setup_user(client, h, days=5)                                   # 5 days a week → level Strong
    body = review(client, h)
    assert body["review"] is None
    today = datetime.now(timezone.utc).date()
    assert body["first_review_on"] == (today + timedelta(days=6)).isoformat()
    assert body["level"] == "strong"                                # the level is still shown
    assert _weekly_rows(db, u.id) == 0                              # nothing stored: the real review runs later


def test_after_one_full_week_the_review_runs(client, db):
    u, h = make_user()
    setup_user(client, h, days=5)
    db.execute(text("update users set created_at = :t where id = :u"),
               {"t": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=7), "u": str(u.id)})
    db.commit()
    body = review(client, h)
    assert body["review"] is not None and body["review"]["outcome"] == "simplify"   # a real week with 0 of 5 sessions


def test_history_older_than_the_account_still_counts(client):
    """Seeded / imported workouts (the demo) are older than the account: the review judges them as before."""
    _, h = make_user()
    setup_user(client, h, days=3)
    for d in (0, 2, 4, 7, 9, 11):
        workout(client, h, d)
    assert review(client, h)["review"]["outcome"] == "progress"


def test_six_days_after_creation_still_waits(client, db):
    u, h = make_user()
    setup_user(client, h, days=4)
    db.execute(text("update users set created_at = :t where id = :u"),
               {"t": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=5), "u": str(u.id)})
    db.commit()
    body = review(client, h)
    assert body["review"] is None and _weekly_rows(db, u.id) == 0
