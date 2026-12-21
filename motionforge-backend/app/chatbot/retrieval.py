"""Retrieval for the AI Chatbot Assistant (FE-2: personalised from the user's own history).

The user's data is turned into small text CHUNKS on every question (always fresh, nothing copied elsewhere): profile,
overview, one chunk per exercise (accuracy, trend, top faults, last sessions), recent sessions, body check, XP,
plan / Coach and nutrition. With the app's fixed KNOWLEDGE entries they are ranked against the question with BM25
(plus a small synonym map), then packed into a character budget, most relevant first. Only stored scores, counts and
labels are used: never video, landmarks or angle streams (they are never stored anyway). Each source is read in its
own try/except: a failing source is left out (logged), never fails the answer.
"""
from __future__ import annotations

import logging
import math
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.chatbot.knowledge import KNOWLEDGE
from app.users.models import User

log = logging.getLogger(__name__)

NAME = {"squat": "squat", "pushup": "push-up", "dumbbell_bicep_curl": "bicep curl", "dumbbell_bent_over_row": "bent-over row",
        "dumbbell_side_bend": "side bend", "deadlift": "deadlift", "hip_thrust": "hip thrust",
        "dumbbell_shoulder_press": "shoulder press",
        "posture_analysis": "posture analysis"}
REGION = {"knee": "knee", "spine": "back", "shoulder": "shoulder / elbow"}
BUDGET_CHARS = 14000          # the VM accepts 24,000; the rest is room for the knowledge entries and the prompt


@dataclass
class Chunk:
    id: str
    title: str
    text: str
    terms: str = ""                     # extra words to match on (exercise names, synonyms)
    kind: str = "user"                  # user | knowledge
    always: bool = False                # always included (who the user is, overall progress)
    score: float = field(default=0.0, compare=False)

    def render(self) -> str:
        return f"## {self.title}\n{self.text}"


# ── matching ──────────────────────────────────────────────────────────────────
SYNONYMS = {
    "knee": "knees valgus caving squat", "knees": "knee valgus", "back": "spine lean lower forward", "spine": "back",
    "shoulder": "elbow arm", "elbow": "shoulder arm curl", "curl": "curls bicep", "curls": "curl bicep", "bicep": "curl",
    "pushup": "push", "pushups": "pushup push", "push": "pushup", "row": "rows hinge", "rows": "row",
    "squats": "squat", "progress": "trend accuracy improved improvement sessions history", "improve": "fix trend accuracy",
    "better": "improve trend", "hurt": "pain injury", "pain": "hurt injury body check", "injury": "pain risk body",
    "calories": "kcal nutrition food", "eat": "nutrition food meal kcal protein", "food": "nutrition meal",
    "diet": "nutrition meal kcal", "weight": "kg nutrition", "xp": "level badge points", "badge": "badges xp",
    "streak": "days row", "plan": "today sets reps level coach", "today": "plan", "form": "fault errors technique",
    "mistake": "fault errors", "mistakes": "fault errors", "wrong": "fault errors", "score": "accuracy",
    "accuracy": "score", "tired": "recovery rest", "rest": "recovery", "sore": "recovery pain",
    # Roman Urdu
    "ghutna": "knee", "ghutne": "knee", "kamar": "back", "kandha": "shoulder", "dard": "pain", "khana": "food nutrition",
}
STOP = set("a an the is are am i my me to of in on for and or how what why when which do does did can could should "
           "would be it this that with your you was were have has had at as by from so if not no any".split())


def tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", text.lower().replace("push-up", "pushup")) if t not in STOP]


def query_terms(question: str) -> list[str]:
    out = []
    for t in tokens(question):
        out.append(t)
        out.extend(tokens(SYNONYMS.get(t, "")))
    return out


