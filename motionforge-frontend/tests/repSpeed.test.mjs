// Rep speed (utils/repSpeed.js): the 2–4 s target for every selectable exercise, Fast / Controlled / Slow per rep,
// live target + "slow down", and the summary coach's advice. Post-processing only — the engine's rep decisions are
// not touched.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { REP_SPEED } from '../src/utils/constants.js'
import { repSpeedLabel, liveSpeed, sessionSpeed, pacePerMinute, speedTarget } from '../src/utils/repSpeed.js'
import RepSpeedCard from '../src/components/workout/RepSpeedCard.jsx'

const EXERCISES = ['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_shoulder_press', 'dumbbell_side_bend']   // row hidden, press added (2026-12-05)
const rep = (n, ms, valid = true) => ({ rep_number: n, valid, duration_ms: ms, accuracy_score: 90 })
const record = (ms, extra = {}) => ({ exercise_type: 'squat', active_seconds: 60, reps: ms.map((m, i) => rep(i + 1, m)), ...extra })

test('the target is 2–4 s a rep for all 5 selectable exercises, each with its own how-to tip', () => {
  assert.equal(REP_SPEED.TARGET_MIN_MS, 2000)
  assert.equal(REP_SPEED.TARGET_MAX_MS, 4000)
  assert.deepEqual([...REP_SPEED.EXERCISES].sort(), [...EXERCISES].sort())
  const tips = new Set()
  for (const ex of EXERCISES) {
    const t = speedTarget(ex)
    assert.equal(t.range, '2–4 s', ex)
    assert.match(t.tip, /2 s/, ex)
    tips.add(t.tip)
  }
  assert.equal(tips.size, 5)
  assert.equal(speedTarget('posture_analysis'), null)
  assert.equal(speedTarget('deadlift'), null)                         // hidden exercise: no speed feedback
})

test('labels: under 2 s = Fast, 2–4 s = Controlled (on target, ends included), over 4 s = Slow — every exercise', () => {
  for (const ex of EXERCISES) {
    assert.equal(repSpeedLabel(ex, 900), 'fast', ex)
    assert.equal(repSpeedLabel(ex, 1999), 'fast', ex)
    assert.equal(repSpeedLabel(ex, 2000), 'controlled', ex)
    assert.equal(repSpeedLabel(ex, 3000), 'controlled', ex)
    assert.equal(repSpeedLabel(ex, 4000), 'controlled', ex)
    assert.equal(repSpeedLabel(ex, 4001), 'slow', ex)
    assert.equal(repSpeedLabel(ex, 0), null, ex)
  }
  assert.equal(repSpeedLabel('deadlift', 900), null)
})

// a live rep whose real time is known (utils/repTiming → extra.time_ms)
const timed = (n, ms, valid = true) => ({ ...rep(n, 1000, valid), extra: { time_ms: ms, step_ms: 50 } })

test('live cue after each counted rep: "Rep N · time · label", and 2 fast reps in a row → "2 s up, 2 s down"', () => {
  assert.equal(liveSpeed('squat', []), null)
  const one = liveSpeed('squat', [timed(1, 2500), timed(2, 1400)])
  assert.equal(one.cue, 'Rep 2 · 1.4 s · Too fast - slow down'); assert.equal(one.label, 'fast'); assert.equal(one.warning, null)
  assert.equal(one.target, 'Target 2–4 s')
  assert.equal(liveSpeed('squat', [timed(3, 2600)]).cue, 'Rep 3 · 2.6 s · Good pace')
  assert.equal(liveSpeed('squat', [timed(3, 4800)]).cue, 'Rep 3 · 4.8 s · A bit slow')
  assert.equal(liveSpeed('pushup', [timed(1, 1500), timed(2, 800), timed(3, 700)]).warning, 'Too fast - 2 s up, 2 s down')
  // a rejected rep in between doesn't break or fake the run: only valid reps count
  assert.equal(liveSpeed('squat', [timed(1, 800), timed(2, 1200, false)]).warning, null)
  assert.equal(liveSpeed('squat', [timed(1, 800), timed(2, 1200, false)]).cue, 'Rep 1 · 0.8 s · Too fast - slow down')
  // the engine's band-to-band duration_ms isn't the rep's time: no cue until the real time is known
  assert.equal(liveSpeed('squat', [rep(1, 800)]), null)
  assert.equal(liveSpeed('squat', [timed(1, 3000), rep(2, 800)]).cue, 'Rep 1 · 3.0 s · Good pace')
  assert.equal(liveSpeed('posture_analysis', [timed(1, 800)]), null)
  for (const ex of EXERCISES) assert.equal(liveSpeed(ex, [timed(1, 3000)]).labelText, 'Controlled', ex)
})

