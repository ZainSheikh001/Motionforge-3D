"""The deep weekly report (branch feature/weekly-report-deep, 2026-12-09) — PURE rules, no database.

One report per user per week, for EVERY user (Workout only too): the last completed Mon–Sun, day by day against
that day's plan, a verdict, a short transition and ONE suggestion. app/coach/report_service.py gathers the facts.

Verdict (`verdict`)
  Workout + Nutrition, targets on — by the NUTRITION goal on the 7-day AVERAGE weight vs the week before:
    lose      on track −1 % … −0.25 % a week (about −0.5 %) · slower → Behind · faster than −1 % → Ahead (too fast)
    gain      on track +0.25 % … +0.5 % · slower → Behind · faster → Ahead (too fast)
    maintain  on track within ±0.5 kg · otherwise Behind
    < 3 weigh-ins this week (or none the week before) → "Not enough weigh-ins to judge"
  CLOSE TO GOAL (2026-12-09, user's rule): a small gap is not a reason to change the plan. Just outside the on-track
  band is "Close to goal" → no change (a tip like rule 3's food tip may still show). Only past it (far) → one change.
    lose      close −0.10 … −0.25 % (slow) or −1 … −1.25 % (fast) · far: slower than −0.10 % / faster than −1.25 %
    gain      close +0.10 … +0.25 % or +0.5 … +0.75 % · far: under +0.10 % / over +0.75 %
    maintain  close 0.5 … 1.0 kg · far: more than 1.0 kg
    adherence / burn / days trained: close 70 … 80 % · sets reached their reps: close 80 … 90 %
    stamina / agility trend: close 0 … +5 % · far: it went down
  Workout + Nutrition, targets off → adherence only (≥ 80 % on track).
  Workout only — by the WORKOUT goal:
    weight / calories   burn ≥ 80 % of planned and adherence ≥ 80 % (+ the weight trend with ≥ 3 weigh-ins)
    strength / muscle   adherence ≥ 80 % and sets reached their reps ≥ 90 %
    stamina / agility   adherence ≥ 80 % and the Athlete stats trend (60-s challenge, else reps / min) up ≥ 5 %
    active              trained ≥ 80 % of the picked days
Food is judged only with ≥ 4 logged meal days; a day is on target within ±10 %.

ONE suggestion (`suggest`), the first rule that applies:
  1 safety      health check Yes (symptoms / known disease) → no increase, "Check with your doctor before training
                harder."; targets off → no calorie change; a joint at Medium / High → no extra sets
                (applied to the rule below: a blocked increase becomes this tip)
  2 adherence   reps adherence < 60 % OR < 60 % of the training days done (a day = >= 50 % of its reps) → −1 set
                if the week before was low too, else keep the plan (never more)
  3 food        W+N Behind and over the calorie target on at least half of ≥ 4 logged days → keep the workout, a food
                tip naming the days
  4 behind      FAR behind and adherence ≥ 80 % (and calories mostly on target) — the plan AND the calories together
                (user, 2026-12-09; one Accept, each part checked on its own): W+N lose → −100 kcal, + 1 set for strength /
                muscle / stamina / agility; gain → +100 kcal (+150 if no gain at all), + 1 set for muscle / strength;
                (before: one change only) W+N gain → +100 kcal (+150 when the weight didn't go up at all); Workout only →
                +1 set
  5 ahead       Ahead (too fast): lose → +100 / +150 kcal (Workout only: −1 set); gain → −100 kcal
  6 on_track    no change, encouragement · close (Close to goal): no change, "you're close"
  (keep         anything else: no change, the reason)
Limits: one report a week (its change may have 2 parts: sets + kcal); sets ±1 within 2–5; calories ±150 at most; a decrease never below max(BMR, TDEE − 500)
(at the limit: keep the plan + the two checks); the user's workout days NEVER change (a tip may point to Settings).
"""
from __future__ import annotations