def bm25(chunks: list[Chunk], question: str, k1: float = 1.4, b: float = 0.75) -> None:
    """Scores every chunk in place (Okapi BM25 over title + text + terms)."""
    docs = [tokens(f"{c.title} {c.title} {c.text} {c.terms}") for c in chunks]
    if not docs:
        return
    avg = sum(len(d) for d in docs) / len(docs) or 1
    df = Counter(t for d in docs for t in set(d))
    q = query_terms(question)
    for c, d in zip(chunks, docs):
        tf = Counter(d)
        s = 0.0
        for t in q:
            if t not in tf:
                continue
            idf = math.log(1 + (len(docs) - df[t] + 0.5) / (df[t] + 0.5))
            s += idf * tf[t] * (k1 + 1) / (tf[t] + k1 * (1 - b + b * len(d) / avg))
        c.score = s


def select_context(chunks: list[Chunk], question: str, budget: int = BUDGET_CHARS, knowledge_k: int = 3) -> list[Chunk]:
    """Always-chunks first, then the user's chunks by relevance, then up to `knowledge_k` matching knowledge entries,
    within the character budget. User data is small, so usually all of it fits; the order tells the model what matters."""
    bm25(chunks, question)
    user = sorted([c for c in chunks if c.kind == "user" and not c.always], key=lambda c: -c.score)
    know = [c for c in sorted((c for c in chunks if c.kind == "knowledge"), key=lambda c: -c.score) if c.score > 0][:knowledge_k]
    out, used = [], 0
    for c in [*[c for c in chunks if c.always], *[c for c in user if c.score > 0], *know, *[c for c in user if c.score <= 0]]:
        n = len(c.render()) + 2
        if used + n > budget:
            continue
        out.append(c)
        used += n
    return out


def render_context(selected: list[Chunk]) -> str:
    user = [c.render() for c in selected if c.kind == "user"]
    know = [c.render() for c in selected if c.kind == "knowledge"]
    return "USER DATA (this user's own saved records)\n\n" + "\n\n".join(user or ["(no data yet)"]) + \
        ("\n\nAPP KNOWLEDGE\n\n" + "\n\n".join(know) if know else "")


def knowledge_chunks() -> list[Chunk]:
    return [Chunk(id=f"kb:{i}", title=t, text=x, terms=tags, kind="knowledge") for i, (t, tags, x) in enumerate(KNOWLEDGE)]


# ── the user's data → chunks ──────────────────────────────────────────────────
def _f(x, nd=1):
    return None if x is None else round(float(x), nd)


def _pct(x):
    return "n/a" if x is None else f"{_f(x)}%"


def _local(dt: datetime | None, tz: ZoneInfo, own: str | None) -> str:
    if dt is None:
        return "?"
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    try:
        z = ZoneInfo(own) if own else tz
    except Exception:                                    # noqa: BLE001 — an unknown stored zone: the user's zone
        z = tz
    return dt.astimezone(z).strftime("%a %d %b")


def _safe(name: str, fn, out: list):
    try:
        res = fn()
        if res:
            out.extend(res if isinstance(res, list) else [res])
    except Exception:                                    # noqa: BLE001 — one source never fails the answer
        log.exception("chatbot: the %s source failed", name)


_WEEKDAYS = ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")


def _days_text(p) -> str:
    """" (Monday, Wednesday, Friday; the other days are rest days)" from the user's chosen training days."""
    days = p.workout_plan.get("training_days") if isinstance(p.workout_plan, dict) else None
    if not days:
        return ""
    order = sorted(days, key=lambda d: (d + 6) % 7)               # Monday first
    return f" ({', '.join(_WEEKDAYS[d] for d in order)}; the other days are rest days)"


