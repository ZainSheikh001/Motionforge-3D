/**
 * Fuel check before a workout (Checkpoint 6a) — pure. It NEVER blocks: every state has a way to start at once.
 *
 * Background, qualitative only: the ISSN nutrient-timing position stand (Kerksick et al. 2017) notes that "it is
 * commonly recommended to consume snacks or meals high in carbohydrate (1–4 g/kg/day) for several hours before
 * higher-intensity" exercise. It gives no hour gap for ordinary training, so the thresholds below are DESIGN
 * CHOICES, and the app never tells anyone how much to eat before training.
 *
 *   fuelState({ meals: [{ eaten_at, totals: { kcal } }], now }) → { state, lastMealAt, minutesSince }
 *     no_meal   nothing logged today
 *     long_gap  the last meal was LONG_GAP_MIN or more ago            → "Anything since 2 pm?" + a snack idea
 *     just_ate  a meal of BIG_MEAL_KCAL or more in the last JUST_ATE_MIN → "you could start a bit later"
 *     normal    otherwise                                               → no sheet, just a quiet note
 */
export const FUEL = {
  LONG_GAP_MIN: 240,      // DESIGN CHOICE: 4 h
  JUST_ATE_MIN: 60,       // DESIGN CHOICE: 1 h (also the workout window's meal block)
  BIG_MEAL_KCAL: 500,     // DESIGN CHOICE
}

const sameLocalDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

export function fuelState({ meals = [], now = new Date() } = {}) {
  const t = now.getTime()
  const today = meals
    .map((m) => ({ at: new Date(m.eaten_at), kcal: m.totals?.kcal ?? 0 }))
    .filter((m) => !Number.isNaN(m.at.getTime()) && m.at.getTime() <= t && sameLocalDay(m.at, now))
    .sort((a, b) => a.at - b.at)
  if (!today.length) return { state: 'no_meal', lastMealAt: null, minutesSince: null }
  const last = today[today.length - 1]
  const minutesSince = Math.round((t - last.at.getTime()) / 60000)
  const bigRecent = today.some((m) => (t - m.at.getTime()) / 60000 < FUEL.JUST_ATE_MIN && m.kcal >= FUEL.BIG_MEAL_KCAL)
  if (bigRecent) return { state: 'just_ate', lastMealAt: last.at, minutesSince }
  if (minutesSince >= FUEL.LONG_GAP_MIN) return { state: 'long_gap', lastMealAt: last.at, minutesSince }
  return { state: 'normal', lastMealAt: last.at, minutesSince }
}

const clock = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
export const ago = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`)

/** Words for each state (no calorie numbers, so they also suit the hide-calories setting). */
export function fuelText(f) {
  switch (f.state) {
    case 'no_meal': return { title: 'Had anything today?', text: 'No meals logged yet today. Add one if you ate, or skip and start.', sheet: true }
    case 'long_gap': return { title: `Anything since ${clock(f.lastMealAt)}?`, text: `Your last logged meal was ${ago(f.minutesSince)} ago. A small snack before training can help, e.g. a banana or yoghurt.`, sheet: true }
    case 'just_ate': return { title: "You've just eaten", text: `A bigger meal ${ago(f.minutesSince)} ago: you could start a bit later. Or start now, it's up to you.`, sheet: true }
    default: return { title: 'Fuel check', text: f.lastMealAt ? `Last meal ${ago(f.minutesSince)} ago.` : '', sheet: false }
  }
}
