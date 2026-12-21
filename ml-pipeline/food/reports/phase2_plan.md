# Phase 2 plan: disk, Google Drive upload, Colab notebook

**Status:** for approval. **No training starts before you approve.** · 2026-11-22

## 1. Dataset (measured, not estimated)

| | |
|---|---|
| Image classes | **40** (dish_list.csv; gulab jamun is a class even though it has no nutrition row yet) |
| Approved recognition merges | Khana / Indian Food **palak paneer → saag**, **chana masala → chana_chaat** (separate foods in food_items, both shown in the top-3) |
| Usable unique images (C1–C4 + C5 web) | **59,914** |
| After the cap (≤ 800 train + ≤ 141 val per class) | **19,388** |
| Classes under 100 images (web-only) | fried egg 57, daal mash 65, boiled egg 65, grilled chicken 71, apple 71, banana 73, sajji 89, mango 91, paya 97, qorma 99 |
| Size after resizing to 384 px, JPEG q90 | **34.2 KB per image** (300-image sample) → **0.63 GB** |
| FoodSight-100 (CC BY 4.0), dish-list classes only | Added **on Colab** (chai, pakora, seekh kebab, burger, samosa…). De-duplicated against our hashes before use |

**Split rules:**
- Stratified 85 / 15 train / val, seed fixed.
- Exact and near duplicates (SHA-1 / pHash clusters) are kept in **one** split.
- Class weights in the loss **and** the 800-image cap.
- **Test = E1 only** (team photos), never used for training.

**Web images (C5):** the split uses only dishes the team has signed off in
`web_images/CHECKED.txt`. Unchecked web dishes are left out and added when signed. Rebuilding
the zip takes a few minutes.

## 2. Local disk (D:, 20 GB free now)

| Item | Size | Where |
|---|---|---|
| `data/processed/phase2/` (resized train / val images + split.csv) | 0.63 GB | D: |
| `phase2_upload/phase2_dataset.zip` (stored, no recompression; deleted after upload if you like) | 0.63 GB | D: |
| E1 test photos (about 100 phone photos) + 384 px copies | ≈ 0.35 GB | D: (stays local) |
| Embeddings downloaded back from Drive (train / val, both encoders) | ≈ 0.15 GB | D: |
| Model caches: CLIP ViT-B/32 (already on C:, 0.6 GB) + SigLIP base (≈ 0.8 GB). **New downloads go to D:** (`HF_HOME`) | ≈ 0.8 GB | D: |
| Quantised ONNX encoders for the browser + EfficientNet checkpoint | ≈ 0.4 GB | D: |
| **Total new on D:** | **≈ 3.0 GB** | **D: stays at ≈ 17 GB free (> 5 GB ✓)** |

C: is unchanged (6.9 GB free); nothing new is written there.

## 3. Google Drive upload: exact folders

**Create `MyDrive/motionforge_food/` and upload:**

```
motionforge_food/
  phase2_dataset.zip          0.63 GB  from ml-pipeline/food/phase2_upload/   (train/ val/ <class>/*.jpg)
  split.csv                   ~2 MB    file, class, split, source, sha1, phash
  classes.json                ~10 KB   class -> group -> food_items ids (top-3 merge rule)
  public_hashes.csv           13 MB    SHA-1 + pHash of all our images (FoodSight de-dup)
  phase2_recognition.ipynb    notebook (from ml-pipeline/food/notebooks/)
  outputs/                    empty; the notebook writes here
```

**Total upload ≈ 0.65 GB.** The notebook writes back about 0.5 GB to `outputs/`:
- embeddings (`.npz`);
- classifier JSON;
- metrics;
- EfficientNet checkpoint;
- logs.

**Needed:** about 1.2 GB of free Drive space.