def profile_chunk(db: Session, user: User) -> Chunk | None:
    from app.preferences.models import UserPreferences
    from app.profiles.models import Profile
    p = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    prefs = db.get(UserPreferences, user.id)
    if p is None:
        return Chunk("profile", "About the user", "No profile set up yet.", always=True)
    first = (p.full_name or "").split(" ")[0] or None
    bits = [f"First name: {first}" if first else None,
            f"Age {p.age}" if p.age else None, f"height {_f(p.height_cm, 0)} cm" if p.height_cm else None,
            f"weight {_f(p.weight_kg)} kg" if p.weight_kg else None,
            f"fitness level {p.fitness_level}" if p.fitness_level else None,
            f"training mode {p.preferred_mode}" if p.preferred_mode else None,
            f"goal {p.workout_goal}" if p.workout_goal else None,
            f"{p.days_per_week} workout days a week" + _days_text(p) if p.days_per_week else None]
    text = "; ".join(b for b in bits if b) + "."
    if p.injury_history:
        text += f" Injury history (their own words): \"{str(p.injury_history)[:200]}\"."
    if prefs is not None:
        text += f" Nutrition layer {'ON' if prefs.nutrition_enabled else 'off'}"
        text += f"; weekly level {prefs.level}." if prefs.level else "."
    return Chunk("profile", "About the user", text, always=True)


def overview_chunk(db: Session, user: User, tz: ZoneInfo) -> Chunk | None:
    from app.analytics import service as A
    o = A.overview(db, user, tz)
    text = (f"Completed workouts: {o['total_sessions']} in total, {o['sessions_this_week']} this week "
            f"({o['sessions_prev_week']} last week). Accuracy over the last 30 days: {_pct(o['avg_accuracy'])}"
            f"{' (' + o['avg_accuracy_text'] + ')' if o.get('avg_accuracy_text') else ''}. "
            f"Streak: {o['current_streak_days']} days (best {o['best_streak_days']}). Valid reps in total: {o['total_valid_reps']}.")
    return Chunk("overview", "Overall progress", text, terms="progress overall total week streak accuracy", always=True)


def exercise_chunks(db: Session, user: User, tz: ZoneInfo) -> list[Chunk]:
    from app.analytics import metrics as M
    from app.analytics import service as A
    from app.sessions.models import ExerciseSet, WorkoutSession
    month = {e["exercise_type"]: e for e in A.exercises(db, user, tz, "month")["exercises"]}
    every = {e["exercise_type"]: e for e in A.exercises(db, user, tz, None)["exercises"]}
    rows = db.execute(select(WorkoutSession).where(WorkoutSession.user_id == user.id)
                      .options(selectinload(WorkoutSession.sets).selectinload(ExerciseSet.reps))
                      .order_by(WorkoutSession.started_at.desc()).limit(40)).scalars().all()
    by_ex: dict[str, list] = {}
    for s in rows:
        by_ex.setdefault(s.exercise_type, []).append(s)
    out = []
    for ex in sorted(set(every) | set(by_ex)):
        if ex == "posture_analysis":
            continue
        name = NAME.get(ex, ex)
        lines = []
        a, m = every.get(ex), month.get(ex)
        if a:
            lines.append(f"All time: {a['sessions']} completed sessions, {a['total_valid_reps']} valid reps, accuracy "
                         f"{_pct(a['accuracy'])} (best session {_pct(a['best_session_accuracy'])}).")
        if m:
            trend = f", {m['trend']:+} points vs the month before" if m.get("trend") is not None else ""
            top = f"; most frequent fault: {m['top_error']['label']} ({m['top_error']['count']}×)" if m.get("top_error") else ""
            lines.append(f"Last 30 days: {m['sessions']} sessions, accuracy {_pct(m['accuracy'])}{trend}{top}.")
        try:
            errs = A.errors(db, user, tz, "month", ex)["errors"][:4] if m else []
            if errs:
                lines.append("Faults in the last 30 days: " + ", ".join(f"{e['label']} {e['count']}×" for e in errs) + ".")
        except Exception:                                # noqa: BLE001
            log.exception("chatbot: errors for %s", ex)
        recent = by_ex.get(ex, [])[:4]
        for s in recent:
            rej = s.rejected_reasons or {}
            rej_txt = ", ".join(f"{M.error_label(k)} {n}" for k, n in sorted(rej.items(), key=lambda kv: -kv[1])[:2])
            depth = ""
            if s.sets:                                   # the key metric at the turnaround, e.g. min knee angle
                vals = [float(r.key_metric) for st in s.sets for r in st.reps if r.key_metric is not None and r.valid]
                if vals:
                    depth = f", median key angle {sorted(vals)[len(vals) // 2]:.0f}°"
            lines.append(f"- {_local(s.started_at, tz, s.timezone)}: score {_pct(s.overall_score)}, {s.reps_valid or 0} valid / "
                         f"{s.reps_rejected or 0} not counted{(' (' + rej_txt + ')') if rej_txt else ''}{depth}, "
                         f"{s.camera_view or 'unknown'} view, {s.outcome or s.status or ''}".rstrip(", "))
        if lines:
            km = M.KEY_METRICS.get(ex)
            if km:
                lines.append(f"(Key angle = {km['label'].lower()}; {km['better']} is better.)")
            out.append(Chunk(f"ex:{ex}", f"Your {name} history", "\n".join(lines), terms=f"{ex} {name} {name}s"))
    return out


