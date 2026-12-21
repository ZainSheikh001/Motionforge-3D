/** Injury module Part C (frontend): R1 holds, R4/A4 alternatives, R6 mapping, B3 views parity, C3 outbox, D1 consent,
 *  the approved live-page string. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { INJURY_EXERCISE_REGIONS } from '../src/utils/constants.js'
import { VISIBLE_EXERCISES } from '../src/utils/exerciseCatalog.js'
import { REGION_VIEWS, checked } from '../src/utils/injuryTracker.js'
import { safeAlternatives } from '../src/utils/injuryLibrary.js'
import { heldLevel } from '../src/utils/coach/planOverlay.js'
import { addToOutbox, outboxKey, readOutbox, rejectedCheckinText, removeFromOutbox } from '../src/utils/injuryOutbox.js'

const root = new URL('../../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) } }

test('R6: every selectable exercise is mapped to its regions (backend list too)', () => {
  for (const e of VISIBLE_EXERCISES) assert.ok(INJURY_EXERCISE_REGIONS[e]?.length, `${e} has no regions`)
  const py = read('motionforge-backend/app/injury/service.py')
  const sel = [...py.match(/SELECTABLE = \(([^)]*)\)/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort()
  assert.deepEqual(sel, [...VISIBLE_EXERCISES].sort())
})

test('B3: region views come from the specs (knee valgus front-on) and match the backend', () => {
  assert.deepEqual(REGION_VIEWS, { squat: { knee: ['front'] } })
  const py = read('motionforge-backend/app/injury/catalog.py')
  const block = py.slice(py.indexOf('REGION_VIEWS = {'), py.indexOf('RETENTION_DAYS'))
  const got = {}
  for (const [, ex, inner] of block.matchAll(/"([a-z_]+)": \{([^}]*)\}/g)) {
    got[ex] = Object.fromEntries([...inner.matchAll(/"([a-z]+)": \[([^\]]*)\]/g)].map(([, r, v]) => [r, [...v.matchAll(/"([a-z]+)"/g)].map((m) => m[1])]))
  }
  assert.deepEqual(got, REGION_VIEWS)
  assert.equal(checked({ exercise_type: 'squat', camera_view: 'side' }, 'knee'), false)
  assert.equal(checked({ exercise_type: 'squat', camera_view: 'side' }, 'spine'), true)
  assert.equal(checked({ exercise_type: 'squat', camera_view: null }, 'knee'), true)
})

test('R1: a held exercise keeps its earlier level only while its region is Medium or High', () => {
  const holds = { squat: { level: 'start', region: 'knee' } }
  assert.equal(heldLevel('squat', 'build', holds, { knee: 'Medium' }), 'start')
  assert.equal(heldLevel('squat', 'build', holds, { knee: 'High' }), 'start')
  assert.equal(heldLevel('squat', 'build', holds, { knee: 'Low' }), 'build')
  assert.equal(heldLevel('pushup', 'build', holds, { knee: 'Medium' }), 'build')
})

test('R4 / A4: safer alternatives are supported exercises that are not paused', () => {
  assert.deepEqual(safeAlternatives({ knee: {} }), VISIBLE_EXERCISES.filter((e) => !INJURY_EXERCISE_REGIONS[e].includes('knee')))
  assert.ok(!safeAlternatives({ 'exercise:dumbbell_bicep_curl': {} }).includes('dumbbell_bicep_curl'))
  assert.deepEqual(safeAlternatives({ knee: {}, spine: {}, shoulder: {} }), [])          // everything paused → rest
})

test('C3: check-ins wait in the outbox; a newer one for the same region and day replaces it', () => {
  const s = memStorage(), k = outboxKey('u1')
  const a = addToOutbox(s, k, { body: { region: 'knee', score: 4, local_date: '2026-11-29' }, tz: 'UTC' })
  addToOutbox(s, k, { body: { region: 'spine', score: 1, local_date: '2026-11-29' }, tz: 'UTC' })
  addToOutbox(s, k, { body: { region: 'knee', score: 6, local_date: '2026-11-29' }, tz: 'UTC' })
  const list = readOutbox(s, k)
  assert.equal(list.length, 2)
  assert.equal(list.find((e) => e.body.region === 'knee').body.score, 6)
  removeFromOutbox(s, k, list[0].id)
  assert.equal(readOutbox(s, k).length, 1)
  assert.ok(!readOutbox(s, k).some((e) => e.id === a.id))
  const svc = read('motionforge-frontend/src/services/injuryService.js')
  assert.match(svc, /addToOutbox\(localStorage, key/)                                       // written before sending
  assert.match(svc, /cachedBodyCheck/)                                                       // pause state on the device
})

test('C3: a queued check-in the server rejects is not dropped silently: a message says which one and what to do', () => {
  const labels = { knee: 'Knee', spine: 'Spine / Back', shoulder: 'Shoulder / Elbow' }
  assert.equal(rejectedCheckinText({ region: 'knee', local_date: '2026-11-29' }, 'local_date is in the future', labels),
    'Knee, 2026-11-29: local_date is in the future. It will be asked again at your next Start.')
  assert.equal(rejectedCheckinText({ region: 'other', exercise: 'pushup', local_date: '2026-11-28' }, [{ msg: 'x' }], labels),
    'Other (pushup), 2026-11-28: It will be asked again at your next Start.')                                   // a validation list isn't shown raw
  const svc = read('motionforge-frontend/src/services/injuryService.js')
  assert.match(svc, /removeFromOutbox\(localStorage, key, e\.id\)\s*toast\(\{ kind: 'error', title: "A check-in wasn't saved"/)
})

test('D1: the consent screen says what is stored, why, export, delete and the 12-month rule', () => {
  const sheet = read('motionforge-frontend/src/components/injury/ConsentView.jsx')
  for (const s of ['What is stored:', 'Why:', 'Export:', 'Delete:', 'older than 12 months are deleted']) assert.ok(sheet.includes(s), s)
  assert.match(read('motionforge-backend/app/injury/catalog.py'), /RETENTION_DAYS = 365/)
})

test('the live page: only the approved string changed (no "injury detected")', () => {
  const page = read('motionforge-frontend/src/pages/workout/LiveWorkoutPage.jsx')
  assert.ok(page.includes('High form risk: consider resting or reducing intensity.'))
  assert.doesNotMatch(page, /injury risk detected/i)
})
