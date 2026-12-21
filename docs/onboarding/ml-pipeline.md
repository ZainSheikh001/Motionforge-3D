# ml-pipeline: what every folder and file does

Written 2026-12-05 from each script's own header + `fitness7/README.md`, `food/README.md`, `archive/README.md`.
Local onboarding file (excluded from Git). The app never runs any of this: it only ships the small OUTPUTS.

## 0. The one thing to remember

| Pipeline output | Lands in the app as | Status |
|---|---|---|
| `fitness7/train_classifier_unified.py` | `motionforge-frontend/src/utils/exerciseClassifierModel.json` | ENGINE, FROZEN: never re-train / overwrite |
| `fitness7/train_form_rules.py` → `form_rules.json` | thresholds copied by hand into `utils/constants.js` | ENGINE, FROZEN |
| `fitness7/derive_specs.py` → `spec_bands.json` (+ `calibrate_stabilizers.mjs`) | bands written by hand into `utils/movementSpecs.js` | ENGINE, FROZEN |
| `food/nutrition/seed_food_items.py` → `food_items_seed.sql` | migration `017_food_items_seed.sql` (a test checks the copy matches) | food table; changing it = a DB write → backup + ask |
| `food/scripts/phase4/build_app_catalog.py` | `src/utils/nutrition/foodCatalog.json` | must match food_items |
| Food detector ONNX + classifier heads (Colab/Kaggle runs) | Supabase Storage `food-models/v1` + `src/utils/nutrition/modelManifest.json` (SHA-256) | don't change files in v1 |
| `food/deploy_config/recognition_models.json` | the rule in `hooks/foodModels.js`: WebGPU → SigLIP 4-bit, else CLIP 4-bit | decision 2026-11-25 |

**On Zain's PC (checked 2026-12-05) none of the heavy inputs exist:** no `ml-pipeline/venv`, no dataset folder
(`A Multi-View Raw Video Dataset of Seven Fitness Ex/`), no `fitness7/landmarks|bin|angles.csv`, no `food/data/`.
They're gitignored and live on Hamza's PC / Colab / Drive. So the training and validation scripts can be READ and
explained here, but not re-run, until the data is copied over. That's fine: the engine is frozen anyway.

## 1. Top level

| File / folder | What it does |
|---|---|
| `extract_classes.py` | Unpacks only the needed classes (deadlift, romanian deadlift, hip thrust) from the large Kaggle Gym Exercise zip (avoids PowerShell's ZIP64 bug) |
| `data/` | Old image-era artefacts: `train_angles.csv` / `test_angles.csv` (static-image angles), `model_lr.joblib`, `scaler.joblib`, `imputer.joblib`, `feature_medians.json`. Used ONLY by `archive/` scripts. Nothing in the app or the current pipeline reads them |
| `archive/` | Retired 2026-10-12 (see its README): the 6-class image model, the 9-class "extended" model and their scripts (`extract_angles.py`, `train_classifier.py`, `export_classifier.py`, `train_classifier7.py`, `test_one_image.py`). Kept for the viva history: why image data for squat / curl was dropped (it labelled real squat videos right only 67–73 % of the time) |

## 2. `fitness7/`: the exercise engine's data pipeline (Mendeley video dataset)

**Source:** Multi-View Raw Video Dataset of Seven Fitness Exercises (Mendeley, doi:10.17632/kgbb3yn47p.2, CC BY 4.0).
- 25–26 subjects, front / side / diagonal, good and bad form, 15 fps.
- Used for squat, curl, push-up, side bend ("abs") and row ("back").
- Deadlift and hip thrust come from Kaggle frame sequences instead.

**Key rule:** features are always computed by the APP'S OWN JavaScript (`replay_angles.mjs` imports
`angleCalculator3D.js`), so the training data equals what the browser computes live.

### 2a. Main pipeline, in run order

