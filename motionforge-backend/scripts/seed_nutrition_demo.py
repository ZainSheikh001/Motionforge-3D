"""Nutrition demo data — ONE clearly named demo account, never a real user (Checkpoint 5b).

demo@motionforge.local ("Demo user") gets 2 weeks of SAMPLE data through the real API, so the food log,
targets, Journey and the Adaptive Coach have something to show in a demo:
  - profile (age 28, 168 cm, 66 kg, Gym, beginner, strength, 3 days a week → level Start) and the health check (all "no")
  - the nutrition layer ON and set up (Checkpoint 6a): South Asian + global basics, halal, 07:00 wake, work 9–17,
    meals 8 / 13 / 20, preferred workout 18:00 → its suggested window
  - 3 meals a day for the last 14 days (South Asian dishes from the food table), except today: breakfast + lunch
  - a weight log every 2 days, drifting down slowly (about −0.3 % a week)
  - workouts: every planned set of squats reached on 2 of the last 7 days at about 92 % form (→ the Coach
    suggests +2 reps), plus a few other sessions; all as plan sets, saved through POST /sessions/complete

THIS IS DEMO DATA: every record is made up by this script (app_version "demo-seed").

The login itself is created with the existing demo helper (scripts/seed_demo_user._account), because
registration rejects reserved domains such as .local on purpose; everything else goes through the API.
Only demo@motionforge.local is ever touched. Re-running is safe: meals / weights have a fixed id per day (nothing saved twice), and workouts are only added
when the account has no sample sessions in the last 14 days.

  MF_DEMO_PASSWORD=<shared privately> venv/Scripts/python scripts/seed_nutrition_demo.py --yes --api http://127.0.0.1:8000/api/v1
"""
import argparse
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

EMAIL = "demo@motionforge.local"
NAME = "Demo user"
TZ = "Asia/Karachi"
NS = uuid.uuid5(uuid.NAMESPACE_DNS, "nutrition-demo.motionforge.local")
MEALS = [  # (meal type, hour, [(food_id, grams)])
    ("breakfast", 8, [("paratha", 100), ("omelette", 110), ("tea", 250)]),
    ("lunch", 13, [("chicken_biryani", 350), ("yogurt_raita", 100)]),
    ("dinner", 20, [("roti", 120), ("chicken_karahi", 250), ("daal_masoor", 200), ("salad", 100)]),
]
SCALE = [0.95, 1.0, 0.9, 1.05, 1.0, 0.92, 1.08, 0.97, 1.0, 0.9, 1.02, 0.96, 1.04, 0.98]
TARGET = {"sets": 3, "reps": 8, "rest_s": 90}           # Gym beginner, week 1 (utils/workoutPlanGenerator)


