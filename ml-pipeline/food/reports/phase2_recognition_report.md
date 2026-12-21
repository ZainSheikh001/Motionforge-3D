# Phase 2 report: food recognition (CLIP / SigLIP + linear classifier)

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-23 · **Status:** 🛑 Checkpoint 2

> **All accuracy numbers here are validation (internet images, optimistic).** The validation
> set comes from the same public / web sources as training, so these numbers are much higher
> than real use will be. **The real result is the E1 test on our own meal photos**, which
> doesn't exist yet (0 photos in `own_photos/test/`). The targets (top-1 ≥ 80%,
> top-3 ≥ 93%, every class F1 ≥ 0.6) are judged **on E1 only**. Re-run any time:
> `python scripts/phase2/evaluate.py --set e1`.

## 1. What ran

**Colab (T4, 2026-11-22)**, log in [evidence/phase2_colab/run_log.txt](evidence/phase2_colab/run_log.txt):

| Step | Result | Time |
|---|---|---|
| Our images | 20,215 (after duplicate removal, evidence/phase2_dedup.json) | — |
| FoodSight-100 (CC BY 4.0), dish-list classes | 11,000 mapped, **9,020 duplicates of our images** (it is largely Khana), 166 duplicates within it, **663 added** (tea 478, pakora 185) | 9 min |
| Embeddings, **all 20,878 images** | CLIP ViT-B/32 (512-d) / SigLIP base/16 (768-d) | 122 s / 150 s |
| Linear classifier + nearest class mean | 21 classes, 15,203 train / 2,680 val | 121 s |
| EfficientNet-B0 baseline | The session stopped during epoch 12 of 12. The checkpoint is the best of epochs 1–11 (epoch 11) | 21 min |

**Locally:**
- **Quick retrain** from the saved embeddings (`retrain_classifier.py`) reproduces Colab:
  CLIP identical, SigLIP 0.968 vs 0.969 (scikit-learn 1.9 vs 1.6 picks C = 10 vs 3).
- **Deployed-path evaluation** (`evaluate.py`): the Transformers.js ONNX files with the same
  preprocessing, asserted equal to the browser config.

## 2. Which classes are in the classifier now

