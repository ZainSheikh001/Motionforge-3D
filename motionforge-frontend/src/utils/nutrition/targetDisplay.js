/**
 * How targets are shown (pure). Neutral wording and colours: being over a target is information, not an
 * alarm — no red, no scores. Calories can be hidden (Settings → Nutrition & health): protein and meals stay.
 */
export const NOTE_TEXT = {
  floor_bmr: (t) => `Your target is held at your resting needs (${t.bmr} kcal), so the deficit is ${t.deficit} kcal, not 500.`,
  under_18_maintain: () => 'Under 18: targets are set to maintain your weight (no deficit or surplus). Growing bodies need enough energy; talk to a doctor before dieting.',
  underweight_no_lose: () => 'Your BMI is under 18.5 (WHO: underweight), so a weight-loss target is not offered.',
  protein_capped_bmi30: (t) => `Protein is calculated on ${t.protein_weight_kg} kg (the weight at BMI 30 for your height), not your full weight. This is the app's own choice, not from a published source.`,
  protein_floor_65: () => 'Protein is at least 1.2 g per kg from age 65 (PROT-AGE 2013).',
  age_65_plus: () => 'From 65: the goal stays "maintain" unless you choose another, protein is at least 1.2 g per kg (PROT-AGE 2013), and the Coach adds at most 2 reps every 2 weeks (never a set).',
}
export const WARNING_TEXT = {
  below_bmr: (t) => `Your calorie target is below your resting needs (${t.bmr} kcal). Saved as you asked; the app never goes this low by itself.`,
  protein_raised_65: (t) => `Protein raised to ${t.protein_floor} g: at least 1.2 g per kg from age 65 (PROT-AGE 2013).`,
}

/** Eaten vs target for a bar: never red, never "failed". */
export function targetProgress(eaten, target) {
  if (eaten == null || !target) return { pct: 0, over: false, label: null }
  const over = eaten > target
  const diff = Math.round(Math.abs(eaten - target))
  return {
    pct: Math.min(100, (eaten / target) * 100),
    over,
    label: over ? `${diff} above target` : diff === 0 ? 'on target' : `${diff} to go`,
  }
}

/** Nutrient rows to show: calories left out when hidden. */
export const visibleNutrients = (rows, hideCalories) => (hideCalories ? rows.filter(([k]) => k !== 'kcal') : rows)

/** Goals the safety rules allow, with labels (under 18: maintain only; BMI < 18.5: no "lose"). */
export const GOAL_LABEL = { lose: 'Lose weight', maintain: 'Maintain', gain: 'Gain muscle' }
export const goalOptions = (allowed) => (allowed?.length ? allowed : Object.keys(GOAL_LABEL)).map((g) => [g, GOAL_LABEL[g]])

const sign = (x, unit = '') => (x > 0 ? `+${x}${unit}` : x < 0 ? `−${Math.abs(x)}${unit}` : `0${unit}`)

/** One week in plain words, only from real data (no calorie % when calories are hidden). */
export function weekSentence(w, hideCalories = false) {
  const parts = []
  if (w.weight_change_kg != null) parts.push(`${sign(w.weight_change_kg, ' kg')} this week`)
  if (!w.days_logged) parts.push('no meals logged')
  else if (hideCalories || w.intake_pct == null) parts.push(`meals logged on ${w.days_logged} ${w.days_logged === 1 ? 'day' : 'days'}`)
  else parts.push(`intake ${w.intake_pct} % of target (${w.days_logged} ${w.days_logged === 1 ? 'day' : 'days'} logged)`)
  if (w.avg_protein != null) parts.push(`protein ${w.avg_protein} g a day`)
  parts.push(`${w.workouts} workout ${w.workouts === 1 ? 'session' : 'sessions'}`)
  return parts.join(', ')
}

