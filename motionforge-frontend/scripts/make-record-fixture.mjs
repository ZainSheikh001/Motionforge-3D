// Writes a session record exactly as LiveWorkoutPage.handleEnd builds it (synthetic curl set)
// to motionforge-backend/tests/fixtures/frontend_record.json — the backend test checks
// POST /sessions/complete accepts it, so the two sides can't drift apart.
//   node --import ./scripts/esm-loader.mjs scripts/make-record-fixture.mjs
import { writeFileSync } from 'node:fs'
import { simulate } from './lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { buildSessionRecord, injuryForRecord } from '../src/utils/sessionRecord.js'

const frames = simulate([{ exercise: 'dumbbell_bicep_curl', arms: 'alternate', reps: 6, restMs: 300 },
  { exercise: 'dumbbell_bicep_curl', reps: 2, fault: 'body_swing', restMs: 300 }])
const s = createMovementSession('dumbbell_bicep_curl')
for (const f of frames) f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
const summary = s.summary(frames.at(-1).t)
const start = new Date('2026-10-12T19:30:00Z')       // 00:30 in Karachi on the 13th
const rec = buildSessionRecord({
  // (timing stretched to a 40 s set with 32 s active so the record is a `completed` session)
  clientSessionId: '3f0b6a2e-9c1d-4b7e-8f2a-5d6c7e8f9a01', startedAt: start, endedAt: new Date(start.getTime() + 40_000),
  activeMs: 32_000, mode: 'gym', exerciseType: 'dumbbell_bicep_curl', summary, sessionStartPerf: 0,
  injury: injuryForRecord(72, { ...summary.errorCounts, body_swing: 3 }), timezone: 'Asia/Karachi',
})
writeFileSync(new URL('../../motionforge-backend/tests/fixtures/frontend_record.json', import.meta.url), JSON.stringify(rec, null, 1))
console.log(`reps ${rec.reps.length} (valid ${rec.reps_valid}), errors ${JSON.stringify(rec.error_counts)}, ${JSON.stringify(rec).length} bytes`)
