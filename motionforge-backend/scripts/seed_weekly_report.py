"""Weekly report test data: 11 NEW accounts (weekly-a … weekly-k@motionforge.test), LOCAL DATABASE ONLY.

  # one-time: the local database (scripts/localdb.py start) and the backend on :8001 with .env.local-test
  $env:MF_TEST_PASSWORD = "<your test password>"
  venv/Scripts/python scripts/seed_weekly_report.py            # (re)create the 10 accounts and their data
  venv/Scripts/python scripts/seed_weekly_report.py --reset    # delete ONLY the @motionforge.test accounts

Safety
  - Refuses to run unless DATABASE_URL (from .env.local-test, never .env) is on 127.0.0.1 / localhost, and the API
    is a local one that answers for the very account this script just created in that database.
  - Touches only emails ending in @motionforge.test (created here; never real or demo accounts).
  - The password comes from MF_TEST_PASSWORD; it is never printed or stored anywhere but as a hash.
Data
  - Everything except the logins goes through the app's own API (POST /sessions/complete, POST /meals with nutrients
    computed from the food table exactly as the app does, PUT /weights, the profile / preferences / nutrition
    endpoints), so it is valid like real data. app_version "weekly-seed" marks every record.
  - Dates are relative to today in Asia/Karachi: "last week" = the last completed Mon–Sun, "week before" = the one
    before it. Idempotent: every run first deletes the @motionforge.test accounts, then creates the same data
    (deterministic ids; same day → same data).
"""
from __future__ import annotations

import argparse
import os
import sys
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DOMAIN = "@motionforge.test"
TZ_NAME = "Asia/Karachi"
TZ = ZoneInfo(TZ_NAME)
LOCAL_HOSTS = {"127.0.0.1", "localhost"}
NS = uuid.uuid5(uuid.NAMESPACE_DNS, "weekly-seed.motionforge.test")
APP_VERSION = "weekly-seed"

# ── plan rules (mirror of frontend utils/workoutPlanGenerator: planDays / rotationIndex / *_WEEK_VOLUMES week 1) ──
GYM_DAYS = {"upper": ["dumbbell_bicep_curl", "dumbbell_shoulder_press", "pushup"], "lower": ["squat", "dumbbell_side_bend"]}
ATHLETE_DAYS = {"a": ["pushup", "squat"], "b": ["dumbbell_shoulder_press", "dumbbell_side_bend", "pushup"], "c": ["squat", "pushup"]}
ROTATION = {"strength": ["upper", "lower"], "muscle": ["upper", "lower"], "weight": ["lower", "upper"], "active": ["lower", "upper"],
            "stamina": ["a", "b", "c"], "calories": ["a", "b", "c"], "agility": ["b", "a", "c"]}
VOLUME = {"gym": {"sets": 3, "reps": 12, "rest_s": 90}, "athlete": {"sets": 3, "reps": 15, "rest_s": 45}}   # intermediate, week 1
WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]          # app weekday numbers (0 = Sun), Monday first
MON, TUE, WED, THU, FRI, SAT, SUN = 1, 2, 3, 4, 5, 6, 0
MEALS = [("breakfast", 8, 0.30, ["omelette", "paratha"]), ("lunch", 13, 0.35, ["chicken_biryani", "yogurt_raita"]),
         ("dinner", 20, 0.35, ["roti", "chicken_karahi"])]


def app_day(d: date) -> int:
    return (d.weekday() + 1) % 7               # Python Mon = 0 → app Mon = 1, Sun = 0


def plan_for(mode: str, goal: str, days: list[int], d: date) -> list[str]:
    if app_day(d) not in days:
        return []
    rot = ROTATION[goal]
    idx = sum(1 for x in WEEK_ORDER[:WEEK_ORDER.index(app_day(d))] if x in days)
    return (GYM_DAYS if mode == "gym" else ATHLETE_DAYS)[rot[idx % len(rot)]]


