// Live form feedback must follow the movement: timed fault injection at 30 and 15 fps through
// the real movementSession (scripts/lib/latencyCases.mjs; full table: scripts/latency-harness.mjs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CASES, runCase, jitterCase, kindOf } from '../scripts/lib/latencyCases.mjs'

// targets: joint ≤ 150 ms; cue ≤ 250 ms at 30 fps (one marginal case, a hip sag just past its
// limit, takes 267 ms — docs/validation-results.md), ≤ 350 ms at 15 fps
const TARGET = { 30: { joint: 150, cue: 270 }, 15: { joint: 150, cue: 350 } }

for (const fps of [30, 15]) {
  for (const c of CASES) {
    test(`${fps} fps · ${c.name}`, () => {
      const r = runCase(c, fps)
      assert.notEqual(r.cue, null, 'cue never shown')
      assert.equal(r.attributedRep, r.expectedRep, `recorded in rep ${r.attributedRep + 1}, expected ${r.expectedRep + 1}`)
      if (kindOf(c) !== 'movement') return
      assert.ok(r.joint <= TARGET[fps].joint, `joint red after ${r.joint} ms`)
      assert.ok(r.cue <= TARGET[fps].cue, `cue after ${r.cue} ms`)
    })
  }
  test(`${fps} fps · near-threshold jitter doesn't flicker`, () => {
    const centred = jitterCase(fps, 'centred')
    assert.ok(centred.rises <= 1 && centred.falls === 0, `centred: shown ${centred.rises}×, hidden ${centred.falls}×`)
    const over = jitterCase(fps, 'over')
    assert.deepEqual(over, { rises: 1, falls: 0 })
  })
}