PLAN_EFFECT = {"Low": "no change to the plan", "Medium": "2 fewer reps on exercises that load it",
               "High": "exercises that load it are paused (train ones that don't)"}


def injury_chunk(db: Session, user: User, tz: ZoneInfo) -> Chunk | None:
    """Simple Joint Health (2026-12-09): each joint's form score, level and what it does to the plan; the pauses (score
    High) with their end; today's Start check-in answers (they change only the session being started)."""
    from app.analytics import metrics as M
    from app.injury import service as I
    s = I.summary(db, user, tz)
    lines = []
    for r, label in REGION.items():
        g = s["regions"][r]
        if g["score"] is None:
            continue
        top = g.get("top_error")
        why = f"; top fault {M.error_label(top['key']).lower()} on {top['reps']} of {top['of']} {NAME.get(top['exercise'], top['exercise'])} reps" if top else ""
        rs = g.get("reset")
        if rs:
            why += (f"; set to {rs['feel']} ({rs['score']:g}) by the Start check-in on {str(rs['at'])[:10]} "
                    f"(it was {rs['from_score']:g}), sessions since then count from there")
        lines.append(f"{label}: {g['level'] or 'no level'} (form risk {g['score']}/100"
                     f"{', trend ' + g['trend']['dir'] if g.get('trend') else ''}){why}; plan: {PLAN_EFFECT.get(g['level'], 'no change')}.")
    for k, p in (s.get("paused") or {}).items():
        what = ", ".join(NAME.get(e, e) for e in p.get("exercises", [])) or k
        lines.append(f"PAUSED for {REGION.get(k, k)}: {what} (form risk High, {p.get('score')}). Ends when the score drops "
                     f"below High, at the latest on {p.get('ends')} when the sessions behind it leave the 14-day window.")
    today = [c for c in I.list_checkins(db, user, date.fromisoformat(s["today"])) if c["region"] in REGION]
    for c in today:
        lines.append(f"Today's Start check-in: {REGION[c['region']]} feels {c['feel']} (an answer at another level resets that joint's score to the band start).")
    if s["status"] != "ok" and not lines:
        lines.append("Not enough data yet for a body check (needs 2 sessions of 20 s+ in the last 14 days).")
    return Chunk("injury", "Body check: form risk per joint and what it does to the plan (last 14 days)", "\n".join(lines),
                 terms="injury risk pain knee back shoulder elbow hurt body check paused feel check-in") if lines else None


