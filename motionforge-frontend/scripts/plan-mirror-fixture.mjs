// Prints the JS planner's plan for every mode / goal / level / week / training-day choice (JSON), so the backend's
// mirror (motionforge-backend/app/coach/plan_mirror.py) can be checked against it: tests/test_plan_mirror.py.
//   node --import ./scripts/esm-loader.mjs scripts/plan-mirror-fixture.mjs
import { planDays, planVolume, planRepsBand, trainingDaysOf, rotationIndex } from '../src/utils/workoutPlanGenerator.js'

const out = { days: {}, volume: {}, band: {}, training: {}, rotation: {} }
for (const mode of ['gym', 'athlete']) {
  for (const goal of ['strength', 'muscle', 'weight', 'active', 'stamina', 'calories', 'agility', 'nope']) {
    out.days[`${mode}|${goal}`] = planDays(mode, goal).map((d) => [d.name, d.exercises])
  }
  for (const level of ['beginner', 'intermediate', 'advanced', 'nope']) {
    out.band[`${mode}|${level}`] = planRepsBand(mode, level)
    for (const week of [1, 2, 3, 4, 5]) {
      const v = planVolume(mode, level, week)
      out.volume[`${mode}|${level}|${week}`] = [v.sets, v.reps, v.rest_s]
    }
  }
}
for (let n = 0; n <= 7; n++) out.training[`count|${n}`] = trainingDaysOf({ days_per_week: n })
const picks = [[0], [6, 0], [1, 3, 5], [0, 2, 4, 6], [1, 2, 3, 4, 5, 6], [5, 1, 3], [1, 1], [0, 1, 2, 3, 4, 5, 6]]
for (const p of picks) out.training[`pick|${p.join(',')}`] = trainingDaysOf({ training_days: p, days_per_week: p.length })
for (const p of picks.slice(0, 6)) for (let d = 0; d < 7; d++) out.rotation[`${p.join(',')}|${d}`] = rotationIndex(p, d)
console.log(JSON.stringify(out))
