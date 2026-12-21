"""Move the DEMO account's sample data to the 14 days before an evaluation day (demo@motionforge.local only).

Why: the demo's weekly review shows "Level up: Start → Build" only when its last two weeks of sample workouts are
recent. This keeps the demo "fresh" on the day it is shown.

How (no duplicates; XP by the existing ledger rules):
  1. lists the demo's sample data through the API: sessions (app_version "demo-seed"), meals ("demo-seed") and
     weight logs (the demo account has no other weights);
  2. --yes: deletes them through the app's own endpoints (DELETE /sessions/{id} → the existing ledger revokes their
     XP and badges; DELETE /meals/{id}; DELETE /weights/{date});
  3. removes the demo's weekly review and weekly-review changes for the evaluation week (any status), clears its
     saved level (back to Start, from its 3 plan days) and its pain check-ins (injury module), so the review and the
     body check run again on the fresh data;
  4. re-creates the same 2 weeks with scripts/seed_nutrition_demo.py --today <evaluation day> (new ids, derived from
     the new dates; session XP awarded by the existing rules).
Only demo@motionforge.local is touched; the script refuses if the API and DATABASE_URL disagree about that account.

  # 1. dry run (read-only): shows what would change
  MF_DEMO_PASSWORD=<shared privately> venv/Scripts/python scripts/refresh_demo_dates.py --api http://127.0.0.1:8000/api/v1 --eval-date 2026-12-05
  # 2. ON the evaluation day, before the demo: back up (scripts/backup_db.py), then the real run (refused on other days)
  MF_DEMO_PASSWORD=<shared privately> venv/Scripts/python scripts/refresh_demo_dates.py --api http://127.0.0.1:8000/api/v1 --eval-date 2026-12-05 --yes
"""
import argparse
import os
import subprocess
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
EMAIL = "demo@motionforge.local"
TAG = "demo-seed"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://127.0.0.1:8000/api/v1")
    ap.add_argument("--eval-date", required=True, help="the day the demo will be shown (YYYY-MM-DD, Asia/Karachi)")
    ap.add_argument("--yes", action="store_true", help="really change the data (default: dry run)")
    a = ap.parse_args()
    ev = date.fromisoformat(a.eval_date)
    pw = os.environ.get("MF_DEMO_PASSWORD") or sys.exit("Set MF_DEMO_PASSWORD.")
    from datetime import datetime
    from zoneinfo import ZoneInfo
    today = datetime.now(ZoneInfo("Asia/Karachi")).date()
    if a.yes and ev != today:
        # the sample's latest workout is at 18:00 the day before the evaluation day: run ON the evaluation day
        sys.exit(f"Run the real refresh ON the evaluation day (today is {today}, --eval-date is {ev}). A dry run works any day.")

    from sqlalchemy import select, text
    from app.database import SessionLocal, engine
    from app.users.models import User
    db = SessionLocal()
    uid = db.execute(select(User.id).where(User.email == EMAIL)).scalar_one_or_none()
    if uid is None:
        sys.exit("The demo account doesn't exist in this database.")
    c = httpx.Client(base_url=a.api, timeout=120)
    tok = c.post("/auth/login", json={"email": EMAIL, "password": pw}).raise_for_status().json()["access_token"]
    c.headers["Authorization"] = f"Bearer {tok}"
    me = c.get("/auth/me").raise_for_status().json()
    if me["email"] != EMAIL or str(me["id"]) != str(uid):
        sys.exit("The API's account is not the database's demo account: refusing.")
    print(f"database host {engine.url.host} · API {a.api} · demo {uid} · evaluation day {ev}")

    # 1 · what is there now (sample data only)
    sessions, page = [], 1
    while True:
        r = c.get("/sessions", params={"limit": 100, "page": page}).raise_for_status().json()
        sessions += r["items"]
        if len(sessions) >= r.get("total", 0) or not r["items"]:
            break
        page += 1
    tagged = []
    for s in sessions:
        d = c.get(f"/sessions/{s['id']}").raise_for_status().json()
        if d.get("app_version") == TAG:
            tagged.append(d)
    others = len(sessions) - len(tagged)
    # the meal list doesn't return app_version: the tagged meal ids come from the database (demo rows only)
    meals = [dict(id=str(r.id), local_date=r.local_date.isoformat()) for r in db.execute(text(
        "SELECT id, local_date FROM meal_logs WHERE user_id = :u AND app_version = :t ORDER BY local_date"), {"u": uid, "t": TAG})]
    weights = c.get("/weights").raise_for_status().json()["items"]
    ws = ev - timedelta(days=ev.weekday())
    review = db.execute(text("SELECT outcome, message FROM weekly_reviews WHERE user_id = :u AND week_start = :w"),
                        {"u": uid, "w": ws}).first()

    days = sorted({s["started_at"][:10] for s in tagged})
    print(f"\nNOW   sessions {len(tagged)} sample (+{others} other, kept) on {len(days)} days {days[0] if days else '-'} … {days[-1] if days else '-'}")
    print(f"      meals {len(meals)} on {len({m['local_date'] for m in meals})} days; weights {len(weights)}"
          f" {weights[0]['date'] if weights else '-'} … {weights[-1]['date'] if weights else '-'}")
    print(f"      weekly review for the week of {ws}: {review.outcome + ' - ' + review.message[:70] if review else 'none yet'}")
    print("      sessions per exercise:", dict(Counter(s["exercise_type"] for s in tagged)))
    print(f"\nAFTER the same 2 weeks, anchored to {ev}: workouts on {ev - timedelta(days=1)}, {ev - timedelta(days=2)}, "
          f"{ev - timedelta(days=4)} (this week) and {ev - timedelta(days=8)}, {ev - timedelta(days=9)}, {ev - timedelta(days=11)} (the week before);"
          f" meals on the 14 days up to {ev}; weights every 2 days")
    print("      → the weekly review on the evaluation day: Start, 3 of 3 sessions twice at ~86–89 % form, no pain → 'Level up: Start → Build'")
    print("      → body check (injury module): knee Medium (~35, 'knee caved in on 21 of 48 squat reps this week'),"
          " back / shoulder Low; the demo's pain check-ins are cleared; consent stays given (the seed re-gives it)")
    print("      → with the `injury` flag on, the level up says: 'Squats stay at 2 × 8 while knee form risk is Medium.' (R1)")
    if others:
        print(f"      NOTE: {others} session(s) without the demo tag are left as they are")
    if not a.yes:
        print("\nDry run only. Back up, then re-run with --yes.")
        return

    # 2 · delete through the app (ledger rules revoke XP / badges)
    for s in tagged:
        c.delete(f"/sessions/{s['id']}").raise_for_status()
    for m in meals:
        c.delete(f"/meals/{m['id']}").raise_for_status()
    for w in weights:
        c.delete(f"/weights/{w['date']}").raise_for_status()
    # 3 · the evaluation week's review runs again on the fresh data (demo rows only)
    # (any status: a level-up approved while rehearsing would otherwise block this week's fresh suggestion), and the
    # demo's saved level is cleared, so the level reads from its 3 plan days again: Start
    db.execute(text("DELETE FROM plan_adjustments WHERE user_id = :u AND week_start = :w AND rule LIKE 'weekly_%'"),
               {"u": uid, "w": ws})
    db.execute(text("DELETE FROM weekly_reviews WHERE user_id = :u AND week_start = :w"), {"u": uid, "w": ws})
    db.execute(text("UPDATE user_preferences SET level = NULL WHERE user_id = :u"), {"u": uid})
    # injury module: the demo's pain check-ins (a rehearsal check-in would leave exercises paused on the demo day)
    db.execute(text("DELETE FROM pain_checkins WHERE user_id = :u"), {"u": uid})
    db.commit()
    db.close()
    print(f"deleted {len(tagged)} sessions, {len(meals)} meals, {len(weights)} weights; cleared the review for the week of {ws}")
    # 4 · re-create, anchored to the evaluation day
    r = subprocess.run([sys.executable, str(Path(__file__).with_name("seed_nutrition_demo.py")), "--yes", "--api", a.api,
                        "--today", ev.isoformat()], env=os.environ.copy())
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
