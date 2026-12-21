"""Show-only meal plan: today + the week (docs/nutrition_simple_2_plan.md, item 1). READ-ONLY and deterministic from
user + date: no tables, no writes, nothing logged changes it.

Reuses the 6c planner (planner.rank / fit / portion scaling) and rules (cuisines, diet rules, allergies, "Don't suggest
again"). DESIGN CHOICES, unit-tested (tests/test_meal_week.py):

  targets      every day uses the user's CURRENT targets (there is no per-day target history), split 25/35/10/30 %;
               no targets (pregnancy, missing profile) → meal ideas at the template's own portions
  no repeats   each meal type keeps ONE fixed order per user (sha1(user | template)); day n takes the next meal(s)
               in that order: breakfast and snack index n, the two mains (lunch, dinner) 2n and 2n+1, all mod the list
               length. Any 3 days in a row therefore use different meals whenever the type has ≥ 3 meals (≥ 6 mains)
               that fit; with fewer, a repeat can't be avoided and is marked repeat=True. Within a day lunch and dinner
               are always different meals. The list per type = allowed meals whose smallest portion fits the slot
               (the 6c oversize rule, with the smaller of the lunch / dinner targets for mains).
  portions     the chosen meal is portioned to its slot's target with the 6c planner.fit (0.75–1.5×, whole pieces)
  no meal of a type allowed → the 6c lighter-option fallback (planner.rank over the other types), labelled
  ignored      meals logged, slots chosen, "picks" and the "eaten in the last 2 days" penalty (6c) — so the plan is
               the same all day
"""
from __future__ import annotations

import hashlib
from datetime import date, timedelta

from app.meals import planner

SLOT_IDX = {"breakfast": (1, 0), "snack": (1, 0), "lunch": (2, 0), "dinner": (2, 1)}   # (meals of its type a day, offset)


def order_key(user_id: str, template_id: str) -> str:
    return hashlib.sha1(f"{user_id}|{template_id}".encode()).hexdigest()


def _fits(t: dict, foods: dict, target: dict | None) -> bool:
    if not target or not target.get("kcal"):
        return True
    return planner.nutrients(planner.portion(t, foods, planner.SCALE[0]), foods)["kcal"] <= target["kcal"] * planner.OVERSIZE


def rotations(templates: list[dict], foods: dict, targets: dict, user_id: str) -> dict:
    """{meal type: the user's fixed order of the meals that fit}. Mains use the smaller of the lunch / dinner targets."""
    def smaller(a, b):
        if not a or not b:
            return a or b
        return a if a.get("kcal", 0) <= b.get("kcal", 0) else b
    per_type = {"breakfast": targets["breakfast"], "snack": targets["snack"], "main": smaller(targets["lunch"], targets["dinner"])}
    return {mt: sorted((t for t in templates if t["meal_type"] == mt and _fits(t, foods, tg)), key=lambda t: order_key(user_id, t["id"]))
            for mt, tg in per_type.items()}


def _rotation_ids(rot: dict, n: int) -> dict:
    """{slot: template id or None} for day ordinal n — O(1), no state, no chain."""
    out = {}
    for s in planner.SLOTS:
        lst = rot[planner.SLOT_TYPE[s]]
        per_day, off = SLOT_IDX[s]
        out[s] = lst[(n * per_day + off) % len(lst)]["id"] if lst else None
    return out


def plan_day(templates: list[dict], foods: dict, day_target: dict | None, split: dict, user_id: str, d: date,
             _label: bool = True) -> dict:
    """{date, slots: [{slot, template_id, name, items, nutrients, lighter_option, repeat}], total}.
    repeat = the meal was also planned on one of the 2 days before (those days' FINAL picks, fallbacks included)."""
    targets = planner.slot_targets(day_target, split, list(planner.SLOTS), {})
    rot = rotations(templates, foods, targets, user_id)
    by_id = {t["id"]: t for t in templates}
    n = d.toordinal()
    ids = _rotation_ids(rot, n)
    before = set()
    if _label:
        for k in (1, 2):
            prev = plan_day(templates, foods, day_target, split, user_id, d - timedelta(days=k), _label=False)
            before |= {sl["template_id"] for sl in prev["slots"] if sl["template_id"]}
    slots, used = [], set()
    for s in planner.SLOTS:
        tid, lighter = ids[s], False
        if tid is not None and tid not in used:
            items, nut, _, _ = planner.fit(by_id[tid], foods, targets[s])
            e = dict(template_id=tid, name=by_id[tid]["name"], items=items, nutrients=nut)
        else:                                              # no meal of this type allowed (or a 1-meal main list)
            ranked = planner.rank(templates, foods, s, targets[s], recent=set(), picks={}, exclude=used, seed=f"{user_id}|{s}")
            e = ranked[0] if ranked else None
            lighter = bool(e and e["lighter_option"])
        if e is None:
            slots.append(dict(slot=s, template_id=None, name=None, items=[], nutrients=None, lighter_option=False, repeat=False))
            continue
        used.add(e["template_id"])
        slots.append(dict(slot=s, template_id=e["template_id"], name=e["name"], items=e["items"], nutrients=e["nutrients"],
                          lighter_option=lighter, repeat=e["template_id"] in before))
    total = dict.fromkeys(("kcal", "protein", "carbs", "fat"), 0.0)
    for sl in slots:
        for k in total:
            total[k] += (sl["nutrients"] or {}).get(k, 0) or 0
    return dict(date=d.isoformat(), slots=slots, total={k: round(v, 1) for k, v in total.items()})


def week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())


def week_for(db, user, tz: str | None, start: date | None = None) -> dict:
    """GET /meal-plan/week: 7 days from `start` (default: this week's Monday, local). Reads only."""
    from app.meals import service
    from app.nutrition.journey_service import local_today
    today = local_today(tz)
    start = week_start(start or today)
    ctx = service.context(db, user, today)                    # allowed templates, foods, CURRENT targets, split
    days = [plan_day(ctx["allowed"], ctx["foods"], ctx["day_target"], ctx["split"], str(user.id), start + timedelta(days=i))
            for i in range(7)]
    p = ctx["prefs"]
    return dict(start=start.isoformat(), today=today.isoformat(), days=days, targets=ctx["day_target"],
                targets_note="current", targets_off=ctx["targets_off"], hide_calories=ctx["hide_calories"],
                message=ctx["message"], unmatched_allergies=ctx["unmatched"], split=ctx["split"],
                choices=dict(cuisines=list(p.cuisines or []), diet_rules=list(p.diet_rules or []), allergies=list(p.allergies or [])))
