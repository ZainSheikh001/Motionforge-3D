# Phase 3 plan: food detector, size reference, portions (for approval before training)

**Date:** 2026-11-23 · **No training before approval.**

## 1. Detector

| | |
|---|---|
| Model | **YOLOv8n-seg** (Ultralytics, COCO-pretrained). Small enough for the browser: ≈ 3.4 M parameters, ≈ 13 MB ONNX. **Licence AGPL-3.0** (licences/models.md) |
| Classes | **0 = food** (class-agnostic; the SigLIP / CLIP classifier names each crop), **1 = reference** (coin) |
| Stage A: pre-train, food only | **FoodSeg103** (≈ 7k images, 103 ingredient masks → one "food" mask per connected region) + **UECFoodPix Complete** (≈ 10k images, per-pixel dish masks → connected regions). Both are **downloaded and converted on Colab**, never on the laptop. **Khana: not used.** Its download has no masks (Phase 0 finding), so "Khana masks" from the original plan aren't available |
| Stage B: fine-tune, food + reference | Roboflow "Pakistan Foods": 619 train / 108 val images (after duplicate removal) |
| Desi test set (never trained on) | **49 images**: 24 biryani, 8 channey, 7 jalebi, 7 samosa, 6 qourma annotations (4 coins). No image is a duplicate of any other dataset. **Roti is not testable:** all its Roboflow images are copies of Khana / Kaggle chapati photos |
| Metrics | Mask mAP50 and mAP50-95 (Roboflow val, and the desi test set **separately**), box mAP, **food-count accuracy** (predicted food instances = annotated count, per image, conf 0.25) |
| Export | ONNX (opset 12, 640 px) for onnxruntime-web; size and laptop CPU time measured locally |

**Colab time (T4):**

| Stage | Time |
|---|---|
| Convert FoodSeg103 + UECFoodPix | ≈ 15 min |
| Stage A, 25 epochs at 640 | ≈ 1.5–2 h |
| Stage B, 60 epochs | ≈ 15 min |
| Evaluation + export | ≈ 5 min |
| **Total** | **≈ 2–2.5 h**. Stage A saves a checkpoint after every epoch, so a disconnect resumes where it stopped |

## 2. Disk and upload

| Where | What | Size |
|---|---|---|
| D: (local, new) | `data/processed/phase3/roboflow_yolo/` (done) + `phase3_upload/` zip | 73 MB + 75 MB |
| D: (after training) | Downloaded outputs: weights, ONNX, metrics | ≈ 60 MB |
| **D: free afterwards** | 19 GB now → **≈ 18.8 GB** (well above 5 GB) | |

**Google Drive:** upload **≈ 80 MB** to `MyDrive/motionforge_food/phase3/`:
- `roboflow_yolo.zip`
- `phase3_detector.ipynb`
- `phase3_lib.py`

The notebook downloads FoodSeg103 (Hugging Face) and UECFoodPix (official tar) straight onto the Colab VM. Drive needs about 0.15 GB for the outputs (`best.pt` ×2, ONNX, metrics, sample predictions). **About 0.25 GB of Drive in total.**

## 3. Size reference and portions (browser, after the detector)

**Scale (cm per pixel), first match wins:**
1. **Coin** (class 1), only when the user has picked their coin: its mask's equivalent diameter = the coin diameter.
   - **Roboflow coins (checked 2026-11-24):** 179 of 334 coin images are ECUSTFD copies (1-yuan coin, 25.0 mm, documented). The other 155 show Pakistani coins of several kinds. Calibration uses the ECUSTFD images at 25.0 mm.
   - **In the app:** the user picks their Pakistani coin. Diameters are from the State Bank of Pakistan (nutrition/reference_coins.csv; still to be confirmed in a browser). **The default is plate only.**
2. **Plate:** user plate diameter (default **26 cm**, editable in settings). The plate rim is found by fitting an ellipse to the plate edge around the detected food. If no plate is found → 3.
3. **No reference:** the food's **default serving** (servings.csv, published sources).

**Grams:**
- **Countable foods** (roti, kabab, samosa, egg, fruit): pieces × grams per piece.
- **Heaped foods** (rice / curry / daal): food area (cm²) × **grams per cm²** for that type.

**Calibration (grams per cm², by type):**
- **Nutrition5k overhead** (dish weight known; type from its ingredient list: rice-heavy, curry / saucy, lentil): the food area comes from **our detector's masks**, and cm per pixel from the depth camera. The depth intrinsics aren't published; I'll use the RealSense nominal value and state it as an assumption.
- **ECUSTFD** (coin = 25 mm, weight and volume in density.xls): its foods are fruit / bread / buns, so it calibrates **countable** shapes, not curries.

**Portion error:**
- **Measurable:** mean absolute error in grams and kcal on held-out Nutrition5k and ECUSTFD images.
- **Not measurable on desi meals:** we have no weighed desi plates; this is stated in limitations.md.

**UI (Phase 4):**
- A one-tap **Small / Normal / Large** (0.7× / 1× / 1.4×) on every photo item.
- The plate size in settings.

## 4. Classifier shipped with the detector (decision 2026-11-25)

**Both models ship; the browser picks one at first load:**
- **WebGPU available → SigLIP base/16 4-bit** (181.9 ms per item).
- **No WebGPU (WASM) → CLIP ViT-B/32 4-bit** (174.4 ms per item).
- Each user downloads only the chosen model, which is cached as before. Config:
  deploy_config/recognition_models.json.
- **History:** on 2026-11-24 the rule was "SigLIP only if ≤ 1.5× slower", so CLIP alone was chosen.
  On 2026-11-25 that rule was judged too strict: 181 ms per item on WebGPU is fast enough for users.

  | Backend | CLIP 4-bit, ms / item | SigLIP 4-bit, ms / item | SigLIP ÷ CLIP | Shipped |
  |---|---|---|---|---|
  | WASM | 174 | 453 | 2.6× | CLIP |
  | WebGPU | 59 | 181 | 3.1× | SigLIP |

  30 identical crops after 3 warm-ups, headless Chrome on the laptop (evidence/browser_encoder_timing.json).

SigLIP was more accurate on validation and on both external tests:

| Test | SigLIP 4-bit | CLIP 4-bit |
|---|---|---|
| izbaiman top-1 | 0.789 | 0.724 |
| Roboflow desi top-1 | 0.661 | 0.569 |
| Roboflow desi group top-1 | 0.945 | 0.862 |

So WebGPU users get the more accurate model; WASM users get the faster one.

## What I need from you

1. **Approval of this plan.**
2. **About 0.25 GB of Google Drive.**
3. *(Optional)* **Which coin is in the Roboflow photos** (e.g. Rs 5 = 18.5 mm?). If unknown, the app asks the user.