from dataclasses import dataclass, field

ON_TARGET_PCT = 10            # a food day within ±10 % of its target is on target
MIN_WEIGH_INS = 3
MIN_MEAL_DAYS = 4
ADHERENCE_OK = 80
ADHERENCE_LOW = 60
DAYS_LOW_PCT = 60             # rule 2 also: fewer than 60 % of the training days done
DAY_DONE_SHARE = 0.5         # a training day is done from 50 % of its planned reps
BURN_OK = 80
SETS_REACHED_OK = 90
TREND_UP_PCT = 5
ACTIVE_DAYS_OK = 80
LOSE_ON = (-1.0, -0.25)       # % body weight a week
GAIN_ON = (0.25, 0.5)
MAINTAIN_KG = 0.5
KCAL_SMALL, KCAL_BIG = 100, 150
MAX_DEFICIT = 500
SETS_RANGE = (2, 5)
# Close to goal: just outside the on-track band → no change (only a far gap changes the plan / calories)
LOSE_CLOSE = (-1.25, -0.10)   # % a week: −1 … −1.25 (a bit fast) and −0.10 … −0.25 (a bit slow) are close
GAIN_CLOSE = (0.10, 0.75)
MAINTAIN_CLOSE_KG = 1.0
ADHERENCE_CLOSE = 70
BURN_CLOSE = 70
SETS_REACHED_CLOSE = 80
ACTIVE_DAYS_CLOSE = 70
TREND_CLOSE_PCT = 0           # stamina / agility: 0 … +5 % is close; went down = far
SET_GOALS = ("strength", "muscle", "stamina", "agility")     # W+N lose, Behind → +1 set (else −100 kcal)
GOAL_NAMES = {"strength": "Build Strength", "muscle": "Build Muscle", "weight": "Lose Weight", "active": "Stay Active",
              "stamina": "Improve Stamina", "calories": "Burn Calories", "agility": "Improve Agility"}
N_GOAL_NAMES = {"lose": "Lose weight", "gain": "Gain weight", "maintain": "Maintain weight"}
DOCTOR = "Check with your doctor before training harder."
SINGLE_TITLE = {("sets", True): "Add 1 set", ("sets", False): "Drop 1 set", ("kcal", True): "Eat a little more",
                ("kcal", False): "Eat a little less"}


def names(days: list[str]) -> str:
    """["Tue", "Thu", "Sat"] → "Tue, Thu and Sat"."""
    return days[0] if len(days) == 1 else ", ".join(days[:-1]) + " and " + days[-1] if days else ""


def kg(x: float) -> str:
    """+0.05 / −0.3 (kg change, real minus sign; 2 decimals under 0.1 kg so a small change never reads "−0.0")."""
    t = f"{x:+.2f}" if abs(x) < 0.1 else f"{x:+.1f}"
    return t.replace("-", "−")


def signed(x: float, nd: int = 2) -> str:
    return f"{x:+.{nd}f}".replace("-", "−")


def food_status(eaten: float | None, target: float | None) -> str | None:
    if not target:
        return None
    if eaten is None:
        return "not_logged"
    off = (eaten - target) / target * 100
    return "on" if abs(off) <= ON_TARGET_PCT else "over" if off > 0 else "under"


def pct(a: float | None, b: float | None) -> int | None:
    return None if a is None or not b else round(a / b * 100)