def gamification_chunk(db: Session, user: User, tz: ZoneInfo) -> Chunk | None:
    from app.gamification import service as G
    g = G.me(db, user, tz.key)
    earned = [b["name"] for b in g.get("badges", []) if b.get("earned")]
    nb = g.get("next_badge")
    ch = [f"{c['title']} {c['progress']}/{c['target']}" for c in g.get("active_challenges", [])]
    text = (f"Level {g['level']} ({g['level_title']}), {g['xp_points']} XP, {g['xp_to_next_level']} XP to the next level. "
            f"Streak {g['current_streak']} days (best {g['best_streak']}). Badges earned ({len(earned)}/{g['badges_total']}): "
            f"{', '.join(earned) or 'none yet'}."
            + (f" Closest badge: {nb['name']} ({nb['progress']}/{nb['target']}{', ' + nb['remaining_text'] if nb.get('remaining_text') else ''})." if nb else "")
            + (f" This week's challenges: {'; '.join(ch)}." if ch else ""))
    return Chunk("xp", "XP, level, badges and challenges", text, terms="xp level badge badges streak challenge points")


def plan_chunk(db: Session, user: User) -> Chunk | None:
    from app.coach import service as C
    st = C.state(db, user)
    lines = []
    if st["deltas"]:
        lines.append("Coach changes the user approved: " + ", ".join(
            f"{NAME.get(ex, ex)} {d.get('sets', 0):+} sets {d.get('reps', 0):+} reps" for ex, d in st["deltas"].items()) + ".")
    if st["holds"]:
        lines.append("Held at the earlier level while a region is Medium/High: " + ", ".join(NAME.get(e, e) for e in st["holds"]) + ".")
    if st["waiting"]:
        lines.append(f"{st['waiting']} Coach suggestion(s) waiting for approval on the AI Coach page.")
    last = [h for h in st["history"] if h.get("status") in ("approved", "rejected")][:3]
    for h in last:
        lines.append(f"- {h.get('status')} {h.get('week_start')}: {h.get('reason') or h.get('field')}")
    return Chunk("plan", "Plan and AI Coach", "\n".join(lines), terms="plan coach sets reps level today increase") if lines else None


def nutrition_chunk(db: Session, user: User, tz: ZoneInfo) -> Chunk | None:
    from app.nutrition import journey_service as J
    from app.nutrition import service as N
    from app.preferences.models import UserPreferences
    prefs = db.get(UserPreferences, user.id)
    if prefs is None or not prefs.nutrition_enabled:
        return None
    t = J.targets_for(db, user)
    lines = []
    if t.get("ready") and not t.get("hide_calories"):
        tg = t.get("targets") or {}
        lines.append(f"Daily target: {tg.get('kcal')} kcal, protein {tg.get('protein')} g, carbs {tg.get('carbs')} g, fat {tg.get('fat')} g.")
    elif t.get("missing"):
        lines.append("No calorie target yet: missing " + ", ".join(t["missing"]) + ".")
    today = datetime.now(tz).date()
    days = N.days(db, user, today - timedelta(days=6), today)["days"]
    for d in days[:7]:
        tot = d["totals"]
        lines.append(f"- {d['date']}: {round(tot.get('kcal') or 0)} kcal, protein {round(tot.get('protein') or 0)} g "
                     f"({d['meal_count']} meals logged)")
    if not days:
        lines.append("No meals logged in the last 7 days.")
    return Chunk("nutrition", "Nutrition: targets and the last 7 days", "\n".join(lines),
                 terms="nutrition food meal calories kcal protein eat diet weight")


def user_chunks(db: Session, user: User, tz: ZoneInfo) -> list[Chunk]:
    out: list[Chunk] = []
    _safe("profile", lambda: profile_chunk(db, user), out)
    _safe("overview", lambda: overview_chunk(db, user, tz), out)
    _safe("exercises", lambda: exercise_chunks(db, user, tz), out)
    _safe("injury", lambda: injury_chunk(db, user, tz), out)
    _safe("gamification", lambda: gamification_chunk(db, user, tz), out)
    _safe("plan", lambda: plan_chunk(db, user), out)
    _safe("nutrition", lambda: nutrition_chunk(db, user, tz), out)
    return out