def sid(*parts) -> str:
    return str(uuid.uuid5(NS, "|".join(map(str, parts))))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--yes", action="store_true", help="really write (to the API and DATABASE_URL it uses)")
    ap.add_argument("--api", default="http://127.0.0.1:8000/api/v1")
    ap.add_argument("--today", default=None, help="anchor the 2 weeks of sample data to this local day (YYYY-MM-DD); "
                                                  "used by scripts/refresh_demo_dates.py")
    a = ap.parse_args()
    if not a.yes:
        sys.exit("Writes demo data for demo@motionforge.local. Re-run with --yes.")

    from app.database import SessionLocal, engine
    from seed_demo_user import DEMO_PASSWORD, _account
    print(f"database host {engine.url.host}, API {a.api}")
    db = SessionLocal()
    try:
        user = _account(db, EMAIL, NAME)                   # the login only (registration refuses .local)
        user_id = str(user.id)
    finally:
        db.close()

    c = httpx.Client(base_url=a.api, timeout=60)
    tok = c.post("/auth/login", json={"email": EMAIL, "password": DEMO_PASSWORD}).raise_for_status().json()["access_token"]
    c.headers["Authorization"] = f"Bearer {tok}"
    # injury module (D1): the demo has given its consent, so its first pain check-in works on the demo day
    r = c.post("/injury/consent")
    print("injury consent:", "given" if r.status_code == 200 else f"not available ({r.status_code}: migration 024 not applied?)")
    me = c.get("/auth/me").raise_for_status().json()
    # the API must be using the same database as DATABASE_URL, and this account only
    if me["email"] != EMAIL or str(me["id"]) != user_id:
        sys.exit(f"The API's account ({me.get('email')}, {me.get('id')}) is not the one just created ({user_id}): refusing.")

    prof = {"full_name": NAME, "age": 28, "height_cm": 168, "weight_kg": 66, "fitness_level": "beginner"}
    r = c.put("/profile/me", json=prof)
    if r.status_code == 404:
        r = c.post("/profile/me", json=prof)
    r.raise_for_status()
    c.patch("/profile/me/mode", json={"preferred_mode": "gym"}).raise_for_status()
    c.patch("/profile/me/preferences", json={"workout_goal": "strength", "days_per_week": 3, "fitness_level": "beginner"}).raise_for_status()   # level Start (Checkpoint 6c)
    c.put("/nutrition/screening", json={"currently_active": True, "symptoms": False, "known_disease": False}).raise_for_status()
    # Checkpoint 6a: the nutrition layer is ON for the demo account (OFF by default for everyone else), set up
    r = c.put("/preferences", json={"nutrition_enabled": True, "cuisines": ["south_asian", "global_basics"], "diet_rules": ["halal"],
                                    "wake_time": "07:00", "work_start": "09:00", "work_end": "17:00",
                                    "meal_times": ["08:00", "13:00", "20:00"], "workout_time": "18:00", "coaching_style": "guided"})
    if r.status_code != 404:                               # the API predates migration 020: skip, the rest still works
        r.raise_for_status()
        win = c.post("/preferences/workout-window", json={"wake_time": "07:00", "work_start": "09:00", "work_end": "17:00",
                                                          "meal_times": ["08:00", "13:00", "20:00"], "workout_time": "18:00",
                                                          "session_min": 20}).raise_for_status().json()
        for step in ("goal", "food", "routine"):
            c.put("/preferences", json={"step": step}).raise_for_status()
        c.put("/preferences", json={"step": "window", "workout_window": {**win, "edited": False}, "finish": True}).raise_for_status()

    foods = c.get("/nutrition/foods").raise_for_status().json()
    foods = {f["id"]: f for f in (foods["foods"] if isinstance(foods, dict) else foods)}

    def item(fid, g):
        f = foods[fid]
        v = lambda k: round(float(f[k]) * g / 100, 1)  # noqa: E731  — exactly as the app computes nutrients
        return dict(food_id=fid, grams=g, kcal=v("kcal_100g"), protein=v("protein_100g"), carbs=v("carbs_100g"), fat=v("fat_100g"),
                    fiber=None if f.get("fiber_100g") is None else v("fiber_100g"), name_source="text",
                    portion_source="default_serving", confidence=None)

    tz = ZoneInfo(TZ)
    today = date.fromisoformat(a.today) if a.today else datetime.now(tz).date()
    meals = 0
    for k in range(14):
        d = today - timedelta(days=k)
        for mtype, hour, its in (MEALS[:2] if k == 0 else MEALS):
            at = datetime(d.year, d.month, d.day, hour, tzinfo=tz)
            if at > datetime.now(tz):
                continue
            body = dict(client_meal_id=sid("meal", d, mtype), eaten_at=at.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
                        timezone=TZ, local_date=d.isoformat(), meal_type=mtype, mode="text", app_version="demo-seed",
                        items=[item(fid, round(g * SCALE[k])) for fid, g in its])
            r = c.post("/meals", json=body)
            if r.status_code not in (200, 201):
                r.raise_for_status()
            meals += 1

    weights = 0
    for k in range(14, -1, -2):                            # every 2 days, −0.3 % a week
        kg = round(66.4 - 0.03 * (14 - k), 1)
        c.put(f"/weights/{(today - timedelta(days=k)).isoformat()}", json={"kg": kg}).raise_for_status()
        weights += 1

    def knee_errors(ex: str, i: int, day: date) -> list:
        """DEMO DATA (injury module): ONE region at Medium — the knee. Squat reps 1–3 of every set: knee caving and
        a heel lifting (3 in a row → the body check's streak flags); the day before the evaluation day one more
        knee-caving rep, so "knee caved in" is this week's top fault. Everything else stays clean.
        Body check (tracker run on these sessions, injury load rules 2026-12-05 — only sessions that cover a region
        count): knee 46.2 (Medium), back / shoulder Low; "knee caved in on 21 of 48 squat reps this week". Uneven
        knees were dropped on 2026-12-05: with them the fixed tracker read knee 66.2 (High). The saved scores and
        each record's own injury summary are unchanged. Checked on a LOCAL database: tests/test_demo_injury_seed.py."""
        if ex != "squat":
            return []
        e = lambda k, ms: dict(key=k, first_ms=300, peak_severity=1.2, duration_ms=ms)   # noqa: E731
        if i < 3:
            return [e("knee_valgus", 1500), e("heel_lift_left", 900)]
        if i == 5 and day == today - timedelta(days=1):
            return [e("knee_valgus", 1200)]
        return []

    def session(day: date, hour: int, ex: str, set_no: int, group: str, acc: float, reached=True):
        n = TARGET["reps"] if reached else 5
        start = datetime(day.year, day.month, day.day, hour, 5 * set_no, tzinfo=tz).astimezone(timezone.utc)
        if start > datetime.now(timezone.utc):
            return                                         # never a session in the future
        reps = [dict(rep_number=i + 1, valid=True, accuracy_score=acc, duration_ms=2100, key_metric=96.0,
                     side="body", errors=knee_errors(ex, i, day)) for i in range(n)]
        rec = dict(client_session_id=sid("session", day, ex, set_no), started_at=start.isoformat().replace("+00:00", "Z"),
                   ended_at=(start + timedelta(minutes=4)).isoformat().replace("+00:00", "Z"), timezone=TZ,
                   duration_seconds=240, active_seconds=150, mode="gym", exercise_type=ex,
                   camera_view="front" if ex in ("squat", "dumbbell_side_bend") else "side", plan=None,   # knee checks need front-on
                   reps_valid=n, reps_rejected=0, rejected_reasons={}, accuracy_avg=acc, accuracy_best_rep=acc, reps=reps,
                   error_counts={}, mismatch_episodes=[], injury={"overall_score": 0, "overall_level": "LOW", "regions": {}, "flags": []},
                   outcome="completed", outcome_reason=None, app_version="demo-seed",
                   target=TARGET, source="plan", set_number=set_no, target_reached=reached, group_id=group)
        r = c.post("/sessions/complete", json=rec)
        if r.status_code not in (200, 201):
            r.raise_for_status()
        return True

    sessions = 0
    # session ids depend on the day, so a re-run on a LATER day would add a second history (seen 2026-11-29):
    # only seed workouts when the demo account has no sessions in the last 14 days
    recent = c.get("/sessions", params={"limit": 100, "from": (today - timedelta(days=14)).isoformat()}).raise_for_status().json()
    if recent.get("items"):                       # (the demo account only ever has sample sessions)
        plan_days = []
        print("workouts: sample sessions already present in the last 14 days, none added")
    else:
        plan_days = None
    plan = [  # (days ago, exercise, accuracy, sets reached)
        (1, "squat", 92.0, 3), (4, "squat", 91.0, 3),                      # this week: ready → +2 reps
        (2, "dumbbell_bicep_curl", 86.0, 2), (2, "pushup", 84.0, 3),
        (8, "squat", 88.0, 3), (9, "dumbbell_bent_over_row", 85.0, 3), (11, "squat", 86.0, 2),
    ]
    for ago, ex, acc, reached in (plan if plan_days is None else plan_days):
        d = today - timedelta(days=ago)
        g = sid("group", d, ex)
        for n in range(1, 4):
            sessions += 1 if session(d, 18, ex, n, g, acc, reached=n <= reached) else 0

    print(f"demo data for {EMAIL}: {meals} meals, {weights} weights, {sessions} sessions (all marked app_version demo-seed)")
    print(f"login: {EMAIL} (password: the MF_DEMO_PASSWORD you set)")


if __name__ == "__main__":
    main()