@dataclass
class Inputs:
    nutrition: bool                     # Workout + Nutrition
    targets_on: bool = False
    n_goal: str | None = None           # lose | maintain | gain
    w_goal: str = "strength"
    # workouts
    planned_reps: int = 0
    done_reps: int = 0                  # capped per planned exercise and day (never > 100 %)
    adherence: int | None = None        # %
    adherence_prev: int | None = None
    sets_reached: int | None = None     # % of plan sets that reached their reps
    picked_days: int = 0
    trained_picked_days: int = 0
    days_done: int = 0                  # training days with >= 50 % of their planned reps
    days_planned: int = 0               # training days with planned reps (not all paused)
    prev_low: bool | None = None        # the week before also hit rule 2 (None = use adherence_prev)
    missed_days: list = field(default_factory=list)       # ["Tue", …] picked days with nothing done
    short_days: list = field(default_factory=list)        # picked days partly done
    burned: int = 0
    planned_burn: int = 0
    burn: int | None = None             # %
    stats: dict | None = None           # {metric, label, this, prev, pct}
    # weight
    weigh_ins: int = 0
    avg_kg: float | None = None
    prev_avg_kg: float | None = None
    rate_pct: float | None = None
    delta_kg: float | None = None
    # food
    meal_days: int = 0
    on_days: list = field(default_factory=list)
    over_days: list = field(default_factory=list)
    under_days: list = field(default_factory=list)
    target_kcal: int | None = None
    bmr: int | None = None
    tdee: int | None = None
    # safety
    health_check: bool = False
    targets_off_reason: str | None = None
    joints: dict = field(default_factory=dict)            # {region label: "Medium" | "High"} for planned exercises
    under_18: bool = False
    # plan
    sets_now: int | None = None         # the main exercises' sets next week (before a change)
    change_this_week: bool = False      # a plan change already made this week (one change a week)


def low_week(adherence: int | None, days_done: int, days_planned: int) -> bool:
    """Rule 2: reps adherence < 60 %, or fewer than 60 % of the training days done (>= 50 % of a day's reps)."""
    return (adherence is not None and adherence < ADHERENCE_LOW) or (
        days_planned > 0 and days_done * 100 < DAYS_LOW_PCT * days_planned)


