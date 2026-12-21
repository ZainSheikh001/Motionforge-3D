"""Meal logging: idempotent saves, edits, deletes, daily totals, feedback, settings.

The app computes each item's nutrients from the same food table (bundled foodCatalog.json, built from
food_items.csv like the 017 seed). The server re-checks every item against food_items: the food must
exist, and the energy density must be physically possible and close to the table's value (oil level
and rounding allowed) — a bad or tampered record is refused (422), never silently stored.
"""
from collections import defaultdict
from datetime import date

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.nutrition.models import FoodItem, MealItem, MealLog, NutritionFeedback, NutritionSettings
from app.nutrition.schemas import FeedbackIn, MealIn, MealItemIn, MealUpdateIn, SettingsIn
from app.timeutil import iso, utcnow
from app.users.models import User

NUTRIENTS = ("kcal", "protein", "carbs", "fat", "fiber")
# energy density of an item vs the food table: the "more oil" factor raises fat by ≤ 1.37x (vegetable
# curries, the largest), so kcal can rise by ≤ ~1.5x; "less oil" lowers it. Wider than that = refused.
DENSITY_RANGE = (0.5, 1.6)
KCAL_PER_G_MAX = 9.1          # pure fat is 9 kcal / g; nothing edible is denser


def check_items(db: Session, items: list[MealItemIn]) -> None:
    ids = {i.food_id for i in items if i.food_id}
    foods = {f.id: f for f in db.execute(select(FoodItem).where(FoodItem.id.in_(ids))).scalars()} if ids else {}
    for n, it in enumerate(items):
        if it.food_id is None and not (it.custom_name or "").strip():
            raise HTTPException(status_code=422, detail=f"items[{n}]: a food_id or a custom_name is needed")
        f = foods.get(it.food_id) if it.food_id else None
        if it.food_id and f is None:
            raise HTTPException(status_code=422, detail=f"items[{n}]: unknown food_id {it.food_id!r}")
        if it.kcal > KCAL_PER_G_MAX * it.grams:
            raise HTTPException(status_code=422, detail=f"items[{n}]: {it.kcal} kcal is impossible for {it.grams} g")
        if it.protein + it.carbs + it.fat > it.grams * 1.02:
            raise HTTPException(status_code=422, detail=f"items[{n}]: macros exceed the weight")
        # the food-table density check applies to the table's own maths; Claude's estimates (portion_source "ai") and
        # custom foods are checked only for being physically possible (the two checks above)
        if f is None or it.portion_source == "ai":
            continue
        expected = float(f.kcal_100g) * it.grams / 100
        if expected >= 5:
            ratio = it.kcal / expected
            if not (DENSITY_RANGE[0] <= ratio <= DENSITY_RANGE[1]):
                raise HTTPException(status_code=422, detail=(
                    f"items[{n}]: {it.kcal:.0f} kcal for {it.grams:.0f} g of {f.id} is {ratio:.2f}x the food table "
                    f"({expected:.0f} kcal); allowed {DENSITY_RANGE[0]}-{DENSITY_RANGE[1]}x"))


def _items(meal: MealLog, user: User, items: list[MealItemIn]) -> list[MealItem]:
    return [MealItem(meal_id=meal.id, user_id=user.id, position=k, **it.model_dump()) for k, it in enumerate(items)]


def _by_client_id(db: Session, user: User, client_id) -> MealLog | None:
    m = db.execute(select(MealLog).where(MealLog.client_meal_id == client_id)
                   .options(selectinload(MealLog.items))).scalar_one_or_none()
    if m is not None and m.user_id != user.id:
        raise HTTPException(status_code=409, detail="client_meal_id already used")
    return m


def owned(db: Session, user: User, meal_id) -> MealLog:
    m = db.execute(select(MealLog).where(MealLog.id == meal_id, MealLog.user_id == user.id)
                   .options(selectinload(MealLog.items))).scalar_one_or_none()
    if m is None:
        raise HTTPException(status_code=404, detail="Meal not found")
    return m


def save_meal(db: Session, user: User, rec: MealIn) -> tuple[MealLog, bool]:
    """Create a meal + items in one transaction. Idempotent on client_meal_id: a repeat (an outbox
    retry) returns (existing, False) and changes nothing."""
    existing = _by_client_id(db, user, rec.client_meal_id)
    if existing is not None:
        return existing, False
    check_items(db, rec.items)
    m = MealLog(user_id=user.id, **rec.model_dump(exclude={"items"}))
    db.add(m)
    try:
        db.flush()
        db.add_all(_items(m, user, rec.items))
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _by_client_id(db, user, rec.client_meal_id)   # a concurrent retry won the race
        if existing is None:
            raise
        return existing, False
    return owned(db, user, m.id), True


def update_meal(db: Session, user: User, meal_id, data: MealUpdateIn) -> MealLog:
    m = owned(db, user, meal_id)
    check_items(db, data.items)
    if data.meal_type is not None:
        m.meal_type = data.meal_type
    if data.note is not None:
        m.note = data.note
    db.execute(delete(MealItem).where(MealItem.meal_id == m.id))
    db.add_all(_items(m, user, data.items))
    m.updated_at = utcnow()
    db.commit()
    db.expire_all()
    return owned(db, user, m.id)


