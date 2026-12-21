// Live-feedback latency harness: timed fault injection into synthetic trajectories, run
// through the REAL movementSession (validator + mismatch + cue selection) at 30 and 15 fps.
// For each case it measures, from the moment the fault starts:
//   joint  — first frame an expected joint is coloured red
//   error  — first frame the error is in the shown (debounced) list
//   cue    — first frame it is THE cue the panel shows (one cue at a time)
// and checks the error is recorded in the rep where it happened.
//
// Run: node --import ./scripts/esm-loader.mjs scripts/latency-harness.mjs [--md out.md] [--label before|after]

import { writeFileSync } from 'node:fs'
import { CASES, runCase, jitterCase, kindOf } from './lib/latencyCases.mjs'

const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : ''
const rows = []
const pct = (xs, p) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))] : null }
for (const fps of [30, 15]) {
  for (const c of CASES) {
    const r = runCase(c, fps)
    rows.push({ fps, name: c.name, kind: kindOf(c), ...r })
  }
}
const fmt = (x) => (x == null ? 'never' : `${x} ms`)
console.log(`LIVE FEEDBACK LATENCY ${label}`)
for (const fps of [30, 15]) {
  const rs = rows.filter((r) => r.fps === fps)
  console.log(`\n${fps} fps`)
  for (const r of rs) console.log(`  ${r.name.padEnd(56)} joint ${fmt(r.joint).padStart(8)}  error ${fmt(r.error).padStart(8)}  cue ${fmt(r.cue).padStart(8)}  rep ${r.attributedRep < 0 ? 'none' : r.attributedRep + 1}/${r.expectedRep + 1}`)
  for (const [title, sub] of [['all cases', rs], ['movement faults', rs.filter((r) => r.kind === 'movement')]]) {
    const j = sub.map((r) => r.joint), e = sub.map((r) => r.error), q = sub.map((r) => r.cue)
    console.log(`  ${title.padEnd(15)} p50/p95: joint ${pct(j, .5)}/${pct(j, .95)} ms · error ${pct(e, .5)}/${pct(e, .95)} ms · cue ${pct(q, .5)}/${pct(q, .95)} ms · never shown: ${e.filter((x) => x == null).length}`)
  }
  console.log(`  attributed to the right rep: ${rs.filter((r) => r.attributedRep === r.expectedRep).length}/${rs.length} · frame processing p95 ${Math.max(...rs.map((r) => r.procP95)).toFixed(2)} ms`)
  const jc = jitterCase(fps, 'centred'), jo = jitterCase(fps, 'over')
  console.log(`  jitter centred on the limit: shown ${jc.rises}×, hidden ${jc.falls}× (want ≤ 1 / 0) · jitter just past it: shown ${jo.rises}×, hidden ${jo.falls}× (want 1 / 0)`)
}

const mdIdx = process.argv.indexOf('--md')
if (mdIdx > 0) {
  const lines = [`| fps | Case | Kind | Joint red | Error shown | Panel cue | Recorded in rep (expected) |`, '|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.fps} | ${r.name} | ${r.kind} | ${fmt(r.joint)} | ${fmt(r.error)} | ${fmt(r.cue)} | ${r.attributedRep < 0 ? 'none' : r.attributedRep + 1} (${r.expectedRep + 1}) |`)]
  writeFileSync(process.argv[mdIdx + 1], lines.join('\n') + '\n')
}
