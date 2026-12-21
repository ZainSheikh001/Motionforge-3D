# Phase 3 report: food detector, portions, servings, recipes

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-25 · **Status:** Checkpoint 3 (Phase 4 not started)

Every number below comes from a script or a training run; the files are in [evidence/](evidence/).
Limitations are collected in [limitations.md](limitations.md).

## 1. Summary

| Item | Result |
|---|---|
| **Detector** (YOLOv8n-seg: food + coin) | Desi test (49 images, never trained on): **mask mAP50 0.92**, mAP50-95 0.72, as the browser runs it. Food count exact on 86 % of images |
| **Browser speed** (laptop, 13.3 MB ONNX) | **44 ms** per photo on WebGPU, **174 ms** on WASM |
| **Portion from food area** | Heaped plates (Nutrition5k): typical error **38 %** of the weight (median), vs 51 % for a fixed default. Single items (ECUSTFD): 10 % vs 16 % |
| **Classifier** | Both ship: WebGPU → SigLIP 4-bit, no WebGPU → CLIP 4-bit |
| **Servings** | Biryani 375 g per plate from Pakistani menus; zarda, chana masala still flagged |
| **Recipes** | 12 dishes now calculated from published recipes (incl. gulab jamun); 3 proxies left |

## 2. Where each stage ran

| Stage | Data | Platform, GPU | Epochs | Time |
|---|---|---|---|---|
| A: pre-train "food" | FoodSeg103 + UECFoodPix (13,983 train / 3,135 val) | Google Colab (free), Tesla T4 | **15 of 25** (the free GPU quota ran out). Checkpoint = epoch 14 | about 7 min / epoch |
| B: fine-tune food + coin | Roboflow "Pakistan Foods" (619 train / 108 val) | **Kaggle**, Tesla T4 (1 of 2 used) | 60 of 60 (best = epoch 53) | **11.8 min** |

- Same Ultralytics 8.3.40, settings and seed (20261123) on both platforms. Kaggle started from the Colab
  checkpoint (MD5 3d0479c4…, checked in the run log).
- Finishing Stage A (epochs 16–25) was optional (decision 2026-11-25) and was **not run**.
- Two Kaggle-only fixes, neither changes training: a NumPy 2 patch, and turning off Ultralytics' Ray
  integration (it crashed version 1 at the end of epoch 1).
- Evidence: evidence/phase3_kaggle/ (run_log.txt, metrics_phase3.json, results.csv, args.yaml),
  evidence/phase3_kaggle/stageA_colab_epochs.json.

## 3. Detector results

**Stage A (pre-training, FoodSeg103 + UECFoodPix validation, epoch 14):** mask mAP50 0.715,
mask mAP50-95 0.507 (box 0.737 / 0.559). This is a harder task (every ingredient region), so it is
not comparable with the numbers below.

**Stage B, final model:**

| | Roboflow val (108 images) | **Desi test** (49 images, never trained on) |
|---|---|---|
| Mask mAP50, as the browser runs it (square 640 px) | 0.954 | **0.918** |
| Mask mAP50-95, as the browser runs it | 0.823 | **0.715** |
| Mask mAP50 / 50-95, Kaggle (rectangular batches) | 0.960 / 0.833 | 0.994 / 0.769 |
| Mask mAP50-95, food class (Kaggle) | 0.859 | 0.842 |
| Mask mAP50-95, coin class (Kaggle) | 0.806 | 0.697 (only 4 coins) |
| **Food count exact** (conf 0.25) | **94.4 %** | **85.7 %** |
| Food count within ±1 | 98.1 % | 91.8 % |
| Predicted / true food items | 141 / 137 | 64 / 52 |

- **Two rows for mAP:** Kaggle pads images to rectangles; the browser always uses a 640×640 square. The
  ONNX export and the PyTorch weights give **identical** scores with the same padding, so the export is
  exact; the square-padding numbers are the ones that apply to the app.
- **Over-counting:** on the desi test the model finds more food regions than are annotated (64 vs 52),
  i.e. it sometimes splits one dish into two. In the app the user can merge / delete items.
- **The desi test is small and easy:** 49 internet photos, mostly one dish each (24 biryani, 8 channey,
  7 jalebi, 7 samosa, 6 qorma); only 4 contain a coin. Real mixed plates will be harder.

## 4. Export and browser speed

- ONNX, opset 12, **13.3 MB**, onnxruntime-web 1.20.1.
- Laptop (12 cores, RTX 2050), headless Chrome, 30 desi-test photos, 3 warm-ups not timed, median of
  3 rounds, preprocessing (13 ms) included (evidence/detector_browser_timing.json):

  | Backend | Detector, ms per photo (p90) | Model load (cached) |
  |---|---|---|
  | WebGPU | **44** (50) | 0.5 s |
  | WASM (multi-threaded) | **174** (211) | 0.3–0.9 s |

- **A whole photo** = detector + one classifier run per food item. For a plate with 2 items:
  WebGPU 44 + 2 × 182 (SigLIP) ≈ **0.4 s**; WASM 174 + 2 × 174 (CLIP) ≈ **0.5 s**.
- No phone was measured.

## 5. Portion size: grams from the food area

