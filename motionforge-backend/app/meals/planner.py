"""Daily meal plan, Swap, "What should I eat?" (Checkpoint 6c) — pure. DESIGN CHOICES, each one unit-tested:

  split        breakfast 25 % · lunch 35 % · snack 10 % · dinner 30 % of the day's targets (the user can change it)
  portions     scale 0.75–1.5 × the template; countable foods (roti, naan, eggs, kababs, fruit…) in whole pieces;
               drinks (chai, milk, lassi) keep their cup
  score        closeness in kcal and protein (weight 3 each), carbs and fat (1 each), relative to the slot's target;
               +0.6 if eaten in the last 2 days; −0.15 per past pick (max 3); a meal is never planned twice a day
  rebalance    planned slots share what is left of the day (targets − meals logged − slots already fixed),
               in proportion to their split; never below 0
  oversize     a meal whose smallest portion (0.75×, whole pieces) is > 115 % of the slot's target is not offered
               (e.g. karahi + naan, 926 kcal at 0.75×, never goes into a 600 kcal lunch)
  no targets   (pregnancy, missing profile): meal ideas at the template's own portions, scored on variety only
  no meal of a slot's type allowed by the user's rules → their allowed lighter options (snacks, then breakfasts),
               labelled "lighter option" — never an empty slot (only if nothing at all is allowed)
  E2E 2026-12-06 — few meals fit (e.g. Halal + Global basics + a milk allergy: 5 meals, a banana for dinner, 63 % of
  the target):
  fill scale   when the best 0.75–1.5× portion is under FILL_BELOW of the slot's kcal target, up to FILL_SCALE × is tried
  main repeat  lunch / dinner with no OTHER main allowed repeat today's main ("repeated_today") before falling back to a
               lighter option — never a fruit alone as a main meal while a main is allowed
  add-on       a slot still under FILL_BELOW gets one allowed lighter item added (snack / breakfast) toward its target:
               "Fried fish, rice and salad + Two boiled eggs"
  shortfall    plan_day's caller reports it (service.shortfall_message)
"""
from __future__ import annotations

import hashlib

SPLIT = {"breakfast": 0.25, "lunch": 0.35, "snack": 0.10, "dinner": 0.30}
SLOTS = ("breakfast", "lunch", "snack", "dinner")
SLOT_TYPE = {"breakfast": "breakfast", "lunch": "main", "snack": "snack", "dinner": "main"}
SCALE = (0.75, 1.5)
W = {"kcal": 3.0, "protein": 3.0, "carbs": 1.0, "fat": 1.0}
RECENT_PENALTY = 0.6
OVERSIZE = 1.15          # DESIGN CHOICE: a meal is offered only if its smallest portion is ≤ 115 % of the slot's target
PICK_BONUS = 0.15
FILL_BELOW = 0.85        # DESIGN CHOICE (E2E 2026-12-06): a slot under 85 % of its kcal target is filled further
FILL_SCALE = 2.0         # DESIGN CHOICE: the largest portion when filling
NUTRIENTS = ("kcal", "protein", "carbs", "fat", "fiber")


def portion(tpl: dict, foods: dict, scale: float) -> list[dict]:
    """Items at a scale: grams rounded to 5 g; whole pieces for countable foods; drinks unchanged."""
    out = []
    for it in tpl["items"]:
        f = foods[it["food_id"]]
        if it["unit"] == "pc":
            pieces = max(1, round(it["amount"] * scale))
            grams = pieces * f["piece_g"]
            out.append(dict(food_id=it["food_id"], pieces=pieces, grams=round(grams, 1)))
        elif f["category"] == "drink":
            out.append(dict(food_id=it["food_id"], pieces=None, grams=float(it["amount"])))
        else:
            out.append(dict(food_id=it["food_id"], pieces=None, grams=float(max(5, round(it["amount"] * scale / 5) * 5))))
    return out


def nutrients(items: list[dict], foods: dict) -> dict:
    tot = dict.fromkeys(NUTRIENTS, 0.0)
    for it in items:
        per = foods[it["food_id"]]["per100"]
        for n in NUTRIENTS:
            tot[n] += (per.get(n) or 0) * it["grams"] / 100
    return {n: round(v, 1) for n, v in tot.items()}


NUMBER_WORDS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4}


