// The food catalogue (foodCatalog.json, built from ml-pipeline/food/nutrition/food_items.csv by
// ml-pipeline/food/scripts/phase4/build_app_catalog.py — the same data as the food_items table).
// Bundled with the app, so text logging and maths work offline.
import catalog from './foodCatalog.json' with { type: 'json' }

export const CATALOG = catalog
const byId = new Map(catalog.foods.map((f) => [f.id, f]))

export const foodById = (id) => byId.get(id) || null
export const allFoods = () => catalog.foods

/** Classifier class → its main food (the first food of the class, e.g. chana_chaat → chana_chaat). */
export function foodForClass(cls) {
  const c = catalog.classes[cls]
  return c && c.foods.length ? byId.get(c.foods[0]) : null
}

/** All foods a class can stand for (e.g. halwa_puri → halwa_suji, puri), for the edit list. */
export const foodsForClass = (cls) => (catalog.classes[cls]?.foods || []).map((id) => byId.get(id)).filter(Boolean)

/** { group, category } of a classifier class — what regionMerge needs. */
export const classInfo = (cls) => catalog.classes[cls] || null

export function defaultServing(food) {
  return food.servings.find((s) => s.default) || food.servings[0] || null
}

export const isCountable = (food) => food.category === 'countable'

/** "less / more oil" factors on fat for the food's group, or null (no recipe data for the group). */
export const oilFactors = (food) => catalog.oil.factors[food.group] || null

export const gramsPerCm2 = (food) => catalog.portion.grams_per_cm2[food.group] ?? catalog.portion.grams_per_cm2.other
export const COINS = catalog.portion.coins
export const coinById = (id) => COINS.find((c) => c.id === id) || null
