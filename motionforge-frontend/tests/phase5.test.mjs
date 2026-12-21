// Phase 5 (frontend): the Coach's plan overlay (approved changes on top of the generated volume, bounded),
// the plan → Workout Setup target path, and the weight-log outbox (offline, once, latest value wins).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyDeltas, repsBand, readPlanDeltas, writePlanDeltas, deltaText, PLAN_ADJ_KEY } from '../src/utils/coach/planOverlay.js'
import {
  exerciseVolume, planVolume, planRepsBand, GYM_WEEK_VOLUMES, ATHLETE_WEEK_VOLUMES, getTodayScheduleFromLocalPlan,
} from '../src/utils/workoutPlanGenerator.js'
import { createWeightOutbox, mergeWeights } from '../src/services/weightOutbox.js'
import { FEATURES } from '../src/utils/features.js'

function memStorage(init = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }
}

test('reps band = min / max reps over the level\'s weeks', () => {
  assert.deepEqual(repsBand(GYM_WEEK_VOLUMES, 'beginner'), [8, 12])
  assert.deepEqual(repsBand(ATHLETE_WEEK_VOLUMES, 'advanced'), [20, 30])
  assert.deepEqual(planRepsBand('gym', 'intermediate'), [12, 15])
  assert.deepEqual(repsBand(GYM_WEEK_VOLUMES, 'unknown'), [12, 15])          // falls back to intermediate
})

test('approved deltas apply on top of the generated volume and stay inside the bounds', () => {
  const base = { label: '3 × 10', duration: '25 min', sets: 3, reps: 10, rest_s: 90 }
  assert.equal(applyDeltas(base, {}, [8, 12]), base)                            // nothing approved → unchanged object
  const up = applyDeltas(base, { sets: 0, reps: 2 }, [8, 12])
  assert.deepEqual([up.sets, up.reps, up.label, up.rest_s], [3, 12, '3 × 12', 90])
  assert.deepEqual(up.adjusted, { sets: 0, reps: 2, base: { sets: 3, reps: 10 } })
  // several approved weeks add up, but never past the band / sets 2–5
  assert.equal(applyDeltas(base, { reps: 6 }, [8, 12]).reps, 12)
  assert.equal(applyDeltas(base, { sets: 4 }, [8, 12]).sets, 5)
  assert.equal(applyDeltas(base, { sets: -3 }, [8, 12]).sets, 2)
  assert.equal(applyDeltas(base, { reps: -6 }, [8, 12]).reps, 8)
  assert.equal(applyDeltas({ ...base, sets: 2 }, { sets: -1 }, [8, 12]).adjusted, undefined)   // clamped to no change
})

test('exerciseVolume: one exercise changes, the others keep the plan; flag on', () => {
  assert.equal(FEATURES.journey, true)
  const deltas = { squat: { sets: 0, reps: 2 } }
  const base = planVolume('gym', 'beginner', 2)                                // 3 × 10
  assert.deepEqual([base.sets, base.reps], [3, 10])
  const sq = exerciseVolume('gym', 'beginner', 'squat', 2, deltas)
  assert.deepEqual([sq.sets, sq.reps], [3, 12])
  assert.deepEqual(exerciseVolume('gym', 'beginner', 'pushup', 2, deltas), base)
})

test('the plan schedule carries each exercise\'s own volume (what Workout Setup starts a set with)', () => {
  const prefs = { fitness_level: 'beginner', workout_goal: 'strength', days_per_week: 3 }
  const mon = getTodayScheduleFromLocalPlan('gym', prefs, 1)
  assert.equal(mon.isRest, false)
  for (const ex of mon.exercises) assert.deepEqual([ex.volume.sets, ex.volume.reps], [mon.volume.sets, mon.volume.reps])
})

test('approved changes are cached per signed-in user (another user on the device sees none)', () => {
  const st = memStorage({ motionforge_user: JSON.stringify({ id: 'u1' }) })
  writePlanDeltas({ squat: { sets: 1, reps: 0 } }, st)
  assert.deepEqual(readPlanDeltas(st), { squat: { sets: 1, reps: 0 } })
  st.setItem('motionforge_user', JSON.stringify({ id: 'u2' }))
  assert.deepEqual(readPlanDeltas(st), {})
  st.setItem(PLAN_ADJ_KEY, '{broken')
  assert.deepEqual(readPlanDeltas(st), {})
  assert.deepEqual(readPlanDeltas(null), {})
})

test('delta text', () => {
  assert.equal(deltaText('reps', 2), '+2 reps')
  assert.equal(deltaText('sets', -1), '−1 set')
  assert.equal(deltaText('sets', 1), '+1 set')
})

test('weight outbox: offline saves wait, one day keeps the latest value, then each is sent once', async () => {
  const st = memStorage()
  let online = false
  const sent = []
  const box = createWeightOutbox({ storage: st, storageKey: () => 'mf_weight_outbox:u1',
    send: async (date, kg) => { if (!online) throw new Error('offline'); sent.push([date, kg]) } })
  assert.deepEqual(await box.save('2026-11-25', 80.2), { synced: false, left: 1 })
  await box.save('2026-11-26', 80.0)
  await box.save('2026-11-26', 79.8)                                            // same day: replaces, not a second entry
  assert.deepEqual(box.pending(), [{ date: '2026-11-25', kg: 80.2 }, { date: '2026-11-26', kg: 79.8 }])
  online = true
  assert.equal(await box.flush(), 0)
  assert.deepEqual(sent, [['2026-11-25', 80.2], ['2026-11-26', 79.8]])
  assert.equal(await box.flush(), 0)
  assert.equal(sent.length, 2)                                                  // nothing sent twice
})