def named(tpl: dict, items: list[dict]) -> str:
    """A one-food countable meal says how many it serves: "Two boiled eggs" at 1.5× → "3 boiled eggs" (E2E 2026-12-06)."""
    words = tpl["name"].split(" ", 1)
    if len(items) != 1 or not items[0].get("pieces") or len(words) < 2 or words[0].lower() not in NUMBER_WORDS:
        return tpl["name"]
    n = items[0]["pieces"]
    if n == NUMBER_WORDS[words[0].lower()] or n < 2:
        return tpl["name"]
    rest = words[1] if words[1].endswith("s") or NUMBER_WORDS[words[0].lower()] > 1 else words[1] + "s"   # "An apple" → "2 apples"
    return f"{n} {rest}"


def _tiebreak(seed: str, tid: str) -> float:
    return int(hashlib.sha1(f"{seed}|{tid}".encode()).hexdigest()[:6], 16) / 0xFFFFFF * 1e-3


def fit(tpl: dict, foods: dict, target: dict | None) -> tuple[list[dict], dict, float, float]:
    """Best portion of a template for a slot target → (items, nutrients, scale, closeness cost)."""
    base = nutrients(portion(tpl, foods, 1.0), foods)
    if not target or not target.get("kcal") or base["kcal"] <= 0:
        return portion(tpl, foods, 1.0), base, 1.0, 0.0
    best = None
    for s in sorted({min(max(target["kcal"] / base["kcal"], SCALE[0]), SCALE[1]), SCALE[0], 1.0, SCALE[1]}):
        items = portion(tpl, foods, s)
        nut = nutrients(items, foods)
        cost = sum(W[k] * abs(nut[k] - target[k]) / max(target[k], 1) for k in W if target.get(k))
        if best is None or cost < best[3]:
            best = (items, nut, s, cost)
    # fill scale: the usual range can't reach the slot → larger portions, up to FILL_SCALE ×
    if best[1]["kcal"] < FILL_BELOW * target["kcal"]:
        s = min(FILL_SCALE, target["kcal"] / base["kcal"])
        if s > SCALE[1]:
            items = portion(tpl, foods, s)
            nut = nutrients(items, foods)
            best = (items, nut, s, sum(W[k] * abs(nut[k] - target[k]) / max(target[k], 1) for k in W if target.get(k)))
    return best


def slot_targets(day: dict | None, split: dict, open_slots: list[str], used: dict) -> dict:
    """What is left of the day, shared by the open slots in proportion to their split."""
    if not day:
        return {s: None for s in open_slots}
    left = {k: max(0.0, (day.get(k) or 0) - used.get(k, 0.0)) for k in ("kcal", "protein", "carbs", "fat")}
    share = sum(split[s] for s in open_slots) or 1
    return {s: {k: left[k] * split[s] / share for k in left} for s in open_slots}


def rank(templates: list[dict], foods: dict, slot: str, target: dict | None, *, recent: set[str], picks: dict,
         exclude: set[str], seed: str) -> list[dict]:
    def build(cands, lighter):
        out = []
        for t in cands:
            items, nut, scale, cost = fit(t, foods, target)
            score = cost + (RECENT_PENALTY if t["id"] in recent else 0) - PICK_BONUS * min(picks.get(t["id"], 0), 3) + _tiebreak(seed, t["id"])
            out.append(dict(template_id=t["id"], name=named(t, items), cuisine=t["cuisine"], items=items, nutrients=nut,
                            scale=round(scale, 2), score=round(score, 4), lighter_option=lighter))
        return sorted(out, key=lambda x: x["score"])

    def fits(t):
        """A meal whose SMALLEST portion (0.75×, whole pieces) is still well over the slot's target is never offered:
        it would be forced into a smaller target. No target (meal ideas) → every meal fits."""
        if not target or not target.get("kcal"):
            return True
        smallest = nutrients(portion(t, foods, SCALE[0]), foods)["kcal"]
        return smallest <= target["kcal"] * OVERSIZE

    own = [t for t in templates if t["meal_type"] == SLOT_TYPE[slot] and t["id"] not in exclude and fits(t)]
    if own:
        return build(own, False)
    # main repeat: a main meal slot repeats today's main before it falls back to fruit / a snack
    if SLOT_TYPE[slot] == "main":
        again = [t for t in templates if t["meal_type"] == "main" and t["id"] in exclude and fits(t)]
        if again:
            return [{**e, "repeated_today": True} for e in build(again, False)]
    # never an empty slot: when the user's rules leave no meal of this type, offer their allowed lighter options
    # (snacks, then breakfasts), labelled as such
    for other in ("snack", "breakfast", "main"):
        alt = [t for t in templates if t["meal_type"] == other and t["id"] not in exclude and fits(t)]
        if alt:
            return build(alt, True)
    return []


