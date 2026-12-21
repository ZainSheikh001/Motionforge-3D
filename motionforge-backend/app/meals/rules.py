"""Which templates a user may be offered (Checkpoint 6c) — pure. Only the user's own choices from Set up nutrition;
nothing is guessed from country or language. "If unsure, exclude":
  cuisine    the user's chosen cuisines that have a pack, plus Global basics (always). If none of the chosen
             cuisines has a pack yet → Global basics + the message "Showing global basics until your cuisine is added."
  diet       halal / vegetarian / no beef / no pork via FOOD_ATTR (unknown or unspecified meat counts as excluded)
  allergies  a set-up chip → its allergen tag; free text (e.g. "Mango") → excluded when it matches a food's id, name,
             aliases or ingredient words (whole words, singular / plural). A free-text allergy that matches nothing in
             the food table can't be checked → every mixed dish (more than plain fruit / egg / milk / bread / rice)
             is excluded too, and the user is told.
"""
from __future__ import annotations

import re

from app.meals.catalog import COMMON_ALLERGENS, FOOD_ATTR, PACKS

FALLBACK_MESSAGE = "Showing global basics until your cuisine is added."
SIMPLE_FOODS = {"apple", "banana", "orange", "mango", "guava", "dates", "boiled_egg", "fried_egg", "milk", "white_bread",
                "plain_rice", "salad", "green_peas"}


def cuisines_for(chosen: list[str]) -> tuple[set[str], str | None]:
    chosen = set(chosen or [])
    packs = {c for c in chosen if c in PACKS} | {"global_basics"}
    unsupported = chosen - set(PACKS)
    message = FALLBACK_MESSAGE if unsupported and not (chosen & {"south_asian"}) else None
    return packs, message


def _norm(s: str) -> str:
    return re.sub(r"[^a-z ]+", " ", s.lower()).strip()


def _forms(term: str) -> set[str]:
    t = _norm(term)
    out = {t}
    if t.endswith("es"):
        out.add(t[:-2])
    if t.endswith("s"):
        out.add(t[:-1])
    out.add(t + "s")
    return {x for x in out if x}


def food_words(food_id: str, food: dict | None) -> set[str]:
    words = {_norm(food_id.replace("_", " "))}
    if food:
        words.add(_norm(food.get("name") or ""))
        words |= {_norm(a) for a in (food.get("aliases") or [])}
    words |= {_norm(w) for w in FOOD_ATTR.get(food_id, {}).get("words", ())}
    return {w for w in words if w}


def term_matches(term: str, words: set[str]) -> bool:
    forms = _forms(term)
    for w in words:
        padded = f" {w} "
        if any(f" {f} " in padded for f in forms):
            return True
    return False


def allergy_tags(allergies: list[str]) -> tuple[set[str], list[str]]:
    """(allergen tags from the chips, free-text terms)."""
    tags, free = set(), []
    for a in allergies or []:
        key = a.strip().lower()
        if key in COMMON_ALLERGENS:
            tags.add(COMMON_ALLERGENS[key])
        elif key:
            free.append(a.strip())
    return tags, free


def diet_ok(food_id: str, rules: set[str]) -> bool:
    a = FOOD_ATTR.get(food_id)
    if a is None:
        return False                                         # not described → unsure → exclude
    if ("halal" in rules or "no_pork" in rules) and a["pork"]:
        return False
    if "vegetarian" in rules and (a["meat"] != "none" or a["egg"]):
        return False
    if "no_beef" in rules and a["meat"] in ("beef", "red", "unknown"):
        return False
    return True


def template_allowed(tpl: dict, *, cuisines: set[str], diet: set[str], allergen_tags: set[str], free_terms: list[str],
                     unmatched_terms: list[str], foods: dict, hidden: set[str]) -> bool:
    if tpl["id"] in hidden or tpl["cuisine"] not in cuisines:
        return False
    for it in tpl["items"]:
        fid = it["food_id"]
        if not diet_ok(fid, diet):
            return False
        a = FOOD_ATTR[fid]
        if allergen_tags & set(a["allergens"]):
            return False
        words = food_words(fid, foods.get(fid))
        if any(term_matches(t, words) for t in free_terms):
            return False
        if unmatched_terms and fid not in SIMPLE_FOODS:
            return False                                      # can't check this dish for that allergy → exclude
    return True


def unmatched(free_terms: list[str], foods: dict) -> list[str]:
    """Free-text allergies that match no food at all (we can't check dishes for them)."""
    every = set()
    for fid in FOOD_ATTR:
        every |= food_words(fid, foods.get(fid))
    return [t for t in free_terms if not term_matches(t, every)]