test('summary: every rep with its real time (extra.time_ms), grouped by exercise and set; older records fall back', () => {
  const rec = {
    exercise_type: 'dumbbell_shoulder_press', set_number: 1, active_seconds: 60,
    reps: [2300, 2600, 1800].map((ms, i) => ({ ...rep(i + 1, 1500), extra: { time_ms: ms, up_ms: ms / 2, down_ms: ms / 2, step_ms: 50 } })),
  }
  const s = sessionSpeed(rec)
  assert.equal(s.group, 'Dumbbell Shoulder Press - Set 1')
  assert.deepEqual(s.reps.map((r) => `#${r.n} ${r.text} ${r.label_text}`), ['#1 2.3 s Controlled', '#2 2.6 s Controlled', '#3 1.8 s Fast'])
  assert.equal(s.avg_text, '2.2 s per rep')                        // from the real times, not the 1.5 s band-to-band ones
  assert.equal(s.coach.result, 'Your average: 2.2 s · 2 of 3 reps in the target')
  assert.equal(s.real_times, true)
  assert.equal(s.accuracy, 'Times are measured from the camera frames: accurate to about ±0.03 s at 20 fps.')
  const html = renderToString(React.createElement(RepSpeedCard, { speed: s }))
  assert.match(html, /Dumbbell Shoulder Press - Set 1/)
  assert.match(html, /±0\.03 s at 20 fps/)
  assert.doesNotMatch(html, /±0\.1 s/)
  const old = sessionSpeed(record([2000, 2200]))                    // saved before 2026-12-08: duration_ms only
  assert.equal(old.real_times, false); assert.equal(old.avg_text, '2.1 s per rep'); assert.equal(old.group, 'Squat')
})

test('summary coach: target, result line and "keep this speed" when on target', () => {
  const s = sessionSpeed(record([2000, 2200, 3800, 2000]))
  assert.equal(s.avg_text, '2.5 s per rep')
  assert.equal(s.overall, 'controlled')
  assert.deepEqual(s.counts, { fast: 0, controlled: 4, slow: 0 })
  assert.equal(s.in_target, 4)
  assert.deepEqual(s.pace, { per_min: 4, text: 'About 4 squats in 60 s' })
  assert.equal(s.coach.target, 'Target speed for squats: 2–4 s per rep')
  assert.equal(s.coach.result, 'Your average: 2.5 s · 4 of 4 reps in the target')
  assert.equal(s.coach.advice, 'Great, keep this speed. Lower for 2 s, stand up for 2 s.')
  assert.ok(s.reps.every((r) => r.in_target))
  assert.equal(pacePerMinute(14, 60), 14)
})

test('summary coach: too fast / too slow / last reps fast, with each exercise\'s own tip', () => {
  const fast = sessionSpeed(record([900, 800, 1000, 2400, 900, 800, 1000, 900, 1100, 800], { exercise_type: 'pushup' }))
  assert.equal(fast.coach.target, 'Target speed for push-ups: 2–4 s per rep')
  assert.equal(fast.coach.result, 'Your average: 1.1 s · 1 of 10 reps in the target')
  assert.equal(fast.coach.advice, 'Too fast. Next set, slow down: Lower your chest for 2 s, push up for 2 s.')
  assert.equal(sessionSpeed(record([5000, 5200, 4800], { exercise_type: 'dumbbell_bicep_curl' })).coach.advice,
    "A bit slow: a little quicker is fine. Curl up for 2 s, lower for 2 s. Don't let the weight drop.")
  assert.equal(sessionSpeed(record([3000, 3000, 3000, 800, 700], { exercise_type: 'dumbbell_shoulder_press' })).coach.advice,
    'Your last 2 reps got too fast. Keep the same speed to the end: Press up for 2 s, lower for 2 s. Keep your ribs down.')
  const plurals = { squat: 'squats', dumbbell_bicep_curl: 'curls', pushup: 'push-ups', dumbbell_shoulder_press: 'presses', dumbbell_side_bend: 'side bends' }
  for (const ex of EXERCISES) {
    const s = sessionSpeed(record([2500], { exercise_type: ex }))                    // shown from 1 valid rep
    assert.equal(s.coach.target, `Target speed for ${plurals[ex]}: 2–4 s per rep`, ex)
    assert.ok(s.coach.advice.endsWith(speedTarget(ex).tip), ex)
  }
})

test('summary: only valid reps, nothing for no reps / posture / unknown exercises', () => {
  const s = sessionSpeed({ exercise_type: 'squat', active_seconds: 30, reps: [rep(1, 2000), rep(2, 300, false), rep(3, 2000)] })
  assert.equal(s.reps.length, 2); assert.equal(s.counts.fast, 0)
  assert.equal(sessionSpeed(record([])), null)
  assert.equal(sessionSpeed({ exercise_type: 'posture_analysis', reps: [] }), null)
  assert.equal(sessionSpeed(null), null)
  assert.equal(sessionSpeed(record([2000], { active_seconds: null })).pace, null)
})

test('the card renders the coach target, result, advice and a ✓ only on in-target reps', () => {
  const html = renderToString(React.createElement(RepSpeedCard, { speed: sessionSpeed(record([2500, 900], { exercise_type: 'dumbbell_side_bend' })) }))
  assert.match(html, /data-testid="rep-speed-coach"/)
  assert.match(html, /Target speed for side bends: 2–4 s per rep/)
  assert.match(html, /1 of 2 reps in the target/)
  assert.match(html, /Bend for 2 s, come back up for 2 s\./)
  assert.equal((html.match(/aria-label="in the target"/g) ?? []).length, 1)
  assert.equal(renderToString(React.createElement(RepSpeedCard, { speed: null })), '')
})
