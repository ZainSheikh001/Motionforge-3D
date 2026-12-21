"""Gamification rules as pure functions over the user's completed sessions ("facts").

No database access here — service.py loads the facts, calls these, and writes the results.
Only COMPLETED exercise sessions become facts (status 'completed' = outcome completed + ≥ 20 s
active + ≥ 1 valid rep), and only their VALID reps count: rejected reps and reps during a
wrong-exercise mismatch (the app never counts those as valid) earn nothing.
"""
import random
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Iterable, Mapping

from app.analytics.metrics import EXERCISE_TYPES, streaks
from app.gamification import catalog as C


@dataclass(frozen=True)
class Rep:
    valid: bool
    accuracy: float | None
    errors: tuple[str, ...] = ()


@dataclass
class Fact:
    """One completed session, as the rules see it."""
    id: str
    exercise: str
    started_at: datetime          # naive UTC
    ended_at: datetime            # naive UTC
    local_date: date              # in the session's own recorded timezone
    score: float | None
    reps: list[Rep] = field(default_factory=list)
    # form errors the session reported (error_counts keys with a count) — cues can fire between
    # reps (start pose, transitions), so a rep's own error list isn't the whole story
    session_errors: tuple[str, ...] = ()
    # one set = one session: all sets of one exercise on one day + source share a group_id
    group_id: str | None = None
    set_number: int | None = None

    @property
    def valid_reps(self) -> list[Rep]:
        return [r for r in self.reps if r.valid]

    @property
    def workout(self) -> str:
        """The WORKOUT this session belongs to (its group; older sessions: itself)."""
        return self.group_id or self.id


def base_xp(set_number: int | None) -> int:
    """Base XP only for Set 1 of a group (anti-farming: one exercise is several sessions now);
    single sessions (older ones, the 60-s challenge) keep it."""
    return C.XP_BASE if not set_number or set_number <= 1 else 0


def week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _has_error(rep: Rep, prefixes: Iterable[str]) -> bool:
    return any(k.startswith(p) for k in rep.errors for p in prefixes)


def form_errors(keys: Iterable[str]) -> list[str]:
    """Only real form errors (range / mismatch bookkeeping keys left out)."""
    return [k for k in keys if k and not k.startswith(C.NON_FORM_ERRORS)]


def session_form_errors(error_counts: Mapping[str, Any] | None) -> tuple[str, ...]:
    return tuple(form_errors(k for k, n in (error_counts or {}).items() if (n or 0) > 0))


# ── session XP ───────────────────────────────────────────────────────────────
def _rep_from(r: Mapping[str, Any]) -> Rep:
    errs = r.get("errors") or r.get("errors_detected") or []
    return Rep(bool(r.get("valid")), r.get("accuracy_score"), tuple(e.get("key", "") for e in errs if isinstance(e, Mapping)))


def is_eligible(record: Mapping[str, Any]) -> bool:
    """A session record earns XP only when it's completed (the backend status wins; a record
    without a status needs outcome 'completed')."""
    status = record.get("status")
    if status is not None:
        return status == "completed"
    return record.get("outcome") == "completed" and (record.get("reps_valid") or 0) >= 1