@dataclass
class Case:
    key: str                     # a … j
    title: str
    nutrition: bool
    mode: str                    # gym | athlete
    workout_goal: str
    days: list[int]
    goal: str | None = None      # nutrition goal: lose | maintain | gain
    weight: float = 80.0
    sex: str = "male"
    height_cm: int = 178
    age: int = 30
    created_days_ago: int = 40
    symptoms: bool = False       # health check Q2
    # per week ("last" / "before"): {app weekday: share of the day's planned reps done}; missing = skipped
    workouts: dict = field(default_factory=dict)
    # per week: {app weekday: kcal vs target (0 = on target)}; missing = not logged
    food: dict = field(default_factory=dict)
    weights: dict = field(default_factory=dict)       # per week: {app weekday: kg}
    extra: list = field(default_factory=list)         # (week, app weekday, exercise, reps) custom sessions on a rest day
    challenge: dict = field(default_factory=dict)     # per week: (app weekday, valid reps) 60-s push-up challenge
    knee_faults: bool = False                         # squat reps with knee caving (Joint Health knee → High)
    seeded: str = ""                                  # one line for the summary table


ALL4 = [MON, TUE, THU, FRI]
HISTORY_WEEKS = 3          # + "before" + "last" = 5 completed weeks: Month 1 (Weeks 1–4) + Month 2 · Week 1
FULL = {d: 1.0 for d in ALL4}
ON = {d: 0 for d in (MON, TUE, WED, THU, FRI, SAT, SUN)}


def cases() -> list[Case]:
    return [
        Case("a", "Behind: food over on Tue / Thu / Sat", True, "gym", "muscle", ALL4, goal="lose", weight=82.4,
             sex="female", height_cm=165, age=35,            # → the app's own target ≈ 1,900 kcal
             workouts={"last": {MON: 1.0, TUE: 1.0, THU: 34 / 60, FRI: 1.0}, "before": FULL},
             food={"last": {MON: 0, TUE: 340, WED: 0, THU: 410, FRI: 0, SAT: 550}, "before": ON},
             weights={"last": {MON: 82.4, WED: 82.1, FRI: 82.6}, "before": {MON: 82.6, WED: 82.4, FRI: 82.5}},
             seeded="workouts ~89% (Thu 57%), food on target Mon/Wed/Fri, over Tue +340 Thu +410 Sat +550, Sun not logged; "
                    "weights 82.4/82.1/82.6 vs 82.5 avg"),
        Case("b", "Close to goal: stamina +3% (no change)", False, "athlete", "stamina", ALL4, weight=72.0,
             workouts={"last": {MON: 1.0, TUE: 1.0, THU: 0.92, FRI: 1.0}, "before": {MON: 1.0, TUE: 0.92, THU: 1.0, FRI: 1.0}},
             challenge={"before": (SAT, 34), "last": (SAT, 35)},
             seeded="Workout only, reps ~98% both weeks, 60-s push-up challenge 34 → 35"),
        Case("c", "Behind, health check Q2 = Yes: no increase", True, "gym", "strength", ALL4, goal="lose", weight=80.0, symptoms=True,
             workouts={"last": FULL, "before": FULL}, food={"last": ON, "before": ON},
             weights={"last": {MON: 80.0, WED: 80.0, FRI: 79.9}, "before": {MON: 80.0, WED: 80.0, FRI: 80.0}},
             seeded="health check Q2 (symptoms) = Yes; food + workouts on target; weight avg −0.03 kg (far behind)"),
        Case("d", "Week 1: building your baseline", True, "gym", "strength", ALL4, goal="maintain", weight=75.0, created_days_ago=3,
             seeded="created 3 days ago: 1 weigh-in, 2 meal days, 2 workouts"),
        Case("e", "Behind: +1 set (rule 4)", True, "gym", "muscle", ALL4, goal="lose", weight=78.0,
             workouts={"last": {MON: 1.0, TUE: 1.0, THU: 0.8, FRI: 1.0}, "before": {MON: 1.0, TUE: 0.8, THU: 1.0, FRI: 1.0}},
             food={"last": {d: 0 for d in (MON, TUE, WED, THU, FRI, SAT)}, "before": {d: 0 for d in (MON, TUE, WED, THU, FRI, SAT)}},
             weights={"last": {MON: 78.0, WED: 77.95, FRI: 77.9}, "before": {MON: 78.05, WED: 78.0, FRI: 77.95}},
             seeded="food on target 6/6 logged days, workouts 95%, weight avg −0.05 kg (3 weigh-ins a week)"),
        Case("f", "Ahead: losing too fast", True, "gym", "strength", ALL4, goal="lose", weight=80.5,
             workouts={"last": FULL, "before": FULL}, food={"last": {d: -450 for d in ON}, "before": {d: -450 for d in ON}},
             weights={"last": {MON: 79.4, WED: 79.3, FRI: 79.2}, "before": {MON: 80.6, WED: 80.5, FRI: 80.4}},
             seeded="food 450 kcal under target daily; weight avg 80.5 → 79.3 (−1.2 kg, 1.5%)"),
        Case("g", "Rule 2: missed 2 of 4 days", False, "gym", "strength", ALL4, weight=76.0,
             workouts={"last": {MON: 1.0, THU: 1.0}, "before": {MON: 1.0, TUE: 1.0, THU: 1.0}},
             seeded="Workout only; last week 2 of 4 days (50%), week before 3 of 4"),
        Case("h", "Knee High + gaining too slowly", True, "gym", "muscle", ALL4, goal="gain", weight=70.0, knee_faults=True,
             workouts={"last": FULL, "before": FULL}, food={"last": ON, "before": ON},
             weights={"last": {MON: 70.0, WED: 70.05, FRI: 70.1}, "before": {MON: 70.0, WED: 70.0, FRI: 70.0}},
             seeded="squat reps with knee caving (Joint Health knee High); weight avg +0.05 kg; food on target"),
        Case("i", "Extra workout on a rest day", False, "gym", "active", [SAT, SUN], weight=74.0,
             workouts={"last": {SAT: 1.0, SUN: 1.0}, "before": {SAT: 1.0, SUN: 1.0}},
             extra=[("last", WED, "squat", 12)],
             seeded="Workout only, training days Sat + Sun (done), extra custom squat set on Wed (rest day)"),
        Case("j", "Not enough weigh-ins", True, "gym", "strength", ALL4, goal="maintain", weight=77.0,
             workouts={"last": FULL, "before": FULL}, food={"last": ON, "before": ON},
             weights={"last": {MON: 77.0, THU: 77.1}, "before": {MON: 77.0, WED: 77.1, FRI: 77.0}},
             seeded="only 2 weigh-ins last week (3 the week before); food + workouts on target"),
        Case("k", "Far behind on gain: +kcal AND +1 set", True, "gym", "muscle", ALL4, goal="gain", weight=68.0,
             workouts={"last": FULL, "before": FULL}, food={"last": ON, "before": ON},
             weights={"last": {MON: 68.0, WED: 68.05, FRI: 68.1}, "before": {MON: 68.0, WED: 68.0, FRI: 68.0}},
             seeded="like H without the knee: weight avg +0.05 kg (far behind), food + workouts on target"),
    ]


