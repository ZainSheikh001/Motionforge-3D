# Checkpoint 4b: fixes after the Checkpoint 4 review

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-26 · **Plan for the last phase:**
[phase5_plan.md](phase5_plan.md) (not built)

## 1. Summary

| Fix | Result |
|---|---|
| **1. Plate scale** | The plate is found in **84.8 %** of Nutrition5k test dishes. Portion error drops from 115.5 g (typical serving) to **97.0 g** with the 26 cm default, and to 91.7 g with the right plate size |
| **2. Model hosting** | A manifest of URL + SHA-256 + size; our files are in Supabase Storage (`food-models/v1`, uploaded 2026-11-26), the encoders come from Hugging Face pinned to a commit; download once, verify, cache. Tested on clean browser profiles against the real hosts |
| **3. Biryani or Pulao?** | A one-tap question when those two are the top pair and close (gap < 0.40); the choice goes to `nutrition_feedback` |
| **4. Edit a saved meal** | Dish, grams, size, pieces, oil, add / remove foods; offline edits go through the outbox, so totals update at once and sync once |
| **5. Data export** | Meals are included (small change, 1 new test) |
| **6. Cross-origin isolation** | On. **No page broke** (including the live MediaPipe workout); CLIP on WASM is **2.5× faster** |
| **Tests** | Frontend 266/266, nutrition 35/35, backend 306/306 (idle re-run), QA 439/443 (the same 4 failures as before these changes); `.env` not in Git |

## 2. Plate scale (`src/utils/nutrition/plateDetect.js`)

Classical CV, no model, about 320 px greyscale, in the browser:

1. **Region method (first):**
   - grow the plate from just outside the food over smooth pixels of similar brightness;
   - reject leaks (more than 85 % of the frame, or more than 25 % of the outline on the frame edge) and rings
     that are just the food's outline;
   - measure the size across: an outline that fits an ellipse is **round** (major axis, tilt = b / a);
     otherwise **square** (narrowest width = the side a user measures).
2. **Rim method (fallback):** rays from the food's centre to the strongest radial edge, then a RANSAC circle,
   then an ellipse fit (Halir–Flusser).
3. **Scale = plate size from settings (default 26 cm) ÷ size across.** Food area ÷ tilt × grams per cm².
4. **No plate found → the typical serving,** with `portion_source = default_serving`.
   - The photo note says "no plate found: typical servings used".
   - A coin (if set and found) still wins over the plate.

**Evaluation on Nutrition5k** (overhead, the app's own JS code on our detector's masks; the scale is known
from the paper, 0.0772 cm / px; evidence/phase4b_plate_scale.json):

| | Train (2,755) | Test (507) |
|---|---|---|
| Plate found | 84.1 % | **84.8 %** (418 square plates, 12 round incl. bowls) |
| Measured plate size (median) | 34.2 cm | 32–36 cm for most dishes (Nutrition5k uses large square plates) |
| Scale error with the 26 cm default / with the right size | | 23.8 % / **3.6 %** |

| Test, all 507 dishes | Mean error | Median error | Within 25 % | Mean kcal error |
|---|---|---|---|---|
| Typical serving (what Checkpoint 4 did) | 115.5 g | 50.4 % | 21.9 % | 158.9 kcal |
| **Plate, 26 cm default** | **97.0 g** | **44.1 %** | **24.9 %** | **125.3 kcal** |
| Plate, right plate size | 91.7 g | 42.1 % | 33.3 % | 134.2 kcal |
| True scale (the best case, like a perfect coin) | 79.4 g | 37.0 % | 35.9 % | 105.8 kcal |

- **The first, ring-only version failed here:** found 29 % with ~43 cm rings. Nutrition5k's square plates
  have no round rim. That's why the region method exists.
- **The thresholds were fixed before the run, not tuned on test;** train and test agree.
- The 26 cm default has a lower kcal error than the right size. That's chance (it underestimates grams,
  which offsets errors elsewhere); grams and within-25 % favour the right size.
- **What the user should do:** enter the real size of the plate they eat from (Food log → Portions).

## 3. Model hosting