def compute_session_xp(session: Fact | Mapping[str, Any], day_used: int = 0, *, first_base: bool = True,
                       first_perfect: bool = True) -> tuple[int, dict]:
    """(amount, breakdown) for one session. `session` is a Fact (always eligible) or a session
    record / dict (checked with is_eligible). `day_used` = session XP already earned that local
    day — the daily cap applies to session XP only.
    Anti-farming (2026-12-06): the base XP and the perfect-session bonus are paid once per exercise per
    local day — `first_base` / `first_perfect` say whether that exercise already got them today."""
    if isinstance(session, Fact):
        score, valid, sess_errors = session.score, session.valid_reps, session.session_errors
        set_number = session.set_number
    else:
        if not is_eligible(session):
            return 0, {"base": 0, "rep_xp": 0, "perfect_set_xp": 0, "perfect_session_xp": 0, "eligible": False}
        score = session.get("accuracy_avg", session.get("score"))
        valid = [r for r in (_rep_from(r) for r in session.get("reps") or []) if r.valid]
        sess_errors = session_form_errors(session.get("error_counts"))
        set_number = session.get("set_number")
    hi = sum(1 for r in valid if r.accuracy is not None and r.accuracy >= C.XP_REP_ACCURACY)
    rep_xp = C.XP_PER_REP_ABOVE_90 * min(hi, C.XP_REP_CAP)
    enough = len(valid) >= C.PERFECT_MIN_VALID
    # "zero form errors": none on any valid rep AND none anywhere in the session
    clean = not any(form_errors(r.errors) for r in valid) and not sess_errors
    perfect_set = C.XP_PERFECT_SET if enough and clean else 0
    perfect_session = (C.XP_PERFECT_SESSION if first_perfect and enough and score is not None
                       and score > C.PERFECT_SESSION_SCORE else 0)
    base = base_xp(set_number) if first_base else 0
    total = base + rep_xp + perfect_set + perfect_session
    allowed = max(0, C.DAILY_SESSION_XP_CAP - max(0, day_used))
    breakdown = {"base": base, "rep_xp": rep_xp, "perfect_set_xp": perfect_set,
                 "perfect_session_xp": perfect_session, "eligible": True}
    if total > allowed:
        breakdown.update(capped=True, uncapped=total)
        total = allowed
    return total, breakdown


# ── badges ───────────────────────────────────────────────────────────────────
def form_master_run(day_scores: Mapping[date, list[float]]) -> int:
    """Training days in a row (most recent backwards) whose mean session score is above FORM_MASTER_SCORE."""
    run = 0
    for d in sorted(day_scores, reverse=True):
        xs = day_scores[d]
        if not xs or sum(xs) / len(xs) <= C.FORM_MASTER_SCORE:
            break
        run += 1
    return run


def badge_states(facts: list[Fact], today: date) -> dict[str, dict]:
    """key → {met, progress, target, qualifying: Fact | None}. `qualifying` is the session at
    which the condition first became true (chronological), so backfilled badges get their
    historical date."""
    facts = sorted(facts, key=lambda f: f.started_at)
    st = {b["key"]: {"met": False, "progress": 0, "target": b["target"], "qualifying": None} for b in C.BADGES}

    def hit(key, f):
        if not st[key]["met"]:
            st[key].update(met=True, qualifying=f)

    # Anti-farming (2026-12-06): workout counts are TRAINING DAYS (local dates) — many short sets on one day are
    # one workout for First Session / 10 Sessions / Week Warrior / Form Master
    n = clean_squats = valid_total = 0
    best_perfect = 0.0
    days: set[date] = set()
    weeks: dict[date, int] = {}
    week_days: dict[date, set[date]] = {}
    day_scores: dict[date, list[float]] = {}
    exercises: set[str] = set()
    run = 0
    best_day_run = 0
    for f in facts:
        n += 1 if f.local_date not in days else 0
        vr = f.valid_reps
        valid_total += len(vr)
        if f.exercise == "squat":
            clean_squats += sum(1 for r in vr if not _has_error(r, ("knee_valgus",)))
        if len(vr) >= C.PERFECT_MIN_VALID and f.score is not None:
            best_perfect = max(best_perfect, f.score)
        days.add(f.local_date)
        best_day_run = max(best_day_run, streaks(days, f.local_date)[0])
        wk = week_start(f.local_date)
        week_days.setdefault(wk, set()).add(f.local_date)
        weeks[wk] = len(week_days[wk])
        exercises.add(C.ALL_ROUNDER_ALIASES.get(f.exercise, f.exercise))   # a row fills the press's slot
        if f.score is not None:
            day_scores.setdefault(f.local_date, []).append(f.score)
        run = form_master_run(day_scores)

        if n >= 1: hit("first_session", f)                                              # noqa: E701
        if n >= 10: hit("ten_sessions", f)                                              # noqa: E701
        if len(vr) >= C.PERFECT_MIN_VALID and f.score is not None and f.score >= C.PERFECT_FORM_SCORE:
            hit("perfect_form", f)
        if clean_squats >= 50: hit("no_knee_valgus", f)                                 # noqa: E701
        if best_day_run >= 7: hit("streak_master", f)                                   # noqa: E701
        if run >= 7: hit("form_master", f)                                              # noqa: E701
        if weeks[wk] >= 5: hit("week_warrior", f)                                       # noqa: E701
        if valid_total >= 100: hit("century", f)                                        # noqa: E701
        if len(exercises & set(C.ALL_ROUNDER_EXERCISES)) >= len(C.ALL_ROUNDER_EXERCISES): hit("all_rounder", f)  # noqa: E701

    current_streak = streaks(days, today)[0]
    raw = {
        "first_session": n, "ten_sessions": n, "perfect_form": round(best_perfect),
        "no_knee_valgus": clean_squats, "streak_master": current_streak, "form_master": run,
        "week_warrior": max(weeks.values(), default=0), "century": valid_total,
        "all_rounder": len(exercises & set(C.ALL_ROUNDER_EXERCISES)),
    }
    for k, s in st.items():
        s["progress"] = s["target"] if s["met"] else min(raw[k], s["target"])
    return st