# ── safety ──────────────────────────────────────────────────────────────────────────────────────────────────────
def load_env_file(path: Path) -> None:
    """KEY=VALUE lines into the environment (overriding), BEFORE the app is imported."""
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ[k.strip()] = v.strip()


def require_local(url: str | None, what: str) -> None:
    host = urlparse(url or "").hostname
    if host not in LOCAL_HOSTS:
        sys.exit(f"REFUSED: {what} host is {host!r}, not 127.0.0.1 / localhost. This script only writes to a local database.")


def sid(*parts) -> str:
    return str(uuid.uuid5(NS, "|".join(map(str, parts))))


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


# ── seeding ─────────────────────────────────────────────────────────────────────────────────────────────────────
def reset(db) -> int:
    from sqlalchemy import text
    n = db.execute(text("DELETE FROM users WHERE email LIKE :p"), {"p": f"%{DOMAIN}"}).rowcount   # cascades (as DELETE /users/me)
    db.commit()
    return n


def create_login(db, email: str, password: str, created_at: datetime):
    from app.auth.service import hash_password
    from app.users.models import User
    assert email.endswith(DOMAIN)
    u = User(email=email, hashed_password=hash_password(password), onboarding_step="completed",
             created_at=created_at.astimezone(timezone.utc).replace(tzinfo=None))
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