| Files | Host | Users download |
|---|---|---|
| Detector + classifier heads (13.8 MB) | **Supabase Storage**, public bucket `food-models/v1/` | 13.6 MB (detector + 1 head) |
| SigLIP or CLIP 4-bit encoder (63 MB each) | **Hugging Face**, Xenova repos **pinned to a commit** (too big for Supabase free's 50 MB file limit) | 63 MB |
| onnxruntime-web .wasm | Ships with the app (`public/ort/`, copied from node_modules) | 22 MB |

- `src/utils/nutrition/modelManifest.json` holds the URL, SHA-256 and size of every file;
  `scripts/make-food-model-manifest.mjs` regenerates it for a new version.
- **The loader:**
  - downloads with a progress bar (the real total from the manifest);
  - checks size + SHA-256, refusing a wrong file and never caching it;
  - keeps verified files in the Cache API (`food-models-verified-v1`);
  - Transformers.js reads the same cache.
- **GitHub Releases don't work** (no CORS on downloads).

**Clean browser profile test** (fresh profiles; our files from a stand-in host on another origin with CORS,
encoders from the real Hugging Face):

| Test | Result |
|---|---|
| Clean profile, first use | Downloaded 84 MB (2 requests to our host, 6 to Hugging Face); 5 files verified and cached; photo analysed |
| Same profile, both hosts blocked | 0 host requests; works from the verified cache |
| Clean profile, a tampered detector | **Refused:** "SHA-256 mismatch …", nothing cached |

- **The upload was done by the user** (2026-11-26) through the Supabase dashboard; signing a service token
  myself had been blocked by the permission system. The steps are in `docs/food-model-hosting.md`.
- **Checks after the upload:**
  - all 3 files download without a login, with CORS, and with **matching SHA-256**;
  - **clean profile with the real hosts:** 84 MB downloaded (2 files from Supabase, 6 from Hugging Face),
    5 files verified and cached, photo analysed with the plate found;
  - with both hosts blocked afterwards, it still works from the cache.

## 4. Biryani or Pulao?

- **Rule:** if the top two are chicken biryani and pulao (either order) and their gap is < 0.40, the item
  card shows "Biryani or Pulao?" with two one-tap buttons instead of silently picking one.
- **Effect on the desi test** (reported, not tuned): SigLIP named 5 biryani regions "pulao"; the question
  covers 3 of them (CLIP: 2 of 4). The rest still have the normal top-3 choice.
- **In the app:** SigLIP said pulao, 51 % sure → question → tap "Chicken biryani".
  `nutrition_feedback` stored predicted `pulao`, top-3 [pulao, chicken_biryani, plain_rice], chosen
  `chicken_biryani`, confidence 0.509.

## 5. Edit a saved meal

- **Food log → pencil on a meal:** change the dish, grams, Small / Normal / Large, pieces, oil; add foods by
  typing; remove items. Saved with `PUT /meals/{id}`.
- **Offline:**
  - the edit waits in the outbox (several edits of one meal collapse into the latest);
  - the day shows it at once, marked "syncing";
  - it is sent once when back online;
  - editing a meal that hasn't synced yet just updates the queued meal.
- **Bug found and fixed:** offline, the food log showed no meals at all (only the server had them). Each day
  is now kept on the device, and offline shows "your last synced meals + this device's changes".
- **In the app:**
  - an online edit (Large + chai) gave ≈ 1501 kcal for the day;
  - an offline edit (removing the chai) showed ≈ 1312 kcal and "syncing";
  - after reconnecting, the server had it once and the outbox was empty.

## 6. Data export

`GET /users/me/export` now includes `meals` (oldest first, the same shape as `GET /meals`, only the caller's
own). A 6-line change in `app/users/export.py` plus 1 test. The existing export tests still pass.

## 7. Cross-origin isolation

- **Headers:** `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`, in
  `vite.config.js` (dev + preview).
- **Checked in Chrome with Chrome's fake camera:** landing, login, dashboard, workout setup,
  **live workout** (camera on, MediaPipe running), analytics, gamification, nutrition, log meal. All isolated,
  0 failed requests, 0 console errors, fonts loaded.
- **Speed, CLIP on WASM** (same server, alternating, 3 rounds each):
  - one-dish photo 2.74–2.77 s → **1.09–1.11 s**;
  - samosa photo 7.98–8.32 s → **3.13–3.19 s**.
- **The production host must send the same 2 headers** (hosting doc). Without them the app works, only
  slower.

## 8. Tests

| Suite | Result |
|---|---|
| Frontend `npm test` | **266 / 266** (nutrition 35: + plate detection on round / tilted / cut / square plates and no plate, plate scale, coin over plate, biryani / pulao, model store hash check, offline edits) |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures exist without these changes (QA D-4) |
| Backend `pytest` | **306 / 306** on an idle re-run (incl. the new export test). In the first run, one gamification daily-cap test failed when the suite took 2.5 h under heavy load (a day boundary); it passes alone and in the idle re-run |
| Build | OK |

## 9. Limitations added

- **Plate size is a user setting** (default 26 cm). The wrong size gives a proportionally wrong area: with
  26 cm on Nutrition5k's 34 cm plates, the scale error was 24 %.
- **Bowls are measured as plates.** A curry bowl's rim with a 26 cm "plate" size over-estimates its portion.
  A separate bowl size is a possible next step.
- **Nutrition5k has square US cafeteria plates;** Pakistani home plates are mostly round. The round path
  works on synthetic and real tilted plates, but has few real round examples in this evaluation (12).
- **Photo mode depends on the model hosts** (Supabase + Hugging Face) for the first download only.