def verdict(i: Inputs) -> dict:
    """{status: behind | close | on_track | ahead | not_enough, reason, how: [lines]} (close: + near = behind | ahead)."""
    how = []
    adh = i.adherence
    if i.days_planned:
        how.append(f"{i.days_done} of {i.days_planned} training days done (a day counts from 50% of its planned reps).")

    def close(near, reason):
        return dict(status="close", near=near, reason=reason, how=how)

    def adherence_only(label):
        if adh is None:
            return dict(status="not_enough", reason="No planned workouts last week to judge.", how=how)
        how.append(f"{label}: adherence {adh}% (on track from {ADHERENCE_OK}%, close from {ADHERENCE_CLOSE}%).")
        if adh >= ADHERENCE_OK:
            return dict(status="on_track", reason=f"You did {adh}% of your planned reps.", how=how)
        if adh >= ADHERENCE_CLOSE:
            return close("behind", f"You did {adh}% of your planned reps: close to the {ADHERENCE_OK}% goal.")
        return dict(status="behind", reason=f"You did {adh}% of your planned reps.", how=how)

    if i.nutrition and i.targets_on:
        goal = i.n_goal or "maintain"
        how.append(f"Judged by your nutrition goal ({N_GOAL_NAMES[goal]}) on the 7-day average weight, not single days.")
        if i.weigh_ins < MIN_WEIGH_INS or i.prev_avg_kg is None or i.avg_kg is None:
            how.append(f"{i.weigh_ins} weigh-in{'s' if i.weigh_ins != 1 else ''} last week; {MIN_WEIGH_INS} are needed"
                       + ("" if i.prev_avg_kg is not None else ", and at least 1 the week before") + ".")
            return dict(status="not_enough", reason="Not enough weigh-ins to judge.", how=how)
        how.append(f"Average weight {i.prev_avg_kg:.1f} → {i.avg_kg:.1f} kg ({kg(i.delta_kg)} kg, {signed(i.rate_pct)}% a week).")
        r = i.rate_pct
        if goal == "lose":
            how.append("Goal: about −0.5% a week (on track −0.25% to −1%; close, no change: −0.10% to −0.25% or −1% to "
                       "−1.25%; past that the coach suggests one change).")
            if r < LOSE_ON[0]:
                if r >= LOSE_CLOSE[0]:
                    return close("ahead", f"You lost {abs(r):.2f}% in a week: a little faster than −1%, close enough to keep "
                                          f"your plan.")
                return dict(status="ahead", reason=f"You lost {abs(r):.1f}% in a week: faster than the safe −1%.", how=how)
            if r <= LOSE_ON[1]:
                return dict(status="on_track", reason=f"Your average weight went down {abs(r):.2f}%: right on pace.", how=how)
            if r <= LOSE_CLOSE[1]:
                return close("behind", f"Your average weight moved {kg(i.delta_kg)} kg ({signed(r)}%): a little slower than "
                                       f"−0.25%, close enough to keep your plan.")
            return dict(status="behind", reason=f"Your average weight moved {kg(i.delta_kg)} kg ({signed(r)}%), slower than "
                                                f"the −0.5% a week goal.", how=how)
        if goal == "gain":
            how.append("Goal: +0.25% to +0.5% a week (close, no change: +0.10% to +0.25% or +0.5% to +0.75%; past that "
                       "the coach suggests one change).")
            if r > GAIN_ON[1]:
                if r <= GAIN_CLOSE[1]:
                    return close("ahead", f"You gained {r:.2f}% in a week: a little faster than +0.5%, close enough to keep "
                                          f"your plan.")
                return dict(status="ahead", reason=f"You gained {r:.1f}% in a week: faster than +0.5%.", how=how)
            if r >= GAIN_ON[0]:
                return dict(status="on_track", reason=f"Your average weight went up {r:.2f}%: right on pace.", how=how)
            if r >= GAIN_CLOSE[0]:
                return close("behind", f"Your average weight moved {kg(i.delta_kg)} kg ({signed(r)}%): a little slower than "
                                       f"+0.25%, close enough to keep your plan.")
            return dict(status="behind", reason=f"Your average weight moved {kg(i.delta_kg)} kg ({signed(r)}%), slower than "
                                                f"the +0.25% a week goal.", how=how)
        how.append(f"Goal: stay within ±{MAINTAIN_KG} kg (close, no change: up to ±{MAINTAIN_CLOSE_KG} kg).")
        if abs(i.delta_kg) <= MAINTAIN_KG:
            return dict(status="on_track", reason=f"Your average weight stayed within {MAINTAIN_KG} kg.", how=how)
        if abs(i.delta_kg) <= MAINTAIN_CLOSE_KG:
            return close("behind", f"Your average weight moved {kg(i.delta_kg)} kg: a little outside ±{MAINTAIN_KG} kg, "
                                   f"close enough to keep your plan.")
        return dict(status="behind", reason=f"Your average weight moved {kg(i.delta_kg)} kg (goal: within ±{MAINTAIN_KG} kg).",
                    how=how)
    if i.nutrition:
        how.append(f"Your calorie targets are off ({i.targets_off_reason or 'not set'}), so only your workouts are judged.")
        return adherence_only("Workouts")

    # Workout only: by the workout goal
    g = i.w_goal
    how.append(f"Judged by your workout goal ({GOAL_NAMES.get(g, g)}).")
    if adh is None:
        return dict(status="not_enough", reason="No planned workouts last week to judge.", how=how)
    if g in ("weight", "calories"):
        how.append(f"Burned {i.burn if i.burn is not None else '—'}% of planned calories; adherence {adh}%.")
        if i.rate_pct is not None and i.weigh_ins >= MIN_WEIGH_INS:
            how.append(f"Average weight {i.prev_avg_kg:.1f} → {i.avg_kg:.1f} kg ({signed(i.rate_pct)}% a week).")
            if i.rate_pct < LOSE_CLOSE[0]:
                return dict(status="ahead", reason=f"You lost {abs(i.rate_pct):.1f}% in a week: faster than the safe −1%.", how=how)
        burn = i.burn or 0
        if burn < BURN_CLOSE or adh < ADHERENCE_CLOSE:
            return dict(status="behind", reason=f"You burned {burn}% of your planned calories and did {adh}% of your planned reps.",
                        how=how)
        if burn < BURN_OK or adh < ADHERENCE_OK:
            return close("behind", f"You burned {burn}% of your planned calories and did {adh}% of your planned reps: close to "
                                   f"the {BURN_OK}% goal.")
        if i.rate_pct is not None and i.weigh_ins >= MIN_WEIGH_INS and i.rate_pct > LOSE_ON[1]:
            if i.rate_pct <= LOSE_CLOSE[1]:
                return close("behind", f"Your workouts were done; your average weight moved {kg(i.delta_kg)} kg, close to pace.")
            return dict(status="behind", reason=f"Your workouts were done, but your average weight moved {kg(i.delta_kg)} kg.", how=how)
        if i.rate_pct is not None and i.weigh_ins >= MIN_WEIGH_INS and i.rate_pct < LOSE_ON[0]:
            return close("ahead", f"You lost {abs(i.rate_pct):.2f}% in a week: a little faster than −1%, close enough to keep "
                                  f"your plan.")
        return dict(status="on_track", reason=f"You burned {i.burn}% of your planned calories.", how=how)
    if g in ("strength", "muscle"):
        sr = i.sets_reached
        how.append(f"Adherence {adh}%; sets that reached their reps {sr if sr is not None else '—'}%.")
        if adh >= ADHERENCE_OK and (sr is None or sr >= SETS_REACHED_OK):
            return dict(status="on_track", reason=f"You did {adh}% of your planned reps.", how=how)
        if adh >= ADHERENCE_CLOSE and (sr is None or sr >= SETS_REACHED_CLOSE):
            return close("behind", f"You did {adh}% of your planned reps" + (f" and {sr}% of your sets reached their reps"
                                   if sr is not None else "") + ": close to the goal.")
        return dict(status="behind", reason=f"You did {adh}% of your planned reps" + (
            f" and {sr}% of your sets reached their reps." if sr is not None and sr < SETS_REACHED_OK else "."), how=how)
    if g in ("stamina", "agility"):
        s = i.stats
        how.append(f"Adherence {adh}%." + (f" {s['label']}: {s['prev']} → {s['this']} ({s['pct']:+d}%)." if s else
                                          " No Athlete stats in both weeks: adherence only."))
        if adh < ADHERENCE_CLOSE:
            return dict(status="behind", reason=f"You did {adh}% of your planned reps.", how=how)
        if s and s["pct"] < TREND_CLOSE_PCT:
            return dict(status="behind", reason=f"Your {s['label'].lower()} went down ({s['prev']} → {s['this']}).", how=how)
        if adh < ADHERENCE_OK:
            return close("behind", f"You did {adh}% of your planned reps: close to the {ADHERENCE_OK}% goal.")
        if s and s["pct"] < TREND_UP_PCT:
            return close("behind", f"Your {s['label'].lower()} went {s['prev']} → {s['this']} ({s['pct']:+d}%): close to the "
                                   f"+{TREND_UP_PCT}% goal.")
        return dict(status="on_track", reason="Your workouts were done" + (f" and your {s['label'].lower()} went up." if s else "."),
                    how=how)
    share = pct(i.trained_picked_days, i.picked_days) or 0
    how.append(f"You trained on {i.trained_picked_days} of your {i.picked_days} workout days.")
    if share >= ACTIVE_DAYS_OK:
        return dict(status="on_track", reason=f"You trained on {i.trained_picked_days} of {i.picked_days} workout days.", how=how)
    if share >= ACTIVE_DAYS_CLOSE:
        return close("behind", f"You trained on {i.trained_picked_days} of {i.picked_days} workout days: close to the goal.")
    return dict(status="behind", reason=f"You trained on {i.trained_picked_days} of {i.picked_days} workout days.", how=how)