**21 of 40.** No web-image dish is signed off yet (`CHECKED.txt` doesn't exist), so the
classifier uses public images only.

**In:**
- aloo_gobi, burger, chana_chaat (+ chana masala), chicken_biryani, fries, grilled_chicken,
  gulab_jamun, kheer, lassi, naan, omelette, pakora, paratha, pizza, roti, saag (+ palak paneer),
  salad, samosa, sandwich, seekh_kabab;
- **tea**, which came in through FoodSight-100.

**Waiting for the team's web-image check (19):**
- apple, banana, boiled_egg, chapli_kabab, chicken_karahi, daal_chana, daal_mash, fried_egg,
  haleem, halwa_puri, mango, nihari, paya, peshawari_kahwa, plain_rice, pulao, qorma, sajji,
  yogurt_raita.
- Their embeddings are already computed. Signing them off in `CHECKED.txt` and running
  `retrain_classifier.py` (about 2 min, no GPU) adds them.

**Few-shot curve:** not measurable yet. All 9 Pakistani-only dishes are among the unchecked
web dishes; it runs automatically in the retrain once they are signed off.

## 3. Results: validation (internet images, optimistic), 2,680 images, 21 classes

| Model | Runs as | Size | Top-1 | Top-3 | Macro F1 | Group top-1 | Laptop CPU / photo* |
|---|---|---|---|---|---|---|---|
| CLIP ViT-B/32 + logistic regression | fp32 (PyTorch) | — | 0.940 | 0.992 | 0.940 | 0.960 | — |
| CLIP, **browser 8-bit** | ONNX `quantized` | 89.1 MB | 0.913 | 0.988 | 0.904 | 0.944 | 26 ms |
| CLIP, **browser 4-bit** | ONNX `q4` | 63.6 MB | 0.924 | 0.990 | 0.927 | 0.947 | 29 ms |
| SigLIP base/16 + logistic regression | fp32 (PyTorch) | — | 0.968 | 0.994 | 0.968 | 0.981 | — |
| SigLIP, **browser 8-bit** | ONNX `quantized` | 99.5 MB | 0.963 | 0.995 | 0.963 | 0.976 | 102 ms |
| **SigLIP, browser 4-bit** | ONNX `q4` | **63.3 MB** | **0.965** | 0.993 | **0.965** | **0.980** | 129 ms |
| CLIP + nearest class mean | fp32 | — | 0.880 | — | — | — | — |
| SigLIP + nearest class mean | fp32 | — | 0.950 | — | — | — | — |
| EfficientNet-B0, fine-tuned (baseline) | PyTorch fp32 | 16 MB | 0.940 | 0.989 | 0.936 | — | — |

\* onnxruntime on this laptop's CPU, not in the browser. Real browser and phone timings come
from `browser_bench/` (pending, section 6).

**Observations:**
- **SigLIP beats CLIP** by 2.5–4 points everywhere, and it is the only encoder that keeps its
  accuracy after quantisation: it loses 0.3–0.5 points, while CLIP loses 1.6–2.7.
- **The 4-bit files are better and smaller than the 8-bit ones.** The 8-bit export also
  quantises activations; 4-bit compresses only the weights.
- **Linear probe beats fine-tuning here:** SigLIP + logistic regression beats the fine-tuned
  EfficientNet-B0 (0.968 vs 0.940), and it retrains in seconds when dishes are added.

## 4. Weak classes and confusions (SigLIP 4-bit)

- **No class is below F1 0.6 on validation.** The lowest are paratha 0.905, naan 0.930,
  roti 0.939, seekh kabab 0.939, chana chaat 0.947 and grilled chicken 0.947.
- **Most confused (true → predicted):**

  | Pair | Count |
  |---|---|
  | paratha → naan | 8 |
  | roti → paratha | 5 |
  | naan → paratha | 5 |
  | paratha → roti | 4 |
  | aloo gobi → chana chaat | 4 |
  | roti → naan | 4 |
  | aloo gobi → paratha | 3 |

- **Flat breads are the main error.** All three are in the **bread** group, so the group
  accuracy (0.980) is higher. This is exactly the case for the "same group → show that group's
  top-3" rule.
- **grilled_chicken has only 10 validation images** (71 public images in total), so its F1 is
  noisy.
- **CLIP** is weakest on aloo gobi 0.851, naan 0.859 and paratha 0.859.
- **EfficientNet** is weakest on grilled chicken 0.857 and samosa 0.900.

**Accuracy by image source** (SigLIP 4-bit): Food-101 0.980 (650), FoodSight 0.980 (100),
Kaggle Indian Food 1.000 (33), izbaiman 0.909 (22), **Khana 0.959 (1,875)**.

## 5. izbaiman ~69% F1 notebook: not a like-for-like comparison

The public notebook scored about 69% test F1 on **all 211 izbaiman classes**: mixed
Desi / Indian sweets / Arab / Western, with near-duplicate labels such as "Butter_Chicken" vs
"butter_chicken", and the notebook's own split.

Ours differs in every way that matters:
- 21 classes instead of 211;
- duplicate labels merged;
- 4,002 izbaiman images were copies of the Kaggle Indian set and were removed;
- only 22 izbaiman-sourced validation images remain (0.909 top-1).

These numbers must **not** be compared as "69% vs 96%". Both are in-distribution validation
on different tasks.

## 6. Browser encoder: recommendation

| | CLIP ViT-B/32 4-bit | **SigLIP base/16 4-bit** |
|---|---|---|
| Download (cached by the PWA after the first time) | 63.6 MB | **63.3 MB** |
| Val top-1 / macro F1 (deployed file) | 0.924 / 0.927 | **0.965 / 0.965** |
| Laptop CPU per photo (onnxruntime) | **29 ms** | 129 ms |

**Recommendation: SigLIP base/16, 4-bit (`Xenova/siglip-base-patch16-224`, `onnx/vision_model_q4.onnx`).**
- It is the same download size as CLIP 4-bit but about 4 points more accurate, and it is the
  most robust to quantisation.
- It costs about 4× CLIP's compute: 196 image patches vs 49.
- Meal logging is one photo (plus a few crops in Phase 3), not real-time video. So about
  0.5–1 s per crop on a phone would be acceptable, but **this must be measured on a phone**
  with `browser_bench/`.
- **Fallback:** if a mid-range phone takes more than about 2 s per crop, use **CLIP 4-bit**
  (same download, about 4× faster, about 4 points lower).

**Classifier JSON:** `classifier_siglip.json`, 168 KB (W = 21 × 768 + b). It grows to about
320 KB at 40 classes.

## 7. What's still open

| Item | Status | Owner |
|---|---|---|
| **E1 test (the real result)** | 0 photos | Team takes photos → `evaluate.py --set e1` |
| Web-image sign-off (19 classes, few-shot curve) | `CHECKED.txt` missing | Team → `retrain_classifier.py` |
| Browser timings, laptop + phone | `browser_bench/` ready | You (5 min per device) |
| EfficientNet epoch 12 | Session stopped | Not needed: it is only a baseline, and epoch 11 is the best so far |
| Exporting the chosen encoder + classifier into the app | Phase 4 | — |

## Evidence

| File | Contents |
|---|---|
| `evidence/phase2_colab/` | run_log.txt, metrics_val_linear_colab.json, metrics_val_effnet.json, foodsight_stats.json |
| `evidence/phase2_val_linear.json` | Local retrain summary |
| `evidence/phase2_val_{clip,siglip}_{quantized,q4}.json` | Deployed path: per-class F1, confusion matrix, predictions |
| `evidence/phase2_val_effnet.json` | EfficientNet on the same images |
| `evidence/phase2_dedup.json`, `phase2_neardup_threshold.md` | Dataset and duplicates |
