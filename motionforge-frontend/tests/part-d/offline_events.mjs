// QA Part D — the engine's own event times for each clip, from the headless copy of the live
// loop (engine_harness.mjs) on the pipeline's full-model landmarks at the clip's timestamps:
// rep end times (valid / rejected) and cue onsets. Used to time the live UI (D-C): live DOM
// change time − (stream start + lead-in + offline event time).
//   node --import ./scripts/esm-loader.mjs tests/part-d/offline_events.mjs
// → docs/testing/results/part-d/offline_events.json
import { readFileSync, writeFileSync } from 'node:fs'
import { readBin, runEngine } from './engine_harness.mjs'

const ROOT = new URL('../../../', import.meta.url)
const BIN = new URL('ml-pipeline/fitness7/bin/', ROOT)
const parse = (txt) => { const [h, ...ls] = txt.trim().split(/\r?\n/); const k = h.split(','); return ls.map((l) => Object.fromEntries(l.split(',').map((v, i) => [k[i], v]))) }
const manifest = parse(readFileSync(new URL('docs/testing/results/part-d/manifest.csv', ROOT), 'utf8').replace(/"[^"]*"/g, (m) => m.replace(/,/g, ' ')))
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const out = {}
for (const m of manifest) {
  const b = m.source === 'team' ? index.find((x) => x.id.startsWith(`subject_${m.subject}_`)) : index.find((x) => x.id === m.id)
  if (!b) continue
  const r = runEngine(m.exercise, readBin(BIN, b.id, b.frames, b.fps), b.fps)
  out[m.id] = {
    reps: r.reps.map((x) => ({ end_t: Math.round(x.end_t), valid: x.valid, reason: x.rejected_reason, errors: x.errors_detected ?? [] })),
    cues: r.cues.map((c) => ({ t: Math.round(c.t), key: c.key, text: c.text, form: c.form })),
    mismatch_s: +(r.mismatchMs / 1000).toFixed(2),
  }
}
writeFileSync(new URL('docs/testing/results/part-d/offline_events.json', ROOT), JSON.stringify(out))
console.log(`offline events for ${Object.keys(out).length} clips`)