| Step | File | In → out |
|---|---|---|
| 1 | `extract_landmarks.py` | dataset videos → MediaPipe PoseLandmarker (full, VIDEO mode) → `landmarks/*.npz` (image + world xyz + visibility). About 45 min on 12 cores |
| 1b | `extract_kaggle.py` | Kaggle frame folders (deadlift / hip thrust) → `landmarks/kaggle/*.npz` |
| 1c | `user_clips.py` | the team's own clips (U02–U08) with the HEAVY model (like the app's file-upload mode) |
| 2 | `export_bin.py` | `.npz` → `bin/<id>.bin` (N × 33 × 8 float32) + `bin/index.json`, so Node can read them |
| 3 | `replay_angles.mjs` | landmarks → the app's real `calculateAllAngles()` → `angles.csv` (THE training table) |
| 4 | `reps.py` | rep segmentation (prominent extremum of the smoothed main signal) + an independent reference rep count |
| 4b | `features.py` | shared loading + feature helpers (prototype features, ported to JS within 0.0005) |
| 5 | `rules.py` | per-rep form-rule search: thresholds from train-subject good reps, measured on held-out subjects → `reps_*.csv` |
| 5b | `ruleset.py` | evaluates a combined rule set at a target false-alarm rate |
| 6 | `train_form_rules.py` | form-check thresholds at the good-rep quantile (2–3 % false alarms) + AUC per check → `form_rules.json`, `form_rules_report.txt`. AUC < 0.6 → the check is "advisory" |
| 7 | `derive_specs.py` | good-form percentile bands for movers / stabilizers → `spec_bands.json` |
| 7b | `calibrate_stabilizers.mjs` | checks each stabilizer limit per rep with the validator's own rules; widened where > ~2 % of good reps failed |
| 8 | `dump_movers.mjs` | the specs' mover bands → `spec_movers.json` (used to keep only in-rep frames) |
| 9 | `train_classifier_unified.py` | THE classifier: 7-class Random Forest, 50 trees, depth 12, 39 features, ≤ 4,000 frames per class, GroupKFold(5) by subject → `exerciseClassifierModel.json` (+ `cv_models/` with `--folds`, an "other"-class experiment with `--other`, not shipped). Report: `classifier_unified_report.md` |
| 10 | `app_classifier.mjs` | loads the classifier for Node tools (`CLASSIFIER=cv` held-out fold models, `old`, `0` none) |

### 2b. Validation and probes (all use the app's own modules on real footage)

| File | Measures |
|---|---|
| `validate_movement.mjs` + `evaluate_movement.py` | movement validator + mismatch on every clip: rep counting vs reference, good/bad rejected, false alerts → `movement_eval.md` |
| `validate_switch.mjs` + `switch_views.py` | a real mid-session switch (two videos of the same person joined): caught within 4 s, named correctly; per view |
| `false_mismatch_probe.mjs` | false wrong-exercise alerts on genuine squat footage |
| `session_mismatch_probe.mjs` | false wrong-exercise TIME per 3-minute session, with setup / exit / End movements around real clips |
| `cue_probe.mjs` | live-cue noise: form cues and red joints per minute, good vs bad form → `cue_noise_before/after.md` |
| `form_check_audit.mjs` | each form check per view: share of good / bad reps it fires on → `form_check_audit.md` (investigation only) |
| `attempt_gate_stats.mjs` | data behind the rep-attempt gates (thresholds keep ≥ 99 % of real reps) |
| `regression_probe.mjs` + `regression_table.py` | the same checks on any copy of the app (APP=...), so the old and new engines are compared like for like (15 Oct regression) → `regression_*_tables.md`, `regression_*.json` |
| `regression_breakdown.py` | push-up / side bend / row vs the old engine, per view: never an attempt vs rejected by which rule |
| `classifier_baseline.mjs` | how the classifier labels in-rep video frames per exercise / view → `classifier_baseline_before.md` |
| `depth_sweep.mjs` | reps of increasing depth through the simulator: the engine's verdict per depth |
| `partial_probe.mjs`, `share_probe.mjs`, `episode_probe.mjs` | tuning diagnostics (why partial_range, mover share while moving, mismatch episodes) |
| `summarize_mismatch.mjs` | before/after summary of the movement + switch validation JSONs |
| `esm-loader.mjs` | lets Node import the frontend's extensionless `./constants` imports |

