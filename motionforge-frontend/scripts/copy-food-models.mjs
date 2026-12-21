// Copies what the nutrition module needs from this machine into public/ (gitignored):
//   public/ort/      onnxruntime-web .wasm + its JS loader (.mjs) + the external-loader ORT build used by the
//                    thread probe (ALWAYS, from node_modules) — ships with every build, never bundled
//                    (a bundled loader breaks ORT's threads in production: hooks/foodModels.js)
//   public/models/   local copies of the food models, ONLY with FOOD_MODELS_LOCAL=1 (development before the
//                    files are hosted; then set VITE_FOOD_MODEL_BASE=/models/food/). Normally the app downloads
//                    the models from the hosts in src/utils/nutrition/modelManifest.json (docs/food-model-hosting.md).
//   node scripts/copy-food-models.mjs
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pub = join(root, 'public')
const jobs = []
const ortDir = join(root, 'node_modules', 'onnxruntime-web', 'dist')
for (const f of ['ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.jsep.mjs', 'ort.webgpu.min.mjs']) jobs.push([join(ortDir, f), join(pub, 'ort', f)])
if (process.env.FOOD_MODELS_LOCAL === '1') {
  const food = join(root, '..', 'ml-pipeline', 'food')
  jobs.push([join(food, 'data/processed/phase3/outputs/stageB_kaggle/outputs/food_detector_yolov8n_seg.onnx'), join(pub, 'models/food/food_detector_yolov8n_seg.onnx')])
  for (const e of ['clip', 'siglip']) jobs.push([join(food, `data/processed/phase2/outputs/classifier_${e}.json`), join(pub, `models/food/classifier_${e}.json`)])
}
let copied = 0, bytes = 0
const missing = []
for (const [src, dst] of jobs) {
  if (!existsSync(src)) { missing.push(src); continue }
  mkdirSync(dirname(dst), { recursive: true })
  const size = statSync(src).size
  if (existsSync(dst) && statSync(dst).size === size) continue
  copyFileSync(src, dst)
  copied++; bytes += size
}
const ort = existsSync(join(ortDir, '..', 'package.json')) ? JSON.parse(readFileSync(join(ortDir, '..', 'package.json'), 'utf8')).version : '?'
console.log(`food models: ${copied} file(s) copied (${(bytes / 1e6).toFixed(1)} MB), onnxruntime-web ${ort}` + (missing.length ? `; MISSING ${missing.join(', ')}` : ''))
