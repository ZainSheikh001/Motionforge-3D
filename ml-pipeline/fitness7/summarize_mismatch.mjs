// Summary of movement_validation.json + switch_validation.json for before/after comparisons:
// false wrong-exercise alerts on genuine videos, reps counted, switch detection.
//   node summarize_mismatch.mjs
import { readFileSync, existsSync } from 'node:fs'
const mv = JSON.parse(readFileSync(new URL('./movement_validation.json', import.meta.url), 'utf8'))
const rows = Array.isArray(mv) ? mv : mv.videos ?? mv.results ?? Object.values(mv)
const by = {}
for (const r of rows) {
  const k = `${r.exercise}/${r.quality}`
  const b = (by[k] ??= { videos: 0, alerted: 0, counted: 0, mismatchFrac: 0 })
  b.videos++
  if (r.firstMismatchT != null) b.alerted++
  b.counted += r.counted ?? 0
  b.mismatchFrac += r.mismatchFraction ?? 0
}
for (const [k, b] of Object.entries(by).sort()) {
  console.log(`${k.padEnd(20)} false alerts ${(100 * b.alerted / b.videos).toFixed(1)}% (${b.alerted}/${b.videos})  reps counted ${b.counted}  mean mismatch share ${(100 * b.mismatchFrac / b.videos).toFixed(1)}%`)
}
const sw = new URL('./switch_validation.json', import.meta.url)
if (existsSync(sw)) {
  const s = JSON.parse(readFileSync(sw, 'utf8'))
  const list = Array.isArray(s) ? s : s.pairs ?? s.results ?? Object.values(s)
  const APP = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row', squat: 'squat', bicep_curl: 'dumbbell_bicep_curl' }
  const g = {}
  for (const p of list) {
    const b = (g[p.a] ??= { n: 0, caught: 0, named: 0 })
    b.n++
    if (p.delayMs != null && p.delayMs <= 4000) { b.caught++; if (p.name === (APP[p.b] ?? p.b)) b.named++ }
  }
  for (const [k, b] of Object.entries(g).sort()) console.log(`switch from ${k.padEnd(12)} caught ≤4 s ${(100 * b.caught / b.n).toFixed(1)}%  named ${(100 * b.named / Math.max(1, b.caught)).toFixed(1)}% of caught  (${b.n})`)
}