test('weight outbox: a value changed while it was being sent stays queued', async () => {
  const st = memStorage()
  let box
  const sent = []
  box = createWeightOutbox({ storage: st, storageKey: () => 'k',
    send: async (date, kg) => { sent.push(kg); if (sent.length === 1) st.setItem('k', JSON.stringify({ [date]: 70.5 })) } })
  await box.save('2026-11-26', 70.0)
  assert.deepEqual(box.pending(), [{ date: '2026-11-26', kg: 70.5 }])
  await box.flush()
  assert.deepEqual(box.pending(), [])
  assert.deepEqual(sent, [70.0, 70.5])
})

test('Journey weights: this device\'s unsent value wins for its day and is marked syncing', () => {
  const merged = mergeWeights([{ date: '2026-11-24', kg: 80, avg7: 80 }, { date: '2026-11-26', kg: 79.5, avg7: 79.7 }],
    [{ date: '2026-11-26', kg: 79.2 }, { date: '2026-11-27', kg: 79.0 }])
  assert.deepEqual(merged.map((w) => [w.date, w.kg, !!w.syncing]), [['2026-11-24', 80, false], ['2026-11-26', 79.2, true], ['2026-11-27', 79.0, true]])
})

test('flag off → the plan shows its generated sets × reps only (approved changes are ignored)', () => {
  const deltas = { squat: { sets: 1, reps: 2 } }
  FEATURES.journey = false
  try {
    assert.deepEqual(exerciseVolume('gym', 'beginner', 'squat', 2, deltas), planVolume('gym', 'beginner', 2))
  } finally { FEATURES.journey = true }
  assert.deepEqual([exerciseVolume('gym', 'beginner', 'squat', 2, deltas).sets, exerciseVolume('gym', 'beginner', 'squat', 2, deltas).reps], [4, 12])
})

// ── Checkpoint 5b: neutral display, hidden calories, safety wording ──
import { targetProgress, visibleNutrients, goalOptions, weekSentence, NOTE_TEXT } from '../src/utils/nutrition/targetDisplay.js'
import { SCREENING_QUESTIONS, clearanceAdvised } from '../src/utils/nutrition/screening.js'

test('over a target is neutral information: "above target", never a failure', () => {
  assert.deepEqual(targetProgress(2600, 2300), { pct: 100, over: true, label: '300 above target' })
  assert.deepEqual(targetProgress(1800, 2300), { pct: (1800 / 2300) * 100, over: false, label: '500 to go' })
  assert.equal(targetProgress(2300, 2300).label, 'on target')
  assert.equal(targetProgress(null, 2300).label, null)
})

test('hidden calories: the calorie row and the intake % disappear; protein and meals stay', () => {
  const rows = [['kcal'], ['protein'], ['carbs'], ['fat'], ['fiber']]
  assert.deepEqual(visibleNutrients(rows, true).map(([k]) => k), ['protein', 'carbs', 'fat', 'fiber'])
  assert.equal(visibleNutrients(rows, false).length, 5)
  const w = { weight_change_kg: -0.2, days_logged: 4, intake_pct: 97, avg_protein: 104, workouts: 7 }
  assert.equal(weekSentence(w), '−0.2 kg this week, intake 97 % of target (4 days logged), protein 104 g a day, 7 workout sessions')
  assert.equal(weekSentence(w, true), '−0.2 kg this week, meals logged on 4 days, protein 104 g a day, 7 workout sessions')
  assert.equal(weekSentence({ days_logged: 0, workouts: 1 }), 'no meals logged, 1 workout session')
})

test('goal choices follow the server\'s allowed goals (under 18, underweight)', () => {
  assert.deepEqual(goalOptions(['maintain']).map(([g]) => g), ['maintain'])
  assert.deepEqual(goalOptions(['maintain', 'gain']).map(([g]) => g), ['maintain', 'gain'])
  assert.equal(goalOptions(undefined).length, 3)
  assert.match(NOTE_TEXT.protein_capped_bmi30({ protein_weight_kg: 86.7 }), /86\.7 kg.*not from a published source/)
})

test('health check: 3 yes / no questions (ACSM 2015 factors); clearance on symptoms or known disease', () => {
  assert.deepEqual(SCREENING_QUESTIONS.map((q) => q.key), ['currently_active', 'symptoms', 'known_disease'])
  assert.equal(clearanceAdvised({ currently_active: false, symptoms: false, known_disease: false }), false)
  assert.equal(clearanceAdvised({ currently_active: true, symptoms: true, known_disease: false }), true)
  assert.equal(clearanceAdvised({ currently_active: true, symptoms: false, known_disease: true }), true)
  assert.equal(clearanceAdvised(null), false)
})
