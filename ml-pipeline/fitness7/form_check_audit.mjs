// Form-check sensitivity audit (investigation only — no threshold changes). For every form check
// (stabilizer) of every selectable exercise, per camera view: the threshold, the share of
// dataset GOOD-form reps on which the warning fired (false-alarm rate) and of BAD-form reps.
// "Fired" = the check's warning was attributed to the rep by the app's own validator (shown, or
// past the limit long enough to be). For checks above 5% on good form in a view, the scaling of
// the limit that brings good form to ≤ 5% (p95 of good-rep peak exceedance) and the bad-form
// rate that would remain at it.
//   node --import ./esm-loader.mjs form_check_audit.mjs [--md out.md]
import { readFileSync, writeFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementValidator } from '../../motionforge-frontend/src/utils/movementValidator.js'
import { MOVEMENT_SPECS } from '../../motionforge-frontend/src/utils/movementSpecs.js'

const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const APP = { squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', push_up: 'pushup', back: 'dumbbell_bent_over_row', abs: 'dumbbell_side_bend' }
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN }

function threshold(s) {
  const parts = []
  if (s.mode === 'delta' || s.mode === 'rise' || s.mode === 'drop') parts.push(`${s.mode} ${s.limit}`)
  else parts.push(`${s.mode} ${s.limit}`)
  if (s.absMax != null) parts.push(`absMax ${s.absMax}`)
  if (s.absMin != null) parts.push(`absMin ${s.absMin}`)
  if (s.byView) parts.push(`byView ${JSON.stringify(s.byView)}`)
  return `${s.field} ${parts.join(' · ')}${s.advisory ? ' (advisory)' : ''}${s.safety ? ' (safety)' : ''}`
}

// stats[app][check][view][quality] = { reps, fired, peaks: [] }
const stats = {}
const repsBy = {}
for (const v of index) {
  const app = APP[v.exercise]
  if (!app || v.view === 'user') continue
  const spec = MOVEMENT_SPECS[app]
  if (spec.views && !spec.views.includes(v.view)) continue
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const val = createMovementValidator(app)
  const events = []
  let last = 0
  for (let f = 0; f < v.frames; f++) {
    const t = f * 1000 / v.fps
    last = t
    if (Number.isNaN(buf[f * 264])) { events.push(...val.onNoPose(t).repEvents); continue }
    const img = pts(buf, f, 0)
    events.push(...val.onFrame(calculateAllAngles(img, pts(buf, f, 4)), img.map((p) => p.visibility), t).repEvents)
  }
  events.push(...val.flush(last))
  for (const e of events) {
    const k = `${app}|${v.view}|${v.quality}`
    repsBy[k] = (repsBy[k] ?? 0) + 1
    const fired = new Map((e.errorsDetail ?? []).map((d) => [d.key, d.peak]))
    for (const s of spec.stabilizers ?? []) {
      if (s.views && !s.views.includes(v.view)) continue
      const c = (((stats[app] ??= {})[s.id] ??= {})[v.view] ??= {})
      const b = (c[v.quality] ??= { reps: 0, fired: 0, peaks: [] })
      b.reps++
      if (fired.has(s.id)) { b.fired++; b.peaks.push(fired.get(s.id)) }
      else b.peaks.push(0)
    }
  }
}

const rows = []
const flags = []
for (const [app, checks] of Object.entries(stats)) {
  const spec = MOVEMENT_SPECS[app]
  for (const [id, views] of Object.entries(checks)) {
    const s = spec.stabilizers.find((x) => x.id === id)
    for (const [view, qs] of Object.entries(views)) {
      const g = qs.good ?? { reps: 0, fired: 0, peaks: [] }, b = qs.bad ?? { reps: 0, fired: 0, peaks: [] }
      const gr = g.reps ? 100 * g.fired / g.reps : NaN, br = b.reps ? 100 * b.fired / b.reps : NaN
      let rec = ''
      if (gr > 5) {
        const k = q(g.peaks, 0.95)                         // scale the limit by k → good ≤ 5 %
        const badLeft = b.reps ? 100 * b.peaks.filter((p) => p > k).length / b.reps : NaN
        rec = `scale ×${k.toFixed(2)} → good 5% · bad ${badLeft.toFixed(1)}%`
        flags.push({ app, id, view, good: gr, bad: br, k, badLeft, advisory: !!s.advisory, safety: !!s.safety })
      }
      rows.push({ app, id, view, thr: threshold(s), good: gr, goodN: g.reps, bad: br, badN: b.reps, rec })
    }
  }
}
const pad = (x, n) => String(x).padEnd(n)
const lines = ['| exercise | check | view | threshold | good-form fired | bad-form fired | ≤ 5 % good would need |', '|---|---|---|---|---|---|---|']
for (const r of rows) lines.push(`| ${r.app} | ${r.id} | ${r.view} | ${r.thr} | ${r.good.toFixed(1)}% (${r.goodN}) | ${Number.isNaN(r.bad) ? '—' : `${r.bad.toFixed(1)}% (${r.badN})`} | ${r.rec || '—'} |`)
console.log(lines.join('\n'))
console.log(`\nflagged (good-form false alarms > 5% in a view): ${flags.length}`)
for (const f of flags) console.log(`  ${pad(f.app, 24)} ${pad(f.id, 18)} ${pad(f.view, 9)} good ${f.good.toFixed(1)}%  bad ${f.bad.toFixed(1)}%  → ×${f.k.toFixed(2)} keeps bad ${f.badLeft.toFixed(1)}%${f.advisory ? '  [advisory]' : ''}${f.safety ? '  [safety]' : ''}`)
const out = process.argv.indexOf('--md')
if (out > 0) writeFileSync(process.argv[out + 1], lines.join('\n') + '\n')