def _kcal_step(i: Inputs, sign: int, big: bool) -> dict | None:
    if i.target_kcal is None:
        return None
    d = (KCAL_BIG if big else KCAL_SMALL) * sign
    return dict(field="kcal", exercise="_kcal", delta=d, from_value=i.target_kcal, to_value=i.target_kcal + d)


def _sets_step(i: Inputs, sign: int) -> dict | None:
    if i.sets_now is None:
        return None
    to = i.sets_now + sign
    if not (SETS_RANGE[0] <= to <= SETS_RANGE[1]):
        return None
    return dict(field="sets", exercise="_all", delta=sign, from_value=i.sets_now, to_value=to)


def change_text(c: dict) -> str:
    if c["field"] == "kcal":
        more = c["delta"] > 0
        return (f"Eat {abs(c['delta'])} kcal {'more' if more else 'less'} a day: {c['from_value']:,} → {c['to_value']:,} kcal.")
    n = abs(c["delta"])
    return (f"{'Add' if c['delta'] > 0 else 'Drop'} {n} set {'to' if c['delta'] > 0 else 'from'} each exercise: "
            f"{c['from_value']} → {c['to_value']} sets.")


def change_short(c: dict) -> str:
    """"+1 set" / "−100 kcal"."""
    sign = "+" if c["delta"] > 0 else "−"
    return f"{sign}{abs(c['delta'])} kcal" if c["field"] == "kcal" else f"{sign}{abs(c['delta'])} set"