**Method** (scripts/phase3/portion_calibration.py): our detector's food mask gives the food area in cm²;
grams = area × grams-per-cm² for the food type. Errors are measured on data never used for fitting.

**Heaped / plated food: Nutrition5k** (US cafeteria plates, weighed; train 2,635 / test 507 dishes)
- Scale from the paper: camera 35.9 cm above the plate plane, 5.957×10⁻³ cm² per pixel there.
- grams per cm²: **rice-heavy 0.597**, **lentils / beans 0.497**, **mixed 0.648** (all types 0.646).

| Test set (507 dishes, median 161 g) | Food area × g/cm² | Baseline: every dish = median weight |
|---|---|---|
| Mean absolute error | **81 g** | 116 g |
| Median error, % of the weight | **38 %** | 51 % |
| Within 25 % of the true weight | **37 %** of dishes | 22 % |
| Mean kcal error | **107 kcal** | 161 kcal |

- In 33 of 507 test dishes the detector found no food (counted as 0 g, included above).

**Single items: ECUSTFD** (fruit, eggs, bread, buns with a 25.0 mm coin; 1,348 top-view photos of
143 weighed items; leave-one-item-out)

| | Food area × g/cm² | Baseline: median weight of that type |
|---|---|---|
| Mean absolute error | **12.9 g (10.1 %)** | 22.5 g (16.0 %) |

- Per type the area method wins clearly where item sizes vary (grape 7.6 % vs 83.7 %, mooncake 19 % vs
  131 %, mango 17 % vs 28 %), but for most whole fruit and eggs a fixed piece weight is about as good.
- **The coin as the scale:** the detector found the coin in 1,182 of 1,348 photos; its diameter was within
  6.4 % (median) of the annotated coin.

**What this means for Phase 4:**
- countable foods (roti, kabab, samosa, egg, fruit): **pieces × grams per piece**;
- heaped foods (rice, curry, daal): **area × g/cm² for the type**, with the coin or plate as the scale,
  plus the Small / Normal / Large tap.

## 6. Classifier: both models ship (decision 2026-11-25)

| Backend | CLIP 4-bit | SigLIP 4-bit | Shipped |
|---|---|---|---|
| WASM | 174 ms / item | 453 ms / item | **CLIP** |
| WebGPU | 59 ms / item | 181 ms / item | **SigLIP** |

Each user downloads only one model (deploy_config/recognition_models.json). Accuracy on the external
tests (top-1): SigLIP 0.789 / 0.661, CLIP 0.724 / 0.569 (izbaiman / Roboflow desi).

## 7. Servings

- **Biryani: 375 g per plate**, the median of 5 menu weights (350–500 g) from 4 Pakistani restaurants
  on foodpanda.pk. Was the USDA "1 cup" (196 g).
- Plate / bowl dishes use real (weighed) portions: rice 391 g, pulao 289 g, daals 219 g, meat curries
  412 g, aloo gobi / saag 146 g. The Pakistan Dietary Guidelines "1 plate = 100 g" is only the extra unit
  `guideline_serving`. Old vs new per dish: evidence/servings_real_portions_change.csv.
- **Still flagged (no real-portion source):** zarda, chana masala.
- **Need a check in a browser** (sites block automated reading): foodpanda menu weights, safefood
  portions, SBP coin diameters.

## 8. Recipes (evidence/recipe_method_change.csv)

| Dish | Before | kcal / 100 g before → now | Method |
|---|---|---|---|
| Gulab jamun | missing | — → **322** | fried + soaked, 3 recipes |
| Daal chana / daal mash | PK FCT daal masoor | 96 → 119 / 127 | recipes + moisture of the analysed daal |
| Aloo gobi | USDA vegetable curry | 86 → 88 | recipes + USDA curry moisture |
| Saag | USDA channa saag | 89 → 71 | recipes + USDA cooked greens moisture |
| Chicken karahi / qorma | PK FCT chicken curry | 162 → 206 / 250 | recipes + moisture of the analysed curry |
| Nihari | USDA beef curry | 113 → 170 | recipes + PK FCT alu gosht moisture |
| Chana chaat | cooked chickpeas | 206 → 94 | sum of ingredients |
| Tea / lassi / salad | USDA / PK FCT single foods | 51 / 43 / 21 → 79 / 76 / 21 | sum of ingredients |

- All recipes pass the energy check (within 3 %; salads 10 %). Chana chaat is below the screening range
  for snacks and is left flagged.
- **Still proxies:** paya, chapli kabab, seekh kabab (no published edible share / cooking loss).

## 9. Not measured / not done

- **No real-user test:** no own meal photos, no weighed desi plates. Portion error on desi meals is unknown.
- grams-per-cm² comes from US cafeteria food; only 26 rice-heavy and 18 lentil dishes were in the
  Nutrition5k training split.
- About 179 of the Roboflow training images are ECUSTFD copies, so the ECUSTFD masks are somewhat
  optimistic.
- Phase 4 (app, database migration, daily targets, Journey page, Adaptive Coach) has **not** been started.

## What I need from you

1. **Approve Checkpoint 3** (or tell me what to change).
2. *(Optional)* Check the blocked-site numbers in a browser: foodpanda biryani weights, safefood
   portions, SBP coin diameters.
