# ml-pipeline/food: data and models for the nutrition (calorie) module

This folder gets, checks and organises everything the calorie module learns from:
- nutrition tables;
- dish images for recognition;
- segmentation sets for plate detection;
- portion data;
- the team's own photos and weights.

The app itself (Phase 4) only uses the small outputs: `food_items`, the classifier JSON and
the encoder. **No photo ever leaves the browser.**

**Branch:** `feature/nutrition-module`.
**Status:** Phase 0 (data). The report is [reports/phase0_data_report.md](reports/phase0_data_report.md).

## What is committed and what is not

| Committed (small) | Never committed (`.gitignore`) |
|---|---|
| `scripts/`, `team_inputs/*.csv`, `COLLECTION_GUIDE.md` | `data/` (all images, archives, hash cache) |
| `manifest/*.csv`, `licences/*.md`, `reports/` | `nutrition_sources/**` PDFs, zips, CSVs (except `extracted_*.csv`) |

## Reproduce

Use the existing pipeline venv (Python 3.12). Install once:

```
ml-pipeline/venv/Scripts/python -m pip install requests tqdm pdfplumber icrawler imagehash kaggle gdown datasets transformers rapidocr_onnxruntime
ml-pipeline/venv/Scripts/python -m pip install torch --index-url https://download.pytorch.org/whl/cpu
```

Run from `ml-pipeline/food/`:

```
python scripts/download_all.py --list               # sizes + status, downloads nothing
python scripts/download_all.py                      # every automatable source (idempotent, resumable)
python scripts/download_all.py --allow-large khana  # a source over 5 GB (Khana streams, keeps a subset)
python scripts/verify_data.py                       # counts, corrupt, duplicates -> manifest/inventory.csv
python scripts/build_class_mapping.py               # -> manifest/class_mapping.csv, coverage.csv
python scripts/crawl_web_images.py                  # C5 -> data/crawl_incoming/<dish>/
python scripts/clean_with_clip.py                   # -> data/raw/web_images[_rejected]/<dish>/
python scripts/verify_data.py && python scripts/build_class_mapping.py   # refresh with web images
```

**Credentials** (see the manual-action list in the Phase 0 report):
- **Kaggle:** `%USERPROFILE%\.kaggle\kaggle.json`.
- **USDA API key:** only needed for API look-ups while building the table, never at runtime.
- **Nutrition5k:** needs no gsutil. The bucket is public, and the script reads it over HTTPS
  with the GCS JSON API.

## Layout

```
data/raw/<source>/        downloaded image sets (one folder per source)
data/raw/web_images/      C5 web images kept by CLIP (team checks them)
data/raw/own_photos/test/ E1 test photos, never for training
data/raw/own_weighed/     B2–B4 weighed servings, E2 weighed meals
data/crawl_incoming/      raw crawler output, before cleaning
data/processed/           hash cache, previews, later the train/val splits
nutrition_sources/        A1 Pakistan FCT, A2 IFCT, A3 USDA FDC, A6 OFF check
team_inputs/              CSV templates the team fills in + COLLECTION_GUIDE.md
manifest/                 sources.csv, inventory.csv, source_classes.csv, class_mapping.csv, coverage.csv
licences/                 one file per source: URL, date, licence wording, how we use it
reports/                  phase reports; reports/evidence/ = raw outputs behind every number
```

## Data notes (read before Phase 1)

- **Pakistan FCT 2001 is a scanned PDF** (no text layer). Extract it with OCR (RapidOCR); a
  pdfplumber / camelot pass returns nothing. Feasibility:
  [reports/evidence/pakistan_fct_ocr_test.md](reports/evidence/pakistan_fct_ocr_test.md).
- **IFCT 2017 forbids storing its data electronically "for creating a product"** without
  NIN's written permission. Until that is decided, use it as a cross-check only. See
  [licences/ifct_2017.md](licences/ifct_2017.md).
- **USDA nutrient IDs** (confirmed in each `nutrient.csv`, see
  [reports/evidence/usda_nutrient_ids.txt](reports/evidence/usda_nutrient_ids.txt)):
  - **IDs:** energy 1008 kcal, protein 1003, fat 1004, carbohydrate 1005, fiber 1079.
  - **Foundation:** 295 of 498 foods have energy only as Atwater 2047 (general) / 2048
    (specific). Rule: use 1008 if present, else 2048, else 2047, and record which one.
  - **FNDDS / Survey:** `food_nutrient.nutrient_id` holds the **legacy nutrient number** (208
    energy, 203 protein, 204 fat, 205 carbs, 291 fiber), not `nutrient.id`.
- **Food-101 / Khana are subsets.** Only the classes on our dish list are kept (disk), see
  `FOOD101_KEEP` / `KHANA_KEEP` in `download_all.py`.

## Deferred to Phase 3 (Colab)

**FoodSeg103** (D1, 1.2 GB) and **UECFoodPix Complete** (D2, 0.76 GB) are not stored on the
development laptop (decided 2026-11-22; the disk was nearly full). They are only needed to
train the plate detector, which runs on a Colab / Kaggle GPU. Download them there:

    python scripts/download_all.py --only foodseg103 uecfoodpix_complete

## Where data is processed

All data and small outputs stay **locally on D:**. Colab, with data in Google Drive, is used
only for GPU-heavy steps: Phase 2 embeddings and Phase 3 YOLO training. Before Phase 2 we
report the local disk needed and exactly which folders to upload. Warn if D: would drop below
5 GB free.
(Nutrition5k was briefly moved to C: on 2026-11-22 and is back on D:.)

## Phase 1: nutrition table

```
python scripts/usda_load.py              # USDA bulk CSVs -> data/processed/usda_foods.csv, usda_portions.csv
python scripts/pkfct_ocr.py ocr          # OCR the scanned Pakistan FCT (cached per page)
python scripts/pkfct_ocr.py parse        # -> nutrition_sources/pakistan_fct_2001/extracted_pakistan_fct.csv
python scripts/ifct_crosscheck.py        # IFCT values for comparison only (local, gitignored)
python scripts/build_food_items.py       # -> nutrition/food_items.csv + evidence/phase1_*.csv
python nutrition/seed_food_items.py      # -> nutrition/food_items_seed.sql (--apply after migration 016)
```

Hand-decided inputs live in `nutrition/`: food_specs.csv (source per food), servings.csv,
variants.csv, pkfct_traditional_dishes.csv (hand-transcribed) and pkfct_manual_corrections.csv
(spot-check). Report: [reports/phase1_nutrition_report.md](reports/phase1_nutrition_report.md).