def pct(progress: int | float, target: int | float) -> float:
    return round(min(100.0, 100.0 * progress / target), 1) if target else 0.0


# ── weekly challenges ────────────────────────────────────────────────────────
def challenge_progress(ch: Mapping[str, Any], week_facts: list[Fact], target: int) -> tuple[int, Fact | None]:
    """(progress, the session that reached the target or None) over one week's sessions."""
    m, ex = ch["metric"], ch.get("exercise")
    total = 0
    done_by = None
    days: set[date] = set()
    counted: set[date] = set()                     # workout counts = TRAINING DAYS (anti-farming, 2026-12-06)
    for f in sorted(week_facts, key=lambda f: f.started_at):
        if m == "sessions":
            if f.local_date not in counted:
                counted.add(f.local_date); total += 1
        elif m == "sessions_min_score":
            if f.score is not None and f.score >= ch["min_score"] and f.local_date not in counted:
                counted.add(f.local_date); total += 1
        elif m == "day_run":
            days.add(f.local_date)
            total = max(total, max(streaks(days, d)[0] for d in days))
        elif ex is None or f.exercise == ex:
            vr = f.valid_reps
            if m == "valid_reps":
                total += len(vr)
            elif m == "reps_min_acc":
                total += sum(1 for r in vr if r.accuracy is not None and r.accuracy >= ch["min_acc"])
            elif m == "reps_without":
                total += sum(1 for r in vr if not _has_error(r, ch["without"]))
        if done_by is None and total >= target:
            done_by = f
    return total, done_by


# assignable exercise challenges: selectable exercises only (a pool holding deadlift / hip thrust
# — older sessions, a saved plan, API records — no longer yields their challenges; QA D-6)
EX_CHALLENGES = {ex: [c for c in C.CHALLENGES if c["exercise"] == ex] for ex in C.SELECTABLE_EXERCISES}


def plan_exercises(plan: Any) -> set[str]:
    """Exercise keys anywhere in a saved workout plan (the plan's shape varies by version)."""
    found: set[str] = set()

    def walk(x):
        if isinstance(x, str):
            if x in EXERCISE_TYPES:
                found.add(x)
        elif isinstance(x, Mapping):
            for k, v in x.items():
                walk(k)
                walk(v)
        elif isinstance(x, (list, tuple)):
            for v in x:
                walk(v)
    walk(plan)
    return found


def _pick(user_id: str, ws: date, attempt: int, pool: set[str]) -> list[str]:
    rng = random.Random(f"{user_id}:{ws.isoformat()}:{attempt}")
    exs = sorted(e for e in pool if EX_CHALLENGES.get(e)) or [C.DEFAULT_EXERCISE]
    ex_ch = rng.choice(EX_CHALLENGES[rng.choice(exs)])["key"]
    cons = rng.choice(C.CONSISTENCY_CHALLENGES)
    quality = sorted({"quality_3"} | {c["key"] for e in exs for c in EX_CHALLENGES[e]
                                      if c["group"] == "form" and c["key"] != ex_ch})
    return [ex_ch, cons, rng.choice(quality)]