**Not uploaded:**
- **E1 test photos** (the team's own meals; privacy). Evaluation on E1 runs **locally**
  (section 4, step 8).
- raw datasets, rejected web images, nutrition sources;
- Nutrition5k, ECUSTFD, FoodSeg103 and UECFoodPix (Phase 3).

**Credentials on Colab:** the new Kaggle token goes in **Colab Secrets** (`KAGGLE_API_TOKEN`),
never in the notebook or on Drive. It is only needed for FoodSight-100.

## 4. Colab notebook plan (`phase2_recognition.ipynb`, free T4 GPU)

| Step | What | GPU time |
|---|---|---|
| 0 | Mount Drive, check the GPU, pin package versions, fix seeds, read Kaggle token from Secrets | — |
| 1 | Unzip the dataset to the VM disk (fast, not Drive) | 1 min |
| 2 | **FoodSight-100:** download to the VM (6.5 GB, VM only); keep dish-list classes; resize to 384 px; drop duplicates vs `public_hashes.csv` and within itself; add to train / val with the same rules; record attribution | ≈ 10 min |
| 3 | **Embeddings:** CLIP `openai/clip-vit-base-patch32` (512-d) and SigLIP `google/siglip-base-patch16-224` (768-d), L2-normalised, cached to `outputs/emb_*.npz` | ≈ 5 min each |
| 4 | **Linear classifier:** logistic regression (multinomial, `class_weight=balanced`), C tuned on val over {0.1, 0.3, 1, 3, 10, 30}; plus **nearest class mean** | CPU, minutes |
| 5 | **Few-shot curve:** the 9 Pakistani-only dishes with 5 / 10 / 20 / 50 training images (5 random draws each), other classes full | CPU, minutes |
| 6 | **Baseline:** EfficientNet-B0 (torchvision, ImageNet weights) fine-tuned on the same splits, weighted loss, 224 px, about 12 epochs, best epoch by val | ≈ 30 min |
| 7 | **Export:** for each encoder, `W`, `b`, classes, groups and preprocessing → `classifier_<enc>.json`; val metrics → `metrics_val.json` | — |

Total: **about 1–1.5 h of T4 time**, fits one free session.

**Locally, after downloading `outputs/`:**

| Step | What |
|---|---|
| 8 | **E1 evaluation (the real test)**, on the *deployed path*: the browser's quantised ONNX encoder (Transformers.js-format) run with onnxruntime, then the JSON classifier. Report top-1 / top-3, per-class F1, confusion matrix, group accuracy, and CLIP vs SigLIP vs EfficientNet. Plus the izbaiman ~69% F1 comparison on its overlapping classes, with the setup differences stated |
| 9 | **Browser measurements:** model size, first-load time, time per photo on a laptop and a phone (a small test page in Phase 2, reused in Phase 4) |

**Validation (85/15) scores are in-distribution and are reported as such.** The targets
(top-1 ≥ 80%, top-3 ≥ 93%, every class F1 ≥ 0.6) are judged **on E1 only**.

## 5. What I need from you

1. **Approve the plan** (dataset rules, encoders, local / Drive split).
2. **Confirm about 1.2 GB of free Google Drive space.** You upload the files in section 3 (I
   prepare them locally); or say if you'd rather I use a different upload route.
3. **Web-image sign-off:** which dishes are checked (`CHECKED.txt`); I build the zip from
   those.
4. **E1 photos:** step 8 needs at least part of them. If none exist yet, Phase 2 stops after
   step 7 with validation-only numbers, clearly labelled.

---

## As built (2026-11-22, after plan approval)

**Changes you asked for:**
- **All images get embeddings** (web images checked or not).
- **Quick retrain:** `scripts/phase2/retrain_classifier.py` re-reads the saved embeddings plus
  `CHECKED.txt`. Web images count only for signed-off dishes and only if the file still
  exists.
- **Near-duplicates:** pHash, threshold **4** (chosen by a visual check; evidence/phase2_neardup_threshold.md).

**Dataset (evidence/phase2_dedup.json):**

| | Images |
|---|---|
| Candidates | 63,480 |
| **Removed duplicates** | **5,685** |
| Exact duplicates | 747 same source + 371 cross-source |
| Near duplicates | 4,297 same source + 220 cross-source |
| Label conflicts (24 groups) | 50 |
| **Selected** | **20,215** (2,987 web) |

**Upload (`phase2_upload/`, 781 MB):**

| File | Size |
|---|---|
| phase2_dataset.zip | 773 MB |
| split.csv | 3.1 MB |
| public_hashes.csv | 5.3 MB |
| classes.json | 4 KB |
| phase2_lib.py | 12 KB |
| phase2_recognition.ipynb | 20 KB |

**Kaggle on Colab:** the notebook accepts `KAGGLE_API_TOKEN` (already set and tested) or
`KAGGLE_USERNAME` + `KAGGLE_KEY`.

**Browser encoder downloads** (Transformers.js ONNX, from the Hugging Face API):

| Encoder | 8-bit (default) | 4-bit | 4-bit + fp16 | fp32 |
|---|---|---|---|---|
| CLIP ViT-B/32 (`Xenova/clip-vit-base-patch32`) | **89.1 MB** | 63.6 MB | 53.3 MB | 351.7 MB |
| SigLIP base/16 (`Xenova/siglip-base-patch16-224`) | **99.5 MB** | 63.3 MB | 54.6 MB | 371.8 MB |

**Local scripts:**
- `evaluate.py --set e1|val`: the deployed path (same ONNX file + same preprocessing,
  asserted against the browser config).
- `browser_bench/index.html`: load time and time per photo on a laptop and a phone.