def plan_day(templates: list[dict], foods: dict, day: dict | None, *, split: dict = SPLIT, eaten: dict | None = None,
             fixed: dict | None = None, recent: set[str] = frozenset(), picks: dict | None = None, seed: str = "") -> dict:
    """eaten = {slot: nutrients of meals logged for it}; fixed = {slot: a chosen plan entry}. Returns {slot: entry}."""
    eaten, fixed, picks = eaten or {}, fixed or {}, picks or {}
    used = dict.fromkeys(("kcal", "protein", "carbs", "fat"), 0.0)
    for nut in list(eaten.values()) + [f["nutrients"] for s, f in fixed.items() if s not in eaten]:
        for k in used:
            used[k] += nut.get(k, 0) or 0
    open_slots = [s for s in SLOTS if s not in eaten and s not in fixed]
    targets = slot_targets(day, split, open_slots, used)
    chosen = {f["template_id"] for f in fixed.values()}
    out = {}
    for s in SLOTS:
        if s in eaten:
            out[s] = dict(status="eaten", nutrients=eaten[s])
        elif s in fixed:
            out[s] = {**fixed[s], "status": "chosen"}
        else:
            ranked = rank(templates, foods, s, targets[s], recent=recent, picks=picks, exclude=chosen, seed=f"{seed}|{s}")
            if ranked:
                out[s] = add_on({**ranked[0], "status": "planned", "target": targets[s]}, templates, foods, chosen)
                chosen.add(ranked[0]["template_id"])
                if out[s].get("add_on"):
                    chosen.add(out[s]["add_on"])                  # an add-on isn't planned again the same day
            else:
                out[s] = dict(status="none")
    return out


def add_on(entry: dict, templates: list[dict], foods: dict, chosen: set[str]) -> dict:
    """A planned slot still under FILL_BELOW of its kcal target gets ONE allowed lighter item (snack, else breakfast; not
    a meal already planned today) sized to the gap: name "A + B", items and nutrients added up (E2E 2026-12-06)."""
    target = entry.get("target")
    if not target or not target.get("kcal") or entry["nutrients"]["kcal"] >= FILL_BELOW * target["kcal"]:
        return entry
    gap = {k: max(0.0, (target.get(k) or 0) - (entry["nutrients"].get(k) or 0)) for k in ("kcal", "protein", "carbs", "fat")}
    best = None
    for kind in ("snack", "breakfast"):
        for t in templates:
            if t["meal_type"] != kind or t["id"] in chosen or t["id"] == entry["template_id"]:
                continue
            items, nut, scale, cost = fit(t, foods, gap)
            if nut["kcal"] > gap["kcal"] * 1.15:
                continue
            if best is None or cost < best[3]:
                best = (t, items, nut, cost)
        if best:
            break
    if not best:
        return entry
    t, items, nut, _ = best
    t = {**t, "name": named(t, items)}
    total = {k: round((entry["nutrients"].get(k) or 0) + (nut.get(k) or 0), 1) for k in NUTRIENTS}
    return {**entry, "name": f"{entry['name']} + {t['name']}", "items": entry["items"] + items, "nutrients": total,
            "add_on": t["id"]}


def diff_labels(new: dict, cur: dict, hide_kcal: bool = False) -> list[str]:
    """'≈ same' | 'more protein' / '−10 g protein' | '+120 kcal' (kcal only when calories are shown)."""
    dp = round(new["protein"] - cur["protein"])
    dk = round(new["kcal"] - cur["kcal"])
    same_k = abs(dk) <= max(40, 0.1 * max(cur["kcal"], 1))
    if abs(dp) < 5 and same_k:
        return ["≈ same"]
    labels = []
    if dp >= 5:
        labels.append("more protein")
    elif dp <= -5:
        labels.append(f"−{abs(dp)} g protein")
    if not same_k and not hide_kcal:
        labels.append(f"{'+' if dk > 0 else '−'}{abs(dk)} kcal")
    return labels or ["≈ same"]


def day_total(plan: dict) -> dict:
    tot = dict.fromkeys(("kcal", "protein", "carbs", "fat"), 0.0)
    for e in plan.values():
        for k in tot:
            tot[k] += (e.get("nutrients") or {}).get(k, 0) or 0
    return tot
