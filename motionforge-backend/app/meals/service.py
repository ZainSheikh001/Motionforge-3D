"""Meal plan service (Checkpoint 6c): the user's own set-up choices + targets + today's logged meals → a plan.
Only for nutrition-layer-ON users. Nutrition always from food_items. Photos never involved."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.meals import planner, rules
from app.meals.catalog import TEMPLATES
from app.meals.models import MealPlan, TemplateFeedback
from app.nutrition.journey_service import local_today, targets_for
from app.nutrition.models import FoodItem, MealLog
from app.preferences.models import UserPreferences
from app.timeutil import utcnow
from app.users.models import User

DEFAULT_TIMES = {"breakfast": 8 * 60, "lunch": 13 * 60, "snack": 17 * 60, "dinner": 20 * 60}
PLAN_NOTE = "plan:"                                   # meal_logs.note of a meal logged from the plan


def templates() -> list[dict]:
    return [dict(id=t, name=n, cuisine=c, meal_type=m, items=[dict(food_id=f, amount=a, unit=u) for f, a, u in items])
            for t, n, c, m, items in TEMPLATES]


def foods(db: Session) -> dict:
    out = {}
    for f in db.execute(select(FoodItem)).scalars():
        default = next((s for s in (f.servings or []) if s.get("default")), (f.servings or [{}])[0] if f.servings else {})
        out[f.id] = dict(name=f.name, aliases=list(f.aliases or []), category=f.category, piece_g=float(default.get("grams") or 100),
                         per100=dict(kcal=float(f.kcal_100g), protein=float(f.protein_100g), carbs=float(f.carbs_100g),
                                     fat=float(f.fat_100g), fiber=float(f.fiber_100g) if f.fiber_100g is not None else 0.0))
    return out


def _prefs(db: Session, user: User) -> UserPreferences:
    p = db.get(UserPreferences, user.id)
    if not (p and p.nutrition_enabled):
        raise HTTPException(status_code=409, detail="Meal plans need the nutrition layer on (Settings → Nutrition & health)")
    return p


def context(db: Session, user: User, day: date) -> dict:
    p = _prefs(db, user)
    fs = foods(db)
    cuisines, message = rules.cuisines_for(list(p.cuisines or []))
    tags, free = rules.allergy_tags(list(p.allergies or []))
    unmatched = rules.unmatched(free, fs)
    fb = {r.template_id: r for r in db.execute(select(TemplateFeedback).where(TemplateFeedback.user_id == user.id)).scalars()}
    hidden = {k for k, r in fb.items() if r.hidden}
    allowed = [t for t in templates() if rules.template_allowed(
        t, cuisines=cuisines, diet=set(p.diet_rules or []), allergen_tags=tags, free_terms=free, unmatched_terms=unmatched,
        foods=fs, hidden=hidden)]
    t = targets_for(db, user)
    day_target = {k: t["targets"][k] for k in ("kcal", "protein", "carbs", "fat")} if t.get("ready") else None
    split = dict(planner.SPLIT, **(getattr(p, "meal_split", None) or {}))
    # today's logged meals by slot (meal_type); other meals still count toward what's used
    meals = db.execute(select(MealLog).where(MealLog.user_id == user.id, MealLog.local_date == day)
                       .options(selectinload(MealLog.items))).scalars().all()
    eaten: dict[str, dict] = {}
    for m in meals:
        key = m.meal_type if m.meal_type in planner.SLOTS else "_other"
        nut = eaten.setdefault(key, dict.fromkeys(("kcal", "protein", "carbs", "fat"), 0.0))
        for k in nut:
            nut[k] += float(getattr_item_sum(m, k))
    recent = set()
    for m in db.execute(select(MealLog).where(MealLog.user_id == user.id, MealLog.local_date >= day - timedelta(days=2),
                                              MealLog.local_date < day)).scalars():
        if (m.note or "").startswith(PLAN_NOTE):
            recent.add(m.note[len(PLAN_NOTE):])
    for mp in db.execute(select(MealPlan).where(MealPlan.user_id == user.id, MealPlan.local_date >= day - timedelta(days=2),
                                                MealPlan.local_date < day)).scalars():
        recent |= {e.get("template_id") for e in (mp.fixed or {}).values()} | set((mp.shown or {}).values())
    return dict(prefs=p, foods=fs, allowed=allowed, message=message, unmatched=unmatched, day_target=day_target, split=split,
                eaten=eaten, recent={r for r in recent if r}, picks={k: r.picks for k, r in fb.items()},
                targets_off=t.get("off") == "pregnancy", hide_calories=t.get("hide_calories", False), targets=t)


def getattr_item_sum(m: MealLog, k: str) -> float:
    return sum(float(getattr(i, k) or 0) for i in m.items)


def _plan_row(db: Session, user: User, day: date) -> MealPlan:
    row = db.get(MealPlan, (user.id, day))
    if row is None:
        row = MealPlan(user_id=user.id, local_date=day, fixed={}, shown={})
        db.add(row)
    return row


def shortfall_message(ctx: dict, plan: dict) -> str | None:
    """E2E 2026-12-06: say why when the plan can't reach the day's calories (few meals fit the user's food choices)."""
    tgt = (ctx.get("day_target") or {}).get("kcal")
    if not tgt:
        return None
    planned = planner.day_total(plan)["kcal"]
    if planned >= planner.FILL_BELOW * tgt:
        return None
    n = len(ctx["allowed"])
    return (f"Your food choices fit only {n} {'meal' if n == 1 else 'meals'}: the plan reaches {round(100 * planned / tgt)} % of "
            f"your calorie target. Add a cuisine (Profile → Nutrition & health) for more variety.")


def _out(ctx: dict, plan: dict, day: date) -> dict:
    slots = []
    for s in planner.SLOTS:
        e = plan[s]
        slots.append(dict(slot=s, **{k: v for k, v in e.items() if k != "target"},
                          slot_target=e.get("target")))
    msg = " ".join(m for m in (ctx["message"], shortfall_message(ctx, plan)) if m) or None
    return dict(date=day.isoformat(), slots=slots, message=msg, unmatched_allergies=ctx["unmatched"],
                targets=ctx["day_target"], targets_off=ctx["targets_off"], hide_calories=ctx["hide_calories"],
                split=ctx["split"], planned_total=planner.day_total(plan), choices=dict(
                    cuisines=list(ctx["prefs"].cuisines or []), diet_rules=list(ctx["prefs"].diet_rules or []),
                    allergies=list(ctx["prefs"].allergies or [])),
                allowed_count=len(ctx["allowed"]))


def plan_for(db: Session, user: User, tz: str | None) -> dict:
    day = local_today(tz)
    ctx = context(db, user, day)
    row = _plan_row(db, user, day)
    # a fixed choice for a slot that has since been logged, or that the rules no longer allow, is dropped
    allowed_ids = {t["id"] for t in ctx["allowed"]}
    fixed = {s: e for s, e in (row.fixed or {}).items() if s not in ctx["eaten"] and e.get("template_id") in allowed_ids}
    plan = planner.plan_day(ctx["allowed"], ctx["foods"], ctx["day_target"], split=ctx["split"], eaten=ctx["eaten"],
                            fixed=fixed, recent=ctx["recent"], picks=ctx["picks"], seed=f"{user.id}|{day}")
    row.fixed = fixed
    row.shown = {s: e["template_id"] for s, e in plan.items() if e.get("template_id")}
    row.updated_at = utcnow()
    db.commit()
    return _out(ctx, plan, day)


def swap_options(db: Session, user: User, slot: str, tz: str | None) -> dict:
    if slot not in planner.SLOTS:
        raise HTTPException(status_code=422, detail="unknown slot")
    current = plan_for(db, user, tz)
    day = local_today(tz)
    ctx = context(db, user, day)
    cur = next(s for s in current["slots"] if s["slot"] == slot)
    if cur.get("status") not in ("planned", "chosen"):
        raise HTTPException(status_code=409, detail="This meal is already logged")
    others = {s["template_id"] for s in current["slots"] if s.get("template_id") and s["slot"] != slot}
    ranked = planner.rank(ctx["allowed"], ctx["foods"], slot, cur.get("slot_target"), recent=ctx["recent"], picks=ctx["picks"],
                          exclude=others | {cur["template_id"]}, seed=f"{user.id}|{day}|{slot}|swap")
    opts = [dict(**o, labels=planner.diff_labels(o["nutrients"], cur["nutrients"], ctx["hide_calories"])) for o in ranked[:3]]
    return dict(slot=slot, current=cur, options=opts, hide_calories=ctx["hide_calories"])


def choose(db: Session, user: User, slot: str, template_id: str, tz: str | None) -> dict:
    day = local_today(tz)
    ctx = context(db, user, day)
    tpl = next((t for t in ctx["allowed"] if t["id"] == template_id), None)
    if tpl is None or tpl["meal_type"] != planner.SLOT_TYPE.get(slot):
        raise HTTPException(status_code=422, detail="That meal isn't available for this slot")
    current = plan_for(db, user, tz)
    target = next(s for s in current["slots"] if s["slot"] == slot).get("slot_target")
    items, nut, scale, _ = planner.fit(tpl, ctx["foods"], target)
    row = _plan_row(db, user, day)
    row.fixed = {**(row.fixed or {}), slot: dict(template_id=tpl["id"], name=tpl["name"], cuisine=tpl["cuisine"], items=items,
                                                 nutrients=nut, scale=round(scale, 2))}
    fb = db.get(TemplateFeedback, (user.id, tpl["id"])) or TemplateFeedback(user_id=user.id, template_id=tpl["id"], picks=0, hidden=False)
    fb.picks = (fb.picks or 0) + 1
    db.add(fb)
    db.commit()
    return plan_for(db, user, tz)                      # the rest of the day rebalances around the choice


def hide(db: Session, user: User, template_id: str, tz: str | None) -> dict:
    if template_id not in {t["id"] for t in templates()}:
        raise HTTPException(status_code=404, detail="Unknown meal")
    fb = db.get(TemplateFeedback, (user.id, template_id)) or TemplateFeedback(user_id=user.id, template_id=template_id, picks=0, hidden=False)
    fb.hidden = True
    db.add(fb)
    db.commit()
    return plan_for(db, user, tz)


def next_meal(db: Session, user: User, tz: str | None) -> dict:
    """What should I eat? The next open slot (by meal time), fitted to what is left of today."""
    current = plan_for(db, user, tz)
    open_slots = [s for s in current["slots"] if s.get("status") in ("planned", "chosen")]
    if not open_slots:
        return dict(slot=None, message="Everything for today is logged. Nice work.", options=[])
    p = _prefs(db, user)
    try:
        now = datetime.now(ZoneInfo(tz or "UTC"))
    except Exception:
        now = datetime.now(ZoneInfo("UTC"))
    minute = now.hour * 60 + now.minute
    times = dict(DEFAULT_TIMES)
    mts = sorted((m.hour * 60 + m.minute) for m in (p.meal_times or []))
    if len(mts) >= 3:                                  # the user's own meal times, in order
        times.update(breakfast=mts[0], lunch=mts[1], dinner=mts[-1])
    candidates = [s for s in open_slots if times[s["slot"]] + 120 >= minute] or open_slots[-1:]
    slot = min(candidates, key=lambda s: times[s["slot"]])["slot"]
    sw = swap_options(db, user, slot, tz)
    cur = next(s for s in current["slots"] if s["slot"] == slot)
    return dict(slot=slot, current=cur, options=sw["options"][:2], left=current["targets"] and {
        k: round(max(0.0, (current["targets"] or {}).get(k, 0) - sum(((s.get("nutrients") or {}).get(k, 0) or 0)
                                                             for s in current["slots"] if s.get("status") == "eaten")), 1)
        for k in ("kcal", "protein")}, hide_calories=current["hide_calories"])