class Seeder:
    def __init__(self, api, case: Case, today: date, foods: dict | None):
        self.c, self.k, self.today, self.foods = api, case, today, foods
        self.counts = {"sessions": 0, "meals": 0, "weights": 0}
        last_mon = today - timedelta(days=today.weekday() + 7)
        self.week_start = {"last": last_mon, "before": last_mon - timedelta(days=7)}
        # history (report history + monthly report): HISTORY_WEEKS more weeks before "before", the "before" week again
        # (workouts, food) with the weight and the 60-s challenge continuing the same weekly trend back in time
        hist = [f"h{n}" for n in range(1, HISTORY_WEEKS + 1)]              # h1 = the week before "before" …
        for n, h in enumerate(hist, 1):
            self.week_start[h] = last_mon - timedelta(days=7 * (n + 1))
        k = case
        self.work = dict(k.workouts) | ({h: k.workouts["before"] for h in hist} if "before" in k.workouts else {})
        self.food = dict(k.food) | ({h: k.food["before"] for h in hist} if "before" in k.food else {})
        self.wts = dict(k.weights)
        if "before" in k.weights and "last" in k.weights:
            b, l = k.weights["before"], k.weights["last"]
            trend = sum(b.values()) / len(b) - sum(l.values()) / len(l)          # kg a week, going back in time
            for n, h in enumerate(hist, 1):
                self.wts[h] = {wd: round(kg + trend * n, 2) for wd, kg in b.items()}
        self.chal = dict(k.challenge)
        if "before" in k.challenge and "last" in k.challenge:
            (wd, b), (_, l) = k.challenge["before"], k.challenge["last"]
            for n, h in enumerate(hist, 1):
                self.chal[h] = (wd, max(1, b - (l - b) * n))

    def day(self, week: str, wd: int) -> date:
        return self.week_start[week] + timedelta(days=(wd - 1) % 7)

    # ── profile + preferences ──
    def setup(self):
        c, k = self.c, self.k
        c.post("/profile/me", json={"full_name": f"Weekly {k.key.upper()}", "age": k.age, "height_cm": k.height_cm, "weight_kg": k.weight,
                                    "fitness_level": "intermediate"}).raise_for_status()
        c.patch("/profile/me/mode", json={"preferred_mode": k.mode}).raise_for_status()
        c.patch("/profile/me/preferences", json={"workout_goal": k.workout_goal, "days_per_week": len(k.days),
                                                 "training_days": k.days}).raise_for_status()
        if not k.nutrition:
            c.put("/preferences", json={"nutrition_enabled": False}).raise_for_status()   # "Workout only" (onboarding)
            return
        c.put("/nutrition/profile", json={"sex": k.sex, "activity_level": "light", "goal": k.goal}).raise_for_status()
        c.put("/preferences", json={"nutrition_enabled": True, "coaching_style": "guided", "cuisines": ["south_asian", "global_basics"],
                                    "diet_rules": [], "allergies": [], "step": "food", "finish": True}).raise_for_status()
        c.put("/preferences", json={"step": "goal"}).raise_for_status()
        c.put("/nutrition/screening", json={"currently_active": True, "symptoms": k.symptoms, "known_disease": False}).raise_for_status()

    def target_kcal(self) -> int:
        t = self.c.get("/nutrition/targets", params={"tz": TZ_NAME}).raise_for_status().json()
        kcal = t.get("kcal") or (t.get("targets") or {}).get("kcal")
        if not kcal:
            sys.exit(f"weekly-{self.k.key}: no calorie target from /nutrition/targets ({sorted(t)})")
        return int(round(kcal))

    # ── workouts ──
    def session(self, d: date, start_min: int, ex: str, reps: int, *, source: str, target=None, set_no=None, group=None,
                reached=None, plan_reps=None):
        start = datetime(d.year, d.month, d.day, 18, 0, tzinfo=TZ) + timedelta(minutes=start_min)
        if start > datetime.now(TZ):
            return
        mode = self.k.mode
        faults = self.k.knee_faults and ex == "squat"
        rep = lambda i: dict(rep_number=i + 1, valid=True, rejected_reason=None, accuracy_score=90.0, duration_ms=2200,  # noqa: E731
                             key_metric=95.0, side="body",
                             errors=[dict(key="knee_valgus", first_ms=100, peak_severity=1.4, duration_ms=2000)] if faults else [])
        challenge = source == "challenge"
        rec = dict(client_session_id=sid(self.k.key, "session", d, start_min, ex, source), started_at=iso(start),
                   # a set of 12–15 reps at ~2.2 s each: ~45 s active (the 60-s challenge: 60 s)
                   ended_at=iso(start + timedelta(seconds=60 if challenge else 90)), timezone=TZ_NAME,
                   duration_seconds=60 if challenge else 90, active_seconds=60 if challenge else 45, mode=mode, exercise_type=ex,
                   camera_view="front" if ex in ("squat", "dumbbell_side_bend") else "side",
                   plan=dict(date=d.isoformat(), plan_week=1, reps_target=plan_reps) if source == "plan" else None,
                   reps_valid=reps, reps_rejected=0, rejected_reasons={}, accuracy_avg=90.0, accuracy_best_rep=90.0,
                   outcome="completed", outcome_reason=None, reps=[rep(i) for i in range(reps)],
                   error_counts={"knee_valgus": reps} if faults else {}, mismatch_episodes=[],
                   injury={"overall_score": 0, "overall_level": "LOW", "regions": {}, "flags": []}, app_version=APP_VERSION,
                   target=target, source=source, set_number=set_no, target_reached=reached, group_id=group)
        r = self.c.post("/sessions/complete", json=rec)
        if r.status_code not in (200, 201):
            sys.exit(f"weekly-{self.k.key}: session not saved ({r.status_code}): {r.text[:300]}")
        self.counts["sessions"] += 1

    def plan_day(self, d: date, share: float):
        vol = VOLUME[self.k.mode]
        target = dict(vol)
        for e, ex in enumerate(plan_for(self.k.mode, self.k.workout_goal, self.k.days, d)):
            left = round(share * vol["sets"] * vol["reps"])
            group = sid(self.k.key, "group", d, ex)
            for n in range(1, vol["sets"] + 1):
                reps = min(vol["reps"], left)
                if reps <= 0:
                    break                                     # ended early: the remaining sets weren't started
                self.session(d, 25 * e + 5 * n, ex, reps, source="plan", target=target, set_no=n, group=group,
                             reached=reps == vol["reps"], plan_reps=vol["sets"] * vol["reps"])
                left -= reps

    def workouts(self):
        for week, days in self.work.items():
            for wd, share in days.items():
                self.plan_day(self.day(week, wd), share)
        for week, wd, ex, reps in self.k.extra:
            self.session(self.day(week, wd), 0, ex, reps, source="custom", target={"sets": 1, "reps": reps, "rest_s": 90},
                         set_no=1, group=sid(self.k.key, "extra", week, wd), reached=True)
        for week, (wd, reps) in self.chal.items():
            self.session(self.day(week, wd), 60, "pushup", reps, source="challenge")

    # ── food + weight ──
    def item(self, fid: str, kcal: float) -> dict:
        f = self.foods[fid]
        g = max(1, round(kcal / float(f["kcal_100g"]) * 100))
        v = lambda key: round(float(f[key]) * g / 100, 1)  # noqa: E731  — exactly as the app computes nutrients
        return dict(food_id=fid, grams=g, kcal=v("kcal_100g"), protein=v("protein_100g"), carbs=v("carbs_100g"), fat=v("fat_100g"),
                    fiber=None if f.get("fiber_100g") is None else v("fiber_100g"), name_source="text",
                    portion_source="default_serving", confidence=None)

    def meal_day(self, d: date, kcal: float):
        for mtype, hour, share, fids in MEALS:
            at = datetime(d.year, d.month, d.day, hour, tzinfo=TZ)
            if at > datetime.now(TZ):
                continue
            body = dict(client_meal_id=sid(self.k.key, "meal", d, mtype), eaten_at=iso(at), timezone=TZ_NAME, local_date=d.isoformat(),
                        meal_type=mtype, mode="text", app_version=APP_VERSION,
                        items=[self.item(fid, kcal * share / len(fids)) for fid in fids])
            r = self.c.post("/meals", json=body)
            if r.status_code not in (200, 201):
                sys.exit(f"weekly-{self.k.key}: meal not saved ({r.status_code}): {r.text[:300]}")
            self.counts["meals"] += 1

    def food_and_weights(self, kcal: int):
        for week, days in self.food.items():
            for wd, delta in days.items():
                self.meal_day(self.day(week, wd), kcal + delta)
        for week, days in self.wts.items():
            for wd, kg in days.items():
                self.c.put(f"/weights/{self.day(week, wd).isoformat()}", json={"kg": kg}).raise_for_status()
                self.counts["weights"] += 1

    def week_one(self, kcal: int, created: date):
        """Case D: everything inside the account's first 3 days."""
        d0, d1 = created, created + timedelta(days=1)
        self.c.put(f"/weights/{d0.isoformat()}", json={"kg": self.k.weight}).raise_for_status()
        self.counts["weights"] += 1
        for d in (d0, d1):
            self.meal_day(d, kcal)
        self.plan_day(d0, 1.0) if plan_for(self.k.mode, self.k.workout_goal, self.k.days, d0) else self.session(
            d0, 0, "squat", 12, source="custom", target={"sets": 1, "reps": 12, "rest_s": 90}, set_no=1,
            group=sid(self.k.key, "w1", d0), reached=True)
        self.session(d1, 30, "pushup", 12, source="custom", target={"sets": 1, "reps": 12, "rest_s": 90}, set_no=1,
                     group=sid(self.k.key, "w1", d1), reached=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reset", action="store_true", help=f"only delete the *{DOMAIN} accounts and their data")
    ap.add_argument("--api", default="http://127.0.0.1:8001/api/v1", help="the LOCAL backend using the same database")
    ap.add_argument("--env-file", default=str(ROOT / ".env.local-test"))
    a = ap.parse_args()

    env = Path(a.env_file)
    if env.name == ".env":
        sys.exit("REFUSED: never read .env here (it holds the shared database). Use .env.local-test (scripts/localdb.py start).")
    if not env.exists():
        sys.exit(f"{env} not found: run `venv/Scripts/python scripts/localdb.py start` first.")
    load_env_file(env)
    require_local(os.environ.get("DATABASE_URL"), "DATABASE_URL")
    require_local(a.api, "API")
    sys.path.insert(0, str(ROOT))
    from app.database import SessionLocal, engine
    if engine.url.host not in LOCAL_HOSTS:               # what the app itself will use
        sys.exit(f"REFUSED: the app's database host is {engine.url.host!r}.")
    print(f"database {engine.url.host}:{engine.url.port}/{engine.url.database} (local) · API {a.api}")

    db = SessionLocal()
    try:
        removed = reset(db)
        print(f"removed {removed} existing {DOMAIN} account(s)")
        if a.reset:
            return
        password = os.environ.get("MF_TEST_PASSWORD") or ""
        if len(password) < 8:
            sys.exit("Set MF_TEST_PASSWORD (at least 8 characters) in this terminal first.")

        import httpx
        today = datetime.now(TZ).date()
        rows, foods = [], None
        for k in cases():
            email = f"weekly-{k.key}{DOMAIN}"
            created = datetime.now(TZ) - timedelta(days=k.created_days_ago)
            user = create_login(db, email, password, created)
            c = httpx.Client(base_url=a.api, timeout=60)
            r = c.post("/auth/login", json={"email": email, "password": password})
            if r.status_code != 200:
                sys.exit(f"REFUSED: the API could not log in {email} ({r.status_code}): it is not using this local database.")
            c.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
            if str(c.get("/auth/me").raise_for_status().json()["id"]) != str(user.id):
                sys.exit("REFUSED: the API answered for a different account: it is not using this local database.")
            if foods is None:
                fl = c.get("/nutrition/foods").raise_for_status().json()
                foods = {f["id"]: f for f in (fl["foods"] if isinstance(fl, dict) else fl)}
            s = Seeder(c, k, today, foods)
            s.setup()
            kcal = s.target_kcal() if k.nutrition else None
            if k.created_days_ago <= 7:
                s.week_one(kcal, created.date())
            else:
                s.workouts()
                if k.nutrition:
                    s.food_and_weights(kcal)
            rows.append((email, k.title, f"{kcal} kcal" if kcal else "—", s.counts, k.seeded))
            c.close()
    finally:
        db.close()

    last = today - timedelta(days=today.weekday() + 7)
    print(f"\nlast week {last} – {last + timedelta(days=6)} · week before {last - timedelta(days=7)} – {last - timedelta(days=1)}\n")
    print(f"{'account':<28} {'case':<44} {'target':<10} {'sess':>4} {'meals':>5} {'wts':>3}  seeded")
    for email, title, kcal, n, seeded in rows:
        print(f"{email:<28} {title:<44} {kcal:<10} {n['sessions']:>4} {n['meals']:>5} {n['weights']:>3}  {seeded}")
    print("\nLog in at http://localhost:5174 with these emails; the password is your MF_TEST_PASSWORD.")


if __name__ == "__main__":
    main()
