// Simulated session → the REAL movementSession → the saved record (tests only). Used by the injury load-rule tests.
import { readFileSync } from 'node:fs'
import { simulate } from '../../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../../src/utils/movementSession.js'
import { buildSessionRecord } from '../../src/utils/sessionRecord.js'
import { _setModelForTesting, classifyExercise } from '../../src/utils/exerciseClassifier.js'

_setModelForTesting(JSON.parse(readFileSync(new URL('../../src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))
const VIEW = { 0: 'front', 45: 'diagonal', 90: 'side' }
const START = Date.parse('2026-12-05T10:00:00Z')

export function recordOf(exercise, segments, { yaw = 0 } = {}) {
  const frames = simulate(segments, { fps: 30, noise: 0.003, seed: 5, yaw })
  const s = createMovementSession(exercise, { classify: (a) => (a ? classifyExercise(a) : null) })
  let active = 0
  for (const f of frames) {
    if (f.angles) { s.onFrame(f.angles, f.visibility, f.t); active += 1000 / 30 } else s.onNoPose(f.t)
  }
  const t = frames.at(-1).t + 5000
  const rec = buildSessionRecord({ startedAt: new Date(START), endedAt: new Date(START + t), activeMs: active, mode: 'gym',
    exerciseType: exercise, summary: s.summary(t), sessionStartPerf: 0, injury: null, plan: null })
  return { ...rec, camera_view: VIEW[yaw] }
}
