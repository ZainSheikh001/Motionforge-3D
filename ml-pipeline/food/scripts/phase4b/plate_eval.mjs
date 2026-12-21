// Checkpoint 4b: plate scale evaluated on Nutrition5k overhead photos with the APP's plate detector
// (motionforge-frontend/src/utils/nutrition/plateDetect.js) and the detector's food masks
// (dump_n5k_masks.py).  node scripts/phase4b/plate_eval.mjs [--split train|test]
//
// Nutrition5k gives the true scale (5.957e-3 cm² per pixel at the plate plane = 0.07718 cm / px), so
//   - the detected plate's diameter in cm is MEASURED (is it a plate, a bowl, an inner rim?);
//   - portions can be compared: plate scale (26 cm default, or the right plate size) vs the typical
//     serving (median training weight) vs the true scale (the best case: what a perfect coin gives).
// grams per cm² by type = Phase 3 calibration on the train split (reports/evidence/portion_calibration.json).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const FOOD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const FE = path.resolve(FOOD, '..', '..', 'motionforge-frontend')
const { findPlate, foodMaskForImage } = await import(pathToFileURL(path.join(FE, 'src/utils/nutrition/plateDetect.js')).href)
const sharp = (await import(pathToFileURL(path.join(FE, 'node_modules/sharp/lib/index.js')).href)).default
const N5K = path.join(FOOD, 'data/raw/nutrition5k/imagery/realsense_overhead')
const CM_PER_PX = Math.sqrt(5.957e-3)                    // Thames et al. 2021, sec. 4.4
const cal = JSON.parse(fs.readFileSync(path.join(FOOD, 'reports/evidence/portion_calibration.json'), 'utf8')).nutrition5k
const gpc = (t) => cal.grams_per_cm2_by_type[t] ?? cal.grams_per_cm2_all
const rows = JSON.parse(fs.readFileSync(path.join(FOOD, 'data/processed/phase4b/n5k_masks.json'), 'utf8'))

function unpack(b64, n = 160) {
  const by = Buffer.from(b64, 'base64'), d = new Uint8Array(n * n)
  for (let i = 0; i < n * n; i++) d[i] = (by[i >> 3] >> (7 - (i & 7))) & 1
  return { w: n, h: n, data: d }
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN }

const out = []
for (const r of rows) {
  const W = 320, H = Math.round((r.h / r.w) * W)
  const { data } = await sharp(path.join(N5K, r.id, 'rgb.png')).resize(W, H).greyscale().raw().toBuffer({ resolveWithObject: true })
  const s = 640 / Math.max(r.w, r.h)
  const lb = { scale: s, left: Math.round((640 - Math.round(r.w * s)) / 2 - 0.1) || 0, top: Math.round((640 - Math.round(r.h * s)) / 2 - 0.1) || 0 }
  const food = foodMaskForImage([{ mask: unpack(r.mask) }], lb, r.w, r.h, W, H)
  const p = r.cells ? findPlate(new Uint8Array(data), food, W, H) : { fail: 'no_food' }
  const foodPx = (r.cells * 16) / (s * s)                // food mask area in original-photo pixels
  const o = { id: r.id, split: r.split, type: r.type, mass: r.mass, kcal: r.kcal, foodPx, found: !p.fail, fail: p.fail || null }
  if (!p.fail) {
    const diamPx = p.across * (r.w / W)
    o.plate_cm_measured = diamPx * CM_PER_PX
    o.axis_ratio = p.tilt
    o.diamPx = diamPx
    o.method = p.method
    o.shape = p.shape
  }
  out.push(o)
}
fs.writeFileSync(path.join(FOOD, 'data/processed/phase4b/plate_eval_rows.json'), JSON.stringify(out))

// ── results ────────────────────────────────────────────────────────────────────────────────
const tr = out.filter((o) => o.split === 'train'), te = out.filter((o) => o.split === 'test')
const rate = (xs) => xs.filter((o) => o.found).length / xs.length
const plateMed = median(tr.filter((o) => o.found).map((o) => o.plate_cm_measured))
const baseMass = median(tr.map((o) => o.mass))
const grams = {
  true_scale: (o) => o.foodPx * CM_PER_PX ** 2 * gpc(o.type),
  plate_26cm: (o) => (o.found ? o.foodPx * (26 / o.diamPx) ** 2 / Math.max(0.4, o.axis_ratio) * gpc(o.type) : baseMass),
  plate_right_size: (o) => (o.found ? o.foodPx * (plateMed / o.diamPx) ** 2 / Math.max(0.4, o.axis_ratio) * gpc(o.type) : baseMass),
  typical_serving: () => baseMass,
}
function score(xs, f) {
  const e = xs.map((o) => Math.abs(f(o) - o.mass)), pct = xs.map((o, i) => (e[i] / o.mass) * 100)
  return { n: xs.length, mae_g: +(e.reduce((a, b) => a + b, 0) / xs.length).toFixed(1), median_err_pct: +median(pct).toFixed(1),
    within_25pct: +((pct.filter((x) => x <= 25).length / xs.length) * 100).toFixed(1),
    mae_kcal: +(xs.reduce((a, o, i) => a + e[i] * (o.kcal / o.mass), 0) / xs.length).toFixed(1) }
}
const found = te.filter((o) => o.found)
const res = {
  what: 'Nutrition5k overhead, app plate detector (plateDetect.js) on the food detector masks; test split scores',
  detection_rate: { train: +(rate(tr) * 100).toFixed(1), test: +(rate(te) * 100).toFixed(1) },
  failures_test_top: Object.fromEntries(Object.entries(te.filter((o) => !o.found).reduce((m, o) => ((m[o.fail] = (m[o.fail] || 0) + 1), m), {}))),
  plate_cm_measured_train_median: +plateMed.toFixed(1),
  plate_cm_histogram_test: found.reduce((m, o) => { const b = `${Math.floor(o.plate_cm_measured / 4) * 4}-${Math.floor(o.plate_cm_measured / 4) * 4 + 4} cm`; m[b] = (m[b] || 0) + 1; return m }, {}),
  scale_error_26cm_pct_median: +median(found.map((o) => Math.abs(26 / o.diamPx / CM_PER_PX - 1) * 100)).toFixed(1),
  scale_error_right_size_pct_median: +median(found.map((o) => Math.abs(plateMed / o.diamPx / CM_PER_PX - 1) * 100)).toFixed(1),
  all_test: Object.fromEntries(Object.entries(grams).map(([k, f]) => [k, score(te, f)])),
  found_by_method_shape_test: found.reduce((m, o) => { const k = `${o.method}/${o.shape}`; m[k] = (m[k] || 0) + 1; return m }, {}),
  plate_found_test: Object.fromEntries(Object.entries(grams).map(([k, f]) => [k, score(found, f)])),
}
fs.writeFileSync(path.join(FOOD, 'reports/evidence/phase4b_plate_scale.json'), JSON.stringify(res, null, 1))
console.log(JSON.stringify(res, null, 1))
