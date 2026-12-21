# Hosting the food models

**For:** whoever sets up or updates the nutrition module's model files.
**Time:** about 10 minutes, once per model version.

## How it works

The browser downloads the food models **once**, checks each file's **SHA-256**, and keeps it in its cache
(`food-models-verified-v1`). After that, photo mode works offline. A file whose hash does not match is
refused and never cached. The list of files, their URLs, hashes and sizes is
`motionforge-frontend/src/utils/nutrition/modelManifest.json`.

| Files | Size | Hosted on |
|---|---|---|
| `food_detector_yolov8n_seg.onnx`, `classifier_clip.json`, `classifier_siglip.json` | 13.8 MB | **Supabase Storage**, public bucket `food-models`, folder `v1/` (the team uploads them; steps below) |
| CLIP / SigLIP 4-bit encoders (`config.json`, `preprocessor_config.json`, `onnx/vision_model_q4.onnx`) | 63 MB each | **Hugging Face**, the public `Xenova/clip-vit-base-patch32` and `Xenova/siglip-base-patch16-224` repos, **pinned to one commit**. Nothing to upload. Too big for Supabase's free 50 MB file limit |
| onnxruntime-web `.wasm` + its JS loader (`.mjs`) + `ort.webgpu.min.mjs` (thread probe) | 22 MB + 0.4 MB | **Ships with the app** (`npm install` copies them to `public/ort/`; never bundled: a bundled loader breaks ORT's threads in production builds) |

Each user downloads about **77 MB** once: the detector, one classifier head and one encoder. WebGPU
browsers get SigLIP; the others get CLIP.

GitHub Releases can't host these files: their downloads don't send the CORS headers a browser needs.

## A. Upload the three files to Supabase Storage (once per version)

1. Get the files. On the machine that has `ml-pipeline/food`:
   - `ml-pipeline/food/data/processed/phase3/outputs/stageB_kaggle/outputs/food_detector_yolov8n_seg.onnx`
   - `ml-pipeline/food/data/processed/phase2/outputs/classifier_clip.json`
   - `ml-pipeline/food/data/processed/phase2/outputs/classifier_siglip.json`

   (Or download them from the shared Google Drive / Kaggle outputs.)
2. Open **supabase.com/dashboard** → the MotionForge project → **Storage**.
3. **New bucket**:
   - name: `food-models`
   - **Public bucket: ON** (read-only for everyone; only project admins can upload)
   - Allowed MIME types: leave empty
   - File size limit: 50 MB

   Then click **Create**.
4. Open the bucket → **Create folder** → `v1`.
5. Open `v1` → **Upload files** → choose the three files. **Keep the file names exactly as they are.**
6. Check a file opens without signing in. Paste this into a private browser window; it should download:
   `https://cubaoixepsgglicepbuc.supabase.co/storage/v1/object/public/food-models/v1/classifier_clip.json`
7. Check the hashes match the manifest. On Windows, run in PowerShell:
   ```
   Get-FileHash .\food_detector_yolov8n_seg.onnx -Algorithm SHA256
   ```
   Expected values (from `modelManifest.json`):
   - detector: `d29d1848b6be2a2ab04b5045039a994103b9e94acc6d315f44bd449bb7ed8132`
   - classifier_clip.json: `8dd181af1fd617b16f02e029d9bebf2184fa796199494c4eae6298e26dc39f73`
   - classifier_siglip.json: `cbcb4b3ee4afb1efafd8be92a81fbcb2b39cd64c770e74a85383663d2161cbc2`

   If a hash differs, you have a different model version: don't upload it under `v1/`.

Don't change or delete files in `v1/` after release. Users' browsers check them against the hashes in the
app, so a changed file is refused.

## B. Production hosting: two headers

The app sends these on every page (cross-origin isolation, for faster multi-threaded WASM):

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

`npm run dev` and `npm run preview` (both on port 5173) already do it (`vite.config.js`). On the production host, add the same
two headers for all paths, e.g. in Vercel `vercel.json` → `headers`, in Netlify `public/_headers`, or in an
nginx `add_header`. Without them the app still works, but CLIP on WASM is about 2.5× slower.

## C. Check on a clean browser

1. Open the deployed app in a **new private window**, sign in → Nutrition → Log meal → Photo.
2. Choose a food photo → **Analyse photo**. You should see "Downloading the food models once … / 77 MB",
   then the result.
3. **Reload**, then turn the network off in DevTools (Offline) and analyse again. It still works, because
   the models come from the cache.
4. If it says "failed its integrity check": a hosted file is not the one in the manifest (step A7).

## D. Publishing a new model version

1. Put the new files in `ml-pipeline/food` (same names).
2. In `motionforge-frontend/scripts/make-food-model-manifest.mjs`, set `VERSION = 'v2'`, then run
   `node scripts/make-food-model-manifest.mjs`. This writes new URLs and hashes into the manifest.
3. Upload the files to a **new folder** `v2/` (step A). Keep `v1/` until every user has updated.
4. Raise `NUTRITION.MODEL_CACHE` in `src/utils/constants.js` (`food-models-verified-v2`) so browsers
   download the new files, then commit and deploy.

## Development without the hosted files

Before the upload, run the frontend with local copies:

```
FOOD_MODELS_LOCAL=1 node scripts/copy-food-models.mjs
```

Then add `VITE_FOOD_MODEL_BASE=/models/food/` to `.env.local`. The encoders still come from Hugging Face.
