// Self-hosts the MediaPipe Pose solution: copies the exact files the app needs from
// node_modules (versions pinned in package.json) into public/mediapipe/, so pose detection
// never depends on a CDN — it works offline (viva demo) and the PWA caches it.
// Runs automatically before `npm run dev` / `npm run build` and after `npm install`.
//   node scripts/copy-mediapipe.mjs
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'mediapipe')
const PACKAGES = {
  '@mediapipe/pose': [
    'pose.js',
    'pose_web.binarypb',
    'pose_solution_packed_assets.data',
    'pose_solution_packed_assets_loader.js',
    'pose_solution_simd_wasm_bin.js',
    'pose_solution_simd_wasm_bin.wasm',
    'pose_solution_simd_wasm_bin.data',
    'pose_solution_wasm_bin.js',
    'pose_solution_wasm_bin.wasm',
    'pose_landmark_lite.tflite',
    'pose_landmark_full.tflite',
    'pose_landmark_heavy.tflite',
  ],
  '@mediapipe/camera_utils': ['camera_utils.js'],
}

mkdirSync(out, { recursive: true })
const versions = {}
let copied = 0, bytes = 0
for (const [pkg, files] of Object.entries(PACKAGES)) {
  const dir = join(root, 'node_modules', pkg)
  if (!existsSync(dir)) throw new Error(`${pkg} is not installed — run npm install`)
  versions[pkg] = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version
  for (const f of files) {
    const src = join(dir, f), dst = join(out, f)
    const size = statSync(src).size
    if (existsSync(dst) && statSync(dst).size === size) continue      // already up to date
    copyFileSync(src, dst)
    copied++; bytes += size
  }
}
writeFileSync(join(out, 'version.json'), JSON.stringify(versions, null, 2) + '\n')
console.log(`mediapipe: ${copied} file(s) copied (${(bytes / 1e6).toFixed(1)} MB) → public/mediapipe ${JSON.stringify(versions)}`)