def assign_week(user_id: str, ws: date, pool: set[str], sessions_before: int,
                prev_keys: Iterable[str] | None = None) -> list[dict]:
    """The week's 3 challenges — deterministic for (user, week, data): one exercise challenge
    (from the plan / last 14 days, else squat), one consistency, one quality. Never the exact
    same set as the previous week. New users (< 3 completed sessions) get 60% targets."""
    prev = set(prev_keys or ())
    keys = _pick(user_id, ws, 0, pool)
    for attempt in range(1, 8):
        if set(keys) != prev:
            break
        keys = _pick(user_id, ws, attempt, pool)
    easy = sessions_before < C.NEW_USER_SESSIONS
    out = []
    for k in keys:
        c = C.CHALLENGE_BY_KEY[k]
        target = max(1, round(c["target"] * C.NEW_USER_TARGET_SHARE)) if easy else c["target"]
        out.append({"key": k, "target": target, "xp_reward": c["xp_reward"]})
    return out


def challenge_hint(progress: int, target: int, unit: str) -> str:
    left = max(0, target - progress)
    if left == 0:
        return "Completed"
    if pct(progress, target) > C.CHALLENGE_HINT_ALMOST:
        return f"Almost there — {left} more to go"
    return f"{left} more {unit} needed"


# ── messages ─────────────────────────────────────────────────────────────────
def badge_remaining_text(key: str, progress: int, target: int) -> str:
    b = C.BADGE_BY_KEY[key]
    left = max(0, target - progress)
    if key == "perfect_form":
        return "Score 95%+ in a session with at least 5 valid reps"
    if key == "streak_master":
        return f"Work out {left} more {'day' if left == 1 else 'days'} in a row"
    if key == "form_master":
        return f"Train {left} more {'day' if left == 1 else 'days'} in a row above 85%"
    if key == "ten_sessions":
        return f"Work out on {left} more {'day' if left == 1 else 'days'}"
    if key == "all_rounder":
        return f"Try {left} more {'exercise' if left == 1 else 'exercises'}"
    if key == "week_warrior":
        return f"Work out on {left} more {'day' if left == 1 else 'days'} this week"
    return f"Complete {left} more {b['unit'] if left == 1 else b['units']}"


def next_goal(next_badge: dict | None, challenges: list[dict], has_sessions: bool) -> dict | None:
    """ONE next goal — the badge or the active challenge that is closest to done (higher
    progress %, ties → fewer left) — with its own title, XP, progress and message, so the Next
    Goal card never mixes a badge's bar with a challenge's text."""
    first = C.BADGE_BY_KEY["first_session"]
    if not has_sessions:
        return {"type": "badge", "key": "first_session", "name": first["name"], "description": first["description"],
                "xp_reward": first["xp_reward"], "progress": 0, "target": 1, "progress_percent": 0.0,
                "message": f"Complete your first workout to earn {first['xp_reward']} XP and your first badge"}
    open_ch = [c for c in challenges if c["progress"] < c["target"]]
    best_ch = max(open_ch, key=lambda c: (c["progress_percent"], -(c["target"] - c["progress"])), default=None)
    pick_ch = best_ch is not None and (next_badge is None or
                                      (best_ch["progress_percent"], -(best_ch["target"] - best_ch["progress"])) >
                                      (next_badge["progress_percent"], -(next_badge["target"] - next_badge["progress"])))
    if pick_ch:
        left = best_ch["target"] - best_ch["progress"]
        return {"type": "challenge", "key": best_ch["key"], "name": best_ch["title"], "description": best_ch["description"],
                "xp_reward": best_ch["xp_reward"], "progress": best_ch["progress"], "target": best_ch["target"],
                "progress_percent": best_ch["progress_percent"],
                "message": f"Complete {left} more {best_ch['unit']} to finish {best_ch['title']} and earn {best_ch['xp_reward']} XP"}
    if next_badge:
        return {"type": "badge", "key": next_badge["key"], "name": next_badge["name"], "description": next_badge["description"],
                "xp_reward": next_badge["xp_reward"], "progress": next_badge["progress"], "target": next_badge["target"],
                "progress_percent": next_badge["progress_percent"],
                "message": (f"{badge_remaining_text(next_badge['key'], next_badge['progress'], next_badge['target'])} "
                            f"to earn the {next_badge['name']} badge and {next_badge['xp_reward']} XP")}
    return None


def suggestion(next_badge: dict | None, challenges: list[dict], has_sessions: bool) -> str:
    """The Next Goal message (= next_goal's message)."""
    g = next_goal(next_badge, challenges, has_sessions)
    return g["message"] if g else "All badges earned — keep your streak and finish this week's challenges"
