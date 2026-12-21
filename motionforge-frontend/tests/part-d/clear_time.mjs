// QA Part D — error CLEARING time: how long a form cue stays on after the person is back in good
// form. Uses the latency harness's timed faults (scripts/lib/latencyCases.mjs: a fault switched
// on mid-rep and off when that rep ends, i.e. back at the start position) through the REAL
// movementSession, at 30 and 15 fps. Clearing time = first frame the error is no longer shown
// (nor the cue) − last frame of the fault.
//   node --import ./scripts/esm-loader.mjs tests/part-d/clear_time.mjs
// → docs/testing/results/part-d/dc/clear_time.csv
import { writeFileSync, mkdirSync } from 'node:fs'
import { CASES } from '../../scripts/lib/latencyCases.mjs'
import { simulate } from '../../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../../src/utils/movementSession.js'

const SCOPE = new Set(['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_bent_over_row', 'dumbbell_side_bend'])
const match = (k, keys) => keys.some((x) => k === x || k.startsWith(x))
const rows = ['fps,case,exercise,fault_end_ms,cleared_after_ms,shown_during_fault']
for (const fps of [30, 15]) {
  for (const c of CASES.filter((x) => SCOPE.has(x.ex) && x.seg.faultRep != null && !x.onset)) {
    const frames = simulate([c.seg], { fps, yaw: c.yaw })
    const s = createMovementSession(c.ex)
    const faultEnd = frames.filter((f) => f.faultOn).at(-1)?.t
    let shown = false, cleared = null
    for (const f of frames) {
      const fr = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
      const on = fr.errors?.some((e) => match(e.key, c.keys)) || (fr.cue && match(fr.cue.key, c.keys))
      if (f.t <= faultEnd) { if (on) shown = true; continue }
      if (shown && cleared == null && !on) cleared = f.t
    }
    rows.push([fps, `"${c.name}"`, c.ex, Math.round(faultEnd), cleared == null ? '' : Math.round(cleared - faultEnd), shown].join(','))
  }
}
mkdirSync(new URL('../../../docs/testing/results/part-d/dc/', import.meta.url), { recursive: true })
writeFileSync(new URL('../../../docs/testing/results/part-d/dc/clear_time.csv', import.meta.url), rows.join('\n') + '\n')
console.log(rows.join('\n'))
