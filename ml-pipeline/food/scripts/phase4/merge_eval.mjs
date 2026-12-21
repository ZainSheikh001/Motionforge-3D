// Phase 4 fix: food-count accuracy before vs after the region merge, using the SHIPPED merge code.
//   node scripts/phase4/merge_eval.mjs        (after dump_regions.py)
// Reads data/processed/phase4/regions_{desi_test,val}.json, runs
// motionforge-frontend/src/utils/nutrition/regionMerge.js with each classifier's names (CLIP, SigLIP),
// writes reports/evidence/phase4_region_merge.json.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const FOOD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const FE = path.resolve(FOOD, '..', '..', 'motionforge-frontend')
const { mergeRegions } = await import(pathToFileURL(path.join(FE, 'src/utils/nutrition/regionMerge.js')).href)
const catalog = JSON.parse(fs.readFileSync(path.join(FE, 'src/utils/nutrition/foodCatalog.json'), 'utf8'))
const info = (cls) => catalog.classes[cls]

function unpack(b64, n) {
  const bytes = Buffer.from(b64, 'base64')
  const data = new Uint8Array(n * n)
  for (let i = 0; i < n * n; i++) data[i] = (bytes[i >> 3] >> (7 - (i & 7))) & 1
  return { w: n, h: n, data }
}

function scores(pairs) {
  const n = pairs.length
  const exact = pairs.filter(([t, p]) => t === p).length
  const within = pairs.filter(([t, p]) => Math.abs(t - p) <= 1).length
  return {
    images: n, exact_count_accuracy: +(exact / n).toFixed(4), within_one: +(within / n).toFixed(4),
    count_mae: +(pairs.reduce((s, [t, p]) => s + Math.abs(t - p), 0) / n).toFixed(4),
    true_total: pairs.reduce((s, [t]) => s + t, 0), predicted_total: pairs.reduce((s, [, p]) => s + p, 0),
    over_counted_images: pairs.filter(([t, p]) => p > t).length, under_counted_images: pairs.filter(([t, p]) => p < t).length,
  }
}

const out = { what: 'food-count accuracy (detector conf 0.25, browser square 640) before vs after regionMerge', results: {} }
for (const split of ['desi_test', 'val']) {
  const d = JSON.parse(fs.readFileSync(path.join(FOOD, 'data/processed/phase4', `regions_${split}.json`), 'utf8'))
  const before = d.rows.map((r) => [r.true_food, r.regions.length])
  out.results[split] = { before: scores(before) }
  for (const enc of ['clip', 'siglip']) {
    const why = {}
    const changed = []
    const after = d.rows.map((r) => {
      const regs = r.regions.map((g) => ({ box: g.box, score: g.score, mask: unpack(g.mask, d.mask_grid), top: g.top[enc] }))
      const { items, merges } = mergeRegions(regs, info)
      merges.forEach(([, , w]) => (why[w] = (why[w] || 0) + 1))
      if (items.length !== regs.length) changed.push({ image: r.image, true: r.true_food, before: regs.length, after: items.length, names: regs.map((g) => g.top[0].cls) })
      return [r.true_food, items.length]
    })
    out.results[split][`after_${enc}`] = { ...scores(after), merges_by_rule: why, images_changed: changed.length }
    out.results[split][`changed_${enc}`] = changed
  }
}
fs.writeFileSync(path.join(FOOD, 'reports/evidence/phase4_region_merge.json'), JSON.stringify(out, null, 1))
for (const [s, r] of Object.entries(out.results)) {
  for (const k of ['before', 'after_clip', 'after_siglip']) {
    const x = r[k]
    console.log(`${s.padEnd(9)} ${k.padEnd(12)} exact ${(x.exact_count_accuracy * 100).toFixed(1)}%  ±1 ${(x.within_one * 100).toFixed(1)}%  MAE ${x.count_mae.toFixed(3)}  pred/true ${x.predicted_total}/${x.true_total}  over ${x.over_counted_images} under ${x.under_counted_images}` + (x.merges_by_rule ? `  merges ${JSON.stringify(x.merges_by_rule)}` : ''))
  }
}
