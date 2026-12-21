/** "Set up nutrition" (Checkpoint 6a): labels and small pure helpers. Diet rules and cuisines are only ever what
 *  the user ticks — nothing is preselected or inferred from country or language. */
export const SETUP_STEPS = [
  { key: 'goal', label: 'Goal' },
  { key: 'food', label: 'Food' },
  { key: 'routine', label: 'Routine' },
  { key: 'window', label: 'Workout time' },
]
export const CUISINES = [['south_asian', 'South Asian'], ['global_basics', 'Global basics'], ['middle_eastern', 'Middle Eastern'],
  ['east_asian', 'East Asian'], ['mediterranean', 'Mediterranean'], ['west_african', 'West African'], ['latin_american', 'Latin American']]
export const CUISINE_PACKS = ['south_asian', 'global_basics']   // meal packs today; others show Global basics for now
export const DIET_RULES = [['halal', 'Halal'], ['vegetarian', 'Vegetarian'], ['no_beef', 'No beef'], ['no_pork', 'No pork']]
export const COMMON_ALLERGENS = ['Peanuts', 'Tree nuts', 'Milk', 'Eggs', 'Wheat / gluten', 'Soy', 'Fish', 'Shellfish', 'Sesame']
export const WINDOW_REASON = {
  preferred: 'Your preferred time fits your day.',
  after_work: 'Your preferred time clashes with work or a meal, so this is the first free slot after work.',
  first_free: 'Your preferred time clashes with work or a meal, so this is the first free slot after you wake up.',
  no_free_slot: 'There is no free slot of this length in your day, so this is your preferred time anyway: you decide.',
}
export const WINDOW_RULE_NOTE = 'How we pick it (the app\'s own rules, not from a published source): not before you wake up, not during work, not in the hour after a meal, finished by 22:30.'

/** "25 min" (plan volume) → 25; fallback 30. */
export function sessionMinutes(durationLabel) {
  const n = parseInt(String(durationLabel ?? '').match(/\d+/)?.[0] ?? '', 10)
  return Number.isFinite(n) && n >= 10 && n <= 120 ? n : 30
}

/** "18:00" + 30 → "18:30" */
export function addMinutes(hhmm, min) {
  const [h, m] = hhmm.split(':').map(Number)
  const t = (h * 60 + m + min) % (24 * 60)
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

export const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