### 2c. Older / exploration (the first two-pose engine, kept for before/after)

| File | What it was |
|---|---|
| `validate_app.mjs` + `evaluate.py` | the OLD phase engine (`determinePhase` + `RepCounter`) end to end |
| `sweep_counting.mjs` + `score_sweep.py` | phase-band tuning for the old engine |
| `score_mismatch.py` | old false alerts with / without the extended classifier |
| `explore.py`, `ceiling.py`, `gt_plots.py` | signal ranking by AUC, an upper bound on good/bad separability, plots for hand-counting reps |

### 2d. `fitness7/part_d/`: QA Part D (test-report.md "Module 3")

| File | What it does |
|---|---|
| `reference_counts.py` | independent reference rep counts (HEAVY model + own NumPy angles + peaks; no app code) |
| `analyze.py` | metrics / CSVs / charts from the recorded live-app runs → `docs/testing/results/part-d/` |
| `report_tables.py` | FYP-format tables + charts from `analyze.py` output |
| `make_spotcheck.py` | `docs/testing/gt-spotcheck.md`: 10 random clips to check reference counts by eye |
| `stability.py` | landmark jitter + tracking loss on the evaluation clips |
| `review.py` | the Part D review: real weakness vs test artifact (D-15 closed as an artifact) |
| `run_offline.sh` | the CPU-heavy offline part: virtual-camera sweep (4 shards) + the probes on the current engine |

### 2e. Data / result files in fitness7

- **Engine inputs:** `spec_bands.json`, `spec_movers.json`, `form_rules.json` (+ `form_rules_report.txt`).
- **Results:** `movement_eval.md`, `scenario_results.md` (the 249-scenario harness table), `latency_before/after.md`,
  `cue_noise_*.md`, `classifier_*`, `other_class_report.md`, `regression_*`.
- **`README.md`:** the full history and numbers (squat / curl retrain on 12 Oct, mismatch follow-up on 13 Oct, known
  regressions).

## 3. `food/`: the nutrition module's data and models

**Rules:**
- the team collects no own photos or weighed meals (decision 2026-11-23);
- every number is sourced (`reports/`, `nutrition/targets_sources.md`);
- `data/` and the large sources are gitignored.

### 3a. Phase by phase