def _blocked(i: Inputs, c: dict) -> str | None:
    """Rule 1 (safety): why this change may not be offered, or None."""
    if c["field"] == "sets" and c["delta"] > 0:
        if i.health_check:
            return "your health check advised talking to a doctor first"
        if i.joints:
            j = ", ".join(f"{r} {lvl}" for r, lvl in i.joints.items())
            return f"no extra sets while a joint is at Medium or High ({j})"
    if c["field"] == "kcal":
        if not i.targets_on:
            return "your calorie targets are off"
        if c["delta"] < 0 and i.health_check:
            return "your health check advised talking to a doctor first"
        if c["delta"] < 0 and i.under_18:
            return "calorie targets don't go lower under 18"
    return None


def suggest(i: Inputs, v: dict) -> dict:
    """{rule (1–6, 0 = keep), outcome, kind: change | tip, change?, title, text, cause, tips[]}"""
    st = v["status"]
    adh = i.adherence

    def tip(rule, outcome, title, text, cause, tips=()):
        return dict(rule=rule, outcome=outcome, kind="tip", change=None, title=title, text=text, cause=cause, tips=list(tips))

    def change(rule, outcome, c, title, text, cause):
        if c is None:
            return tip(rule, outcome, "Keep your plan", "Your plan is already at its limit here, so it stays as it is.", cause)
        why = _blocked(i, c)
        if why:
            return tip(1, "safety", "No increase this week", f"{why[0].upper()}{why[1:]}, so your plan stays as it is.", cause,
                       [DOCTOR] if i.health_check else [])
        if c["field"] == "kcal" and c["delta"] < 0 and None not in (i.bmr, i.tdee):
            floor = max(i.bmr, i.tdee - MAX_DEFICIT)
            if c["to_value"] < floor:
                return tip(rule, outcome, "Keep your plan",
                           "Your calorie target is already as low as it safely goes, so it stays as it is. "
                           "Two things worth checking:", cause, ["activity_level", "log_everything"])
        if i.change_this_week:
            return tip(rule, outcome, "Keep your plan", "You already changed your plan this week (one change a week).", cause)
        return dict(rule=rule, outcome=outcome, kind="change", change=c, changes=[c], title=title,
                    text=f"{text} {change_text(c)}", cause=cause, tips=[])

    def changes(rule, outcome, cs, title, text, cause):
        """FAR behind on a weight goal (user's rule 2026-12-09): the plan AND the calories change together, one
        Accept. Each part is checked on its own (safety, the calorie floor, the sets limits); the parts that pass
        are offered; none → the tip the first part would give."""
        cs = [c for c in cs if c is not None]
        ok, at_floor = [], None
        for c in cs:
            if _blocked(i, c):
                continue
            if c["field"] == "kcal" and c["delta"] < 0 and None not in (i.bmr, i.tdee) and c["to_value"] < max(i.bmr, i.tdee - MAX_DEFICIT):
                at_floor = c                              # the calorie side is shown, not changed (the safety floor)
                continue
            ok.append(c)
        if not ok:                                        # every part blocked: the first part's tip (safety / floor / limit)
            return change(rule, outcome, cs[0] if cs else None, title, text, cause)
        if len(ok) == 1 or i.change_this_week:
            out = change(rule, outcome, ok[0], SINGLE_TITLE[(ok[0]["field"], ok[0]["delta"] > 0)], text, cause)
            if at_floor is not None and out["kind"] == "change":
                out["tips"] = [f"Your calorie target stays at {at_floor['from_value']:,} kcal: it is already the lowest safe "
                               f"target for you (your daily burn − {MAX_DEFICIT} kcal). Two things worth checking:",
                               "activity_level", "log_everything"]
            return out
        return dict(rule=rule, outcome=outcome, kind="change", change=ok[0], changes=ok, title=title,
                    text=f"{text} " + " ".join(change_text(c) for c in ok), cause=cause, tips=[])

    missed = names(i.missed_days)
    # 2 · reps adherence < 60 % OR fewer than 60 % of the training days done → keep or fewer sets, never more
    if low_week(adh, i.days_done, i.days_planned):
        cause = (f"You did {adh}% of your planned reps and {i.days_done} of {i.days_planned} training days"
                 + (f"; you missed {missed}." if missed else "."))
        days_tip = "If your workout days don't fit your week, you can change your days in Settings."
        prev_low = i.prev_low if i.prev_low is not None else (i.adherence_prev is not None and i.adherence_prev < ADHERENCE_LOW)
        if prev_low:
            c = _sets_step(i, -1)
            if c:
                return change(2, "adherence", c, "Make it easier to fit in", "Two light weeks in a row.", cause) | {"tips": [days_tip]}
        return tip(2, "adherence", "Keep your plan",
                   "Keep the same plan next week and aim to do every planned workout. No extra sets until you do.",
                   cause, [days_tip])
    # 3 · food: W+N Behind, over target on at least half of ≥ 4 logged days
    slow = st == "behind" or (st == "close" and v.get("near") == "behind")
    if (i.nutrition and i.targets_on and slow and i.meal_days >= MIN_MEAL_DAYS and len(i.over_days) >= 2
            and len(i.over_days) * 2 >= i.meal_days):
        cause = (f"You were over your calorie target on {names(i.over_days)} "
                 f"({len(i.over_days)} of {i.meal_days} logged days).")
        return tip(3, "food", "Keep your workouts; tighten those days",
                   f"Keep your workout plan as it is. Plan {names(i.over_days)} ahead: log meals before you eat and keep "
                   f"those days near {i.target_kcal:,} kcal.", cause)
    # close to goal: a small gap is not a reason to change anything
    if st == "close":
        return tip(6, "keep", "Keep your plan", "You're close to your goal, so nothing changes. Keep the same plan next week.",
                   v["reason"])
    food_ok = not (i.nutrition and i.targets_on and i.meal_days >= MIN_MEAL_DAYS) or len(i.on_days) * 2 >= i.meal_days
    # 4 · Behind, adherence ≥ 80 % (and calories on target)
    if st == "behind" and adh is not None and adh >= ADHERENCE_OK and food_ok:
        cause = v["reason"] + f" You did {adh}% of your planned reps" + (
            f" and were on your calorie target on {len(i.on_days)} of {i.meal_days} logged days." if i.nutrition and i.targets_on
            and i.meal_days else ".")
        if i.nutrition and i.targets_on:
            if i.n_goal == "lose":                                    # far behind: −100 kcal (+ 1 set for set goals)
                if i.w_goal in SET_GOALS:
                    return changes(4, "behind", [_sets_step(i, +1), _kcal_step(i, -1, False)], "Add 1 set and eat a little less",
                                   "Your workouts and food were on plan.", cause)
                return change(4, "behind", _kcal_step(i, -1, False), "Eat a little less", "Your workouts and food were on plan.", cause)
            if i.n_goal == "gain":
                big = i.rate_pct is not None and i.rate_pct <= 0          # far behind: no gain at all → +150, else +100
                if i.w_goal in ("muscle", "strength"):                    # + 1 set to build on the extra food
                    return changes(4, "behind", [_kcal_step(i, +1, big), _sets_step(i, +1)], "Eat a little more and add 1 set",
                                   "Your workouts and food were on plan.", cause)
                return change(4, "behind", _kcal_step(i, +1, big), "Eat a little more", "Your workouts and food were on plan.", cause)
            return tip(4, "behind", "Keep your plan", "Keep your plan and keep logging: your weight should settle.", cause)
        return change(4, "behind", _sets_step(i, +1), "Add 1 set", "You did your workouts.", cause)
    # 5 · Ahead (too fast)
    if st == "ahead":
        cause = v["reason"]
        if i.nutrition and i.targets_on:
            if i.n_goal == "gain":
                return change(5, "ahead", _kcal_step(i, -1, False), "Eat a little less", "Slow down a little.", cause)
            big = i.rate_pct is not None and i.rate_pct < -1.5
            return change(5, "ahead", _kcal_step(i, +1, big), "Eat a little more", "Slow down to a safe pace.", cause)
        return change(5, "ahead", _sets_step(i, -1), "Ease off a little", "Slow down to a safe pace.", cause)
    # 6 · on track
    if st == "on_track":
        return tip(6, "on_track", "Keep it up", "You're on track. Keep the same plan next week.", v["reason"])
    if st == "not_enough" and i.nutrition and i.targets_on:
        return tip(0, "keep", "Keep your plan",
                   "Keep your plan. Weigh in on Monday, Wednesday and Friday mornings so the coach can judge next week.",
                   v["reason"])
    cause = v["reason"] + (f" You missed {missed}." if missed else "")
    return tip(0, "keep", "Keep your plan", "Keep your plan and aim to do every planned workout next week.", cause)


