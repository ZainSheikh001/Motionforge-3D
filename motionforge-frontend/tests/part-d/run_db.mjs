// QA Part D-B — virtual-camera sweep through the app's engine (headless copy of the live loop).
//   node --import ./scripts/esm-loader.mjs tests/part-d/run_db.mjs [shard/of]   e.g. 0/4
// Clips: docs/testing/results/part-d/manifest.csv (evaluation subjects + team clips).
// Source landmarks: the pipeline's MediaPipe FULL-model world landmarks (the model the app uses).
// Writes docs/testing/results/part-d/db/raw_<shard>.csv — one row per clip × camera setup.
// Labels: tests engine geometry / rules at each angle; does NOT test MediaPipe detection there.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { readBin, runEngine, clipMetrics } from './engine_harness.mjs'
import { reFilm } from './virtual_camera.mjs'

const ROOT = new URL('../../../', import.meta.url)
const OUT = new URL('docs/testing/results/part-d/db/', ROOT)
const BIN = new URL('ml-pipeline/fitness7/bin/', ROOT)
mkdirSync(OUT, { recursive: true })
const [shard, of] = (process.argv[2] ?? '0/1').split('/').map(Number)

const csvRows = (txt) => { const [h, ...ls] = txt.trim().split(/\r?\n/); const k = h.split(','); return ls.map((l) => Object.fromEntries(l.split(',').map((v, i) => [k[i], v]))) }
const manifest = csvRows(readFileSync(new URL('docs/testing/results/part-d/manifest.csv', ROOT), 'utf8').replace(/"[^"]*"/g, (m) => m.replace(/,/g, ' ')))
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const binOf = (m) => (m.source === 'team' ? index.find((x) => x.id.startsWith(`subject_${m.subject}_`)) : index.find((x) => x.id === m.id))

// camera setups: full yaw sweep at the reference setup, then height / distance / dropout at 0 / 45 / 90°
const SETUPS = []
for (let yaw = 0; yaw <= 180; yaw += 15) SETUPS.push({ yaw, height: 'waist', distance: 2, dropout: 0 })
for (const yaw of [0, 45, 90]) {
  for (const height of ['floor', 'high']) SETUPS.push({ yaw, height, distance: 2, dropout: 0 })
  for (const distance of [1.5, 3]) SETUPS.push({ yaw, height: 'waist', distance, dropout: 0 })
  for (const dropout of [0.05, 0.15]) SETUPS.push({ yaw, height: 'waist', distance: 2, dropout })
}

const cols = ['id', 'source', 'exercise', 'quality', 'source_view', 'yaw', 'height', 'distance', 'dropout',
  'attempts', 'valid', 'rejected', 'reps_with_form_error', 'form_cues', 'minutes', 'mismatch_s', 'first_mismatch_s', 'tracking_loss_pct']
const lines = [cols.join(',')]
const todo = manifest.filter((_, i) => i % of === shard)
let n = 0
const t0 = Date.now()
for (const m of todo) {
  const b = binOf(m)
  if (!b) { console.log('no landmarks for', m.id); continue }
  const frames = readBin(BIN, b.id, b.frames, b.fps)
  const orig = clipMetrics(runEngine(m.exercise, frames, b.fps))
  lines.push([m.id, m.source, m.exercise, m.quality, m.view, 'orig', '', '', 0, orig.attempts, orig.valid, orig.rejected, orig.reps_with_form_error,
    orig.form_cues, orig.minutes.toFixed(4), orig.mismatch_s.toFixed(2), orig.first_mismatch_s ?? '', orig.tracking_loss_pct.toFixed(2)].join(','))
  SETUPS.forEach((s, k) => {
    const r = clipMetrics(runEngine(m.exercise, reFilm(frames, { ...s, seed: 1000 + k }), b.fps))
    lines.push([m.id, m.source, m.exercise, m.quality, m.view, s.yaw, s.height, s.distance, s.dropout, r.attempts, r.valid, r.rejected,
      r.reps_with_form_error, r.form_cues, r.minutes.toFixed(4), r.mismatch_s.toFixed(2), r.first_mismatch_s ?? '', r.tracking_loss_pct.toFixed(2)].join(','))
  })
  n++
  if (n % 5 === 0) console.log(`[shard ${shard}] ${n}/${todo.length} clips (${((Date.now() - t0) / 60000).toFixed(1)} min)`)
}
writeFileSync(new URL(`raw_${shard}.csv`, OUT), lines.join('\n') + '\n')
console.log(`[shard ${shard}] done: ${n} clips × ${SETUPS.length + 1} setups in ${((Date.now() - t0) / 60000).toFixed(1)} min`)