| Phase | Scripts | Output | Report |
|---|---|---|---|
| 0 data | `scripts/download_all.py` (every source, resumable), `verify_data.py` (counts, corrupt, SHA-1 / pHash duplicates → `manifest/inventory.csv`), `build_class_mapping.py` (source classes → our dishes → `class_mapping.csv`, `coverage.csv`), `crawl_web_images.py` + `dish_config.py` (DuckDuckGo crawl for dishes without public images), `clean_with_clip.py` (CLIP zero-shot cleaning), `report_tables.py`, `common.py` (shared paths, dish list) | `manifest/*.csv`, `licences/*.md` | `phase0_data_report.md` |
| 1 nutrition table | `usda_load.py` (USDA FDC bulk CSVs), `pkfct_ocr.py` (OCR of the scanned Pakistan FCT 2001), `ifct_crosscheck.py` (IFCT for comparison only; licence forbids storing it), `build_food_items.py`, `recipe_calc.py` (12 dishes from published recipes), `apply_real_portions.py` (weighed real-portion servings), `nutrition/seed_food_items.py` | `nutrition/food_items.csv` (+ specs, servings, variants, overrides, recipes, plausibility ranges, coins) → `food_items_seed.sql` | `phase1_nutrition_report.md` |
| 2 recognition | `scripts/phase2/`: `build_dataset.py` (dedup split + Drive upload), `phase2_lib.py` (shared with Colab), `make_notebook.py` → `notebooks/phase2_recognition.ipynb`, `retrain_classifier.py` (relinear-probe from saved embeddings, no GPU), `evaluate.py` (the DEPLOYED ONNX path), `external_test.py` (held-out sources izbaiman / Roboflow) | `classifier_siglip.json` / `classifier_clip.json` (linear heads on the encoders) | `phase2_plan.md`, `phase2_recognition_report.md` |
| 3 detector + portions | `scripts/phase3/`: `prepare_roboflow.py`, `phase3_lib.py`, `make_notebook.py` (Colab Stage A), `make_kaggle_notebook.py` (Kaggle Stage B), `portion_calibration.py` (g/cm² on Nutrition5k / ECUSTFD) | YOLOv8n-seg ONNX (13.3 MB), g/cm² values | `phase3_plan.md`, `phase3_report.md`, `kaggle_training_steps.md` |
| 4 app | `scripts/phase4/`: `build_app_catalog.py` (→ `foodCatalog.json`), `dump_regions.py` + `merge_eval.mjs` (region-merge fix, using the shipped JS) | | `phase4_report.md` |
| 4b | `scripts/phase4b/`: `dump_n5k_masks.py` + `plate_eval.mjs` (the app's `plateDetect.js` on Nutrition5k) | | `phase4b_report.md` |
| 5–6c | no ML scripts: backend features (targets, Journey, Coach, safety, preferences, levels, habit XP, meal plans) | | `phase5*.md`, `phase6a/b/c_report.md` |

### 3b. Other food folders

| Folder | Contents |
|---|---|
| `browser_bench/` | In-browser timing pages: `index.html` / `auto.html` + `run.mjs` (CLIP q4 vs SigLIP q4 via Playwright), `detector.html` + `run_detector.mjs` (YOLO on WebGPU / WASM) → `reports/evidence/*_timing.json` |
| `deploy_config/recognition_models.json` | The shipped model choice: WebGPU → SigLIP base/16 q4, otherwise CLIP ViT-B/32 q4, with measured ms per item |
| `licences/` | One file per data source / model (URL, date, licence wording, how we use it). YOLOv8 = AGPL-3.0 (OK for academic use) |
| `manifest/` | `sources.csv`, `inventory.csv`, `source_classes.csv`, `class_mapping.csv`, `coverage.csv` |
| `notebooks/` | the generated Colab / Kaggle notebooks (phase 2 recognition, phase 3 detector) |
| `nutrition/` | the hand-decided CSVs + `targets_sources.md` (S1–S15, every target constant's quote and link) + `feedback_accuracy.sql` (a query to measure real accuracy from `nutrition_feedback`) |
| `nutrition_sources/pakistan_fct_2001/extracted_pakistan_fct.csv` | OCR result of the Pakistan FCT (the only committed source extract) |
| `reports/` | All phase reports + `limitations.md`; `evidence/` = the raw outputs behind every number |
| `team_inputs/` | `COLLECTION_GUIDE.md` + CSV templates (dish list, food names, portions, recipes, test meals). Mostly unfilled: the team decided not to collect data |

## 4. If you need to re-run something

- **Python:** `ml-pipeline/venv` with Python 3.12 (scikit-learn 1.9.1, mediapipe 0.10.35, opencv; CODE_DEFENCE_MAP
  §9). It does not exist on Zain's PC.
- **Data:** the videos, landmarks, bin, angles and food/data come from Hamza (or Drive / Colab).
- **Engine scripts:** re-running anything in §2a writes the frozen engine inputs. Don't, unless the team decides to
  unfreeze. Read-only probes (§2b) are safe once the data exists.
- **Recipes:** full re-run commands are in `fitness7/README.md` "Reproduce" and `docs/CODE_DEFENCE_MAP.md` §3(i).