def decide(i: Inputs) -> tuple[dict, dict]:
    v = verdict(i)
    s = suggest(i, v)
    if i.health_check and DOCTOR not in s["tips"]:
        s["tips"] = [*s["tips"], DOCTOR]
    return v, s


def transition(prev: dict | None, i: Inputs) -> str:
    """Last week's change line: "Last week you accepted +1 set. Your adherence stayed at 90% and your average weight
    moved −0.3 kg." / "You kept your plan last week." / first report."""
    if prev is None:
        return "This is your first weekly report."
    c = prev.get("change")
    cs = prev.get("changes") or ([c] if c else [])
    if cs and prev.get("decision") == "accepted":
        head = f"Last week you accepted {' and '.join(change_short(x) for x in cs)}."
    else:
        head = "You kept your plan last week."
    bits = []
    pa = prev.get("adherence")
    if pa is not None and i.adherence is not None:
        bits.append(f"your adherence stayed at {i.adherence}%" if abs(pa - i.adherence) < 3 else
                    f"your adherence went from {pa}% to {i.adherence}%")
    if i.delta_kg is not None:
        bits.append(f"your average weight moved {kg(i.delta_kg)} kg")
    if not bits:
        return head
    tail = " and ".join(bits)
    return f"{head} {tail[0].upper()}{tail[1:]}."
