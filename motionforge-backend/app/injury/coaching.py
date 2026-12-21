"""Injury → Coach / weekly review (Parts B–C, I4) — pure. ONE shared gate (`gate`) used by both Coach paths
(app/coach/rules.py per exercise, app/coach/weekly.py weekly review). Simple Joint Health (2026-12-09): everything
comes from the joint's FORM SCORE (14 days, 7-day half-life; a Start check-in at another level resets it, tracker.reset_of).
Precedence, most cautious first:

  1 pause        a joint at High (score > 60) → every exercise loading it is paused, with alternatives that don't load
                 it. It ends when the score drops below High: a new session lowers it, or the sessions behind it leave
                 the 14-day window (`ends`). At Workout Setup the Start check-in can turn today's pause into the
                 Medium load rule ("feels Low / Medium"); the Coach and the plan show the score level.
  2 (reduce      kept in the gate for safety, unreachable while High pauses)
     recovery    after High: no increases there until 2 weeks at Low
     Medium      exercises loading a Medium joint get no increases (no +2 reps, no extra sets, also inside a level up)
  3 nutrition guards → hold · 4 not enough data → no suggestion · 5 progress (app/coach/rules.py, weekly.py)
Safety reductions (holds, pauses) are never blocked by "one change a week"; that limit is for increases.
A pause is not a plan change: no XP, no plan progress lost, paused days don't count as skipped (weekly review).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from zoneinfo import ZoneInfo
from datetime import date, datetime, timedelta

from app.injury import catalog as C

LABEL = {"knee": "knee", "spine": "back", "shoulder": "shoulder / elbow", "other": "body"}
TITLE = {"knee": "Knee", "spine": "Back", "shoulder": "Shoulder / elbow"}


def _d(v) -> date:
    return v if isinstance(v, date) else date.fromisoformat(str(v))


def paused_regions(regions: dict, today=None, tz=None) -> dict:
    """The pauses in force (simple Joint Health, 2026-12-09): every joint whose SCORE level is High →
    {rule 'score_high', score, ends}. `ends` = the local day the newest session behind the score leaves the 14-day
    window (the pause ends by itself then, if no new session brings the score below High first)."""
    out = {}
    for r in C.REGIONS:
        g = (regions or {}).get(r) or {}
        if g.get("level") != "High":
            continue
        ends = None
        if g.get("last_counted"):
            t = datetime.fromisoformat(str(g["last_counted"]).replace("Z", "+00:00")) + timedelta(days=C.TRACKER_WINDOW_DAYS)
            zone = ZoneInfo(tz) if isinstance(tz, str) else tz
            ends = str((t.astimezone(zone) if zone else t).date())
        out[r] = {"rule": "score_high", "score": g.get("score"), "ends": ends, "advice": None, "professional": False}
    return out


def paused_days(daily_high: dict, start: date, end: date, keys: set[str]) -> int:
    """R2: days in [start, end] on which any of `keys` was at High (paused). `daily_high` = {date: {regions at High}}."""
    n, d = 0, start
    while d <= end:
        if (daily_high.get(d) or set()) & keys:
            n += 1
        d += timedelta(days=1)
    return n


@dataclass
class InjuryContext:
    used: bool = True                                    # False → the old proxy (no new data at all)
    paused: dict = field(default_factory=dict)           # pause key → paused_regions() entry
    high: list = field(default_factory=list)             # regions at High now
    medium: list = field(default_factory=list)           # regions at Medium now (R1: no increases)
    recovering: list = field(default_factory=list)       # regions with no increases yet (after High)
    changes: list = field(default_factory=list)          # [{region, from, to}] vs 7 days ago
    daily_high: dict = field(default_factory=dict)       # {date: {regions at High that day}} (paused days, R2)

    def regions_of(self, exercise: str) -> list[str]:
        return C.EXERCISE_REGIONS.get(exercise, [])

    def pause_for(self, exercise: str):
        """The pause that stops this exercise (its joint at High), or None."""
        hits = [self.paused[r] | {"region": r} for r in self.regions_of(exercise) if r in self.paused]
        return hits[0] if hits else None

    def high_for(self, exercise: str):
        return next((r for r in self.regions_of(exercise) if r in self.high), None)

    def recovering_for(self, exercise: str):
        return next((r for r in self.regions_of(exercise) if r in self.recovering), None)

    def medium_for(self, exercise: str):
        return next((r for r in self.regions_of(exercise) if r in self.medium), None)

    def change_lines(self) -> list[str]:
        return [f"{TITLE.get(c['region'], c['region'])} form risk went from {c['from']} to {c['to']}." for c in self.changes]


def gate(inj: InjuryContext | None, exercise: str, increase: bool = False) -> dict | None:
    """C1 — the ONE injury gate both Coach paths use. None = no injury reason; else
    {action: pause | reduce | hold, rule, region, pause?}. `increase`: the Coach wants to add volume."""
    if inj is None or not inj.used:
        return None
    p = inj.pause_for(exercise)
    if p:
        return {"action": "pause", "rule": "joint_pause", "region": p["region"], "pause": p}
    r = inj.high_for(exercise)
    if r:
        return {"action": "reduce", "rule": "form_risk_high", "region": r}
    if increase:
        r = inj.recovering_for(exercise)
        if r:
            return {"action": "hold", "rule": "form_risk_recovery", "region": r}
        r = inj.medium_for(exercise)
        if r:
            return {"action": "hold", "rule": "form_risk_medium", "region": r}
    return None


def pause_message(name: str, p: dict) -> str:
    score = f" (score {round(p['score'])})" if p.get("score") is not None else ""
    return (f"Pause {name} for now: your {LABEL[p['region']]} form risk is High{score}. Try an exercise that doesn't load "
            f"it. If you start {name} anyway, the app asks how your {LABEL[p['region']]} feels: Low or Medium gives a "
            f"lighter session.")


def hold_message(name: str, g: dict) -> str:
    if g["rule"] == "form_risk_medium":
        return f"{name[0].upper() + name[1:]}: no increase while your {LABEL[g['region']]} form risk is Medium."
    return (f"{name[0].upper() + name[1:]}: no increase yet: your {LABEL[g['region']]} form risk was High recently. "
            f"Increases come back after {C.RECOVERY_WEEKS} weeks at Low.")


def build_context(now: dict, week_ago: dict, two_weeks_ago: dict, today=None, tz=None, daily_high=None) -> InjuryContext:
    """From three injury summaries (now, 7 and 14 days ago) — form scores only (check-ins no longer count)."""
    paused = paused_regions(now["regions"], today, tz)
    high = [r for r in C.REGIONS if now["regions"][r]["level"] == "High"]
    medium = [r for r in C.REGIONS if now["regions"][r]["level"] == "Medium"]
    recovering = []
    for r in C.REGIONS:
        was_high = any(s["regions"][r]["level"] == "High" for s in (now, week_ago, two_weeks_ago))
        clean = now["regions"][r]["level"] == "Low" and week_ago["regions"][r]["level"] == "Low"
        if was_high and not clean and r not in high:
            recovering.append(r)
    changes = [{"region": r, "from": week_ago["regions"][r]["level"], "to": now["regions"][r]["level"]}
               for r in C.REGIONS
               if week_ago["regions"][r]["level"] and now["regions"][r]["level"]
               and week_ago["regions"][r]["level"] != now["regions"][r]["level"]]
    return InjuryContext(used=now["status"] == "ok", paused=paused, high=high, medium=medium, recovering=recovering,
                         changes=changes, daily_high=dict(daily_high or {}))