def delete_meal(db: Session, user: User, meal_id) -> None:
    m = owned(db, user, meal_id)
    db.delete(m)
    db.commit()


def totals(items) -> dict:
    t = {k: 0.0 for k in NUTRIENTS}
    for it in items:
        for k in NUTRIENTS:
            v = getattr(it, k) if not isinstance(it, dict) else it.get(k)
            t[k] += float(v or 0)
    return {k: round(v, 1) for k, v in t.items()}


def meal_out(m: MealLog) -> dict:
    return dict(
        id=str(m.id), client_meal_id=str(m.client_meal_id), eaten_at=iso(m.eaten_at), timezone=m.timezone,
        local_date=m.local_date.isoformat(), meal_type=m.meal_type, mode=m.mode, note=m.note,
        items=[dict(food_id=i.food_id, custom_name=i.custom_name, grams=float(i.grams), kcal=float(i.kcal), protein=float(i.protein),
                    carbs=float(i.carbs), fat=float(i.fat), fiber=None if i.fiber is None else float(i.fiber),
                    pieces=None if i.pieces is None else float(i.pieces), size_factor=float(i.size_factor),
                    oil_level=i.oil_level, name_source=i.name_source, portion_source=i.portion_source,
                    confidence=None if i.confidence is None else float(i.confidence)) for i in m.items],
        totals=totals(m.items), created_at=iso(m.created_at), updated_at=iso(m.updated_at))


def list_meals(db: Session, user: User, date_from: date | None, date_to: date | None, limit: int, offset: int) -> dict:
    q = select(MealLog).where(MealLog.user_id == user.id)
    if date_from:
        q = q.where(MealLog.local_date >= date_from)
    if date_to:
        q = q.where(MealLog.local_date <= date_to)
    rows = db.execute(q.order_by(MealLog.local_date.desc(), MealLog.eaten_at.desc()).limit(limit).offset(offset)
                      .options(selectinload(MealLog.items))).scalars().all()
    return dict(meals=[meal_out(m) for m in rows], limit=limit, offset=offset)


def daily(db: Session, user: User, day: date) -> dict:
    """One local day: totals over every meal saved for that date (the meal's own local calendar)."""
    rows = db.execute(select(MealLog).where(MealLog.user_id == user.id, MealLog.local_date == day)
                      .order_by(MealLog.eaten_at).options(selectinload(MealLog.items))).scalars().all()
    return dict(date=day.isoformat(), meals=[meal_out(m) for m in rows],
                totals=totals([i for m in rows for i in m.items]), meal_count=len(rows))


def days(db: Session, user: User, date_from: date, date_to: date) -> dict:
    """Per-day totals for a range (history): only days with at least one meal."""
    rows = db.execute(select(MealLog).where(MealLog.user_id == user.id, MealLog.local_date >= date_from,
                                            MealLog.local_date <= date_to).options(selectinload(MealLog.items))).scalars().all()
    by = defaultdict(list)
    count = defaultdict(int)
    for m in rows:
        by[m.local_date].extend(m.items)
        count[m.local_date] += 1
    return dict(days=[dict(date=d.isoformat(), totals=totals(by[d]), meal_count=count[d]) for d in sorted(by, reverse=True)])


def save_feedback(db: Session, user: User, events: list[FeedbackIn]) -> dict:
    """Idempotent on client_event_id: repeats are skipped. Nothing but the prediction and the choice."""
    saved = skipped = 0
    for e in events:
        got = db.execute(select(NutritionFeedback).where(NutritionFeedback.client_event_id == e.client_event_id)).scalar_one_or_none()
        if got is not None:
            if got.user_id != user.id:
                raise HTTPException(status_code=409, detail="client_event_id already used")
            skipped += 1
            continue
        db.add(NutritionFeedback(user_id=user.id, **e.model_dump()))
        saved += 1
    db.commit()
    return dict(saved=saved, skipped=skipped)


def get_settings(db: Session, user: User) -> dict:
    s = db.get(NutritionSettings, user.id)
    return dict(plate_diameter_cm=float(s.plate_diameter_cm) if s else 26.0, coin_id=s.coin_id if s else None)


def put_settings(db: Session, user: User, data: SettingsIn) -> dict:
    s = db.get(NutritionSettings, user.id)
    if s is None:
        s = NutritionSettings(user_id=user.id)
        db.add(s)
    s.plate_diameter_cm = data.plate_diameter_cm
    s.coin_id = data.coin_id
    s.updated_at = utcnow()
    db.commit()
    return get_settings(db, user)


def foods(db: Session) -> list[dict]:
    return [dict(id=f.id, name=f.name, name_urdu=f.name_urdu, group=f.food_group, category=f.category,
                 kcal_100g=float(f.kcal_100g), protein_100g=float(f.protein_100g), carbs_100g=float(f.carbs_100g),
                 fat_100g=float(f.fat_100g), fiber_100g=None if f.fiber_100g is None else float(f.fiber_100g),
                 servings=f.servings, quality=f.quality, is_proxy=f.is_proxy)
            for f in db.execute(select(FoodItem).order_by(FoodItem.id)).scalars()]
