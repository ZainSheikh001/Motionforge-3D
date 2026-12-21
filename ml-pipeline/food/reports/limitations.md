# Limitations of the nutrition (calorie) module

**Status:** Checkpoint 3, 2026-11-25 (detector, portion and recipe results included; see
phase3_report.md).

**Context (decision 2026-11-23):** the team collects **no data**: no own meal photos, no weighed
servings, no recipes, no plate measurements, no web-image check. Everything below follows from
that, and none of it is hidden in the reports.

## 1. No real-user test

- **There are no own meal photos (the planned E1 test does not exist).** Recognition is
  measured on:
  - **validation (internet images, optimistic):** the same sources as training, so it is
    inflated;
  - **external test (unseen sources):** whole sources held out of training, with duplicates
    removed.

  | External test | n | SigLIP 4-bit top-1 [95% CI] | SigLIP top-3 | CLIP 4-bit top-1 [95% CI] | CLIP top-3 |
  |---|---|---|---|---|---|
  | izbaiman | 275 | 0.789 [0.737, 0.833] | 0.953 | 0.724 [0.668, 0.773] | 0.887 |
  | Roboflow desi crops (preliminary, small) | 109 | 0.661 [0.568, 0.743] | 0.954 | 0.569 [0.475, 0.658] | 0.908 |

- **These are not real-world numbers.** Users' phone photos (lighting, angles, mixed plates)
  will differ. The in-app feedback log (nutrition_feedback) measures real accuracy after launch.
- **Coverage gaps in the external tests:**
  - only 4 desi dishes (biryani, chana, qorma, samosa) and 7 izbaiman dishes are tested;
  - **roti can't be tested:** all its Roboflow images are copies of training data;
  - **jalebi is not an image class.**

## 2. Training images are not human-checked

- **The 19 dishes with no public images are trained on web images that no person reviewed.**
  They were cleaned automatically: CLIP zero-shot cleaning, then an embedding-outlier filter
  (372 dropped).
- **The filter's precision is moderate.** In a 24-image review, about 14 of 24 drops were junk
  and about 10 were good photos (evidence/phase2_auto_web_check.md).
- **About 13 % of the kept web images are still junk.**
  - In a random sample of 30 kept images, 4 were junk: 13 %, 95% CI [5 %, 30 %]. Another 3 were the
    right dish under a large text banner (evidence/web_kept_review.md).
  - The junk was raw ingredients, a video thumbnail and a product tin.
  - This review was done by the assistant, not by a person on the team.
- **Clean photos of the wrong dish are not caught.**
- **Images credited to the Roboflow export are partly re-uploads** of public datasets (422 of
  776); their original sources still need to be confirmed (licences/roboflow_pakistan_foods.md).

## 3. Two classifiers, chosen by the browser

- **Decision 2026-11-25:** WebGPU available → SigLIP 4-bit; no WebGPU → CLIP 4-bit. Each user
  downloads only one of them. (The 2026-11-24 rule, "SigLIP only if ≤ 1.5× slower", was dropped as
  too strict.)

  | Browser, laptop (12 cores, RTX 2050) | CLIP 4-bit, ms / item | SigLIP 4-bit, ms / item | Shipped |
  |---|---|---|---|
  | WASM (multi-threaded) | 174 (p90 193) | 453 (p90 485) | CLIP |
  | WebGPU | 59 (p90 62) | 181 (p90 189) | SigLIP |

  Same 30 food crops for both, 3 warm-up runs not timed, median of 3 alternating rounds, headless Chrome
  (evidence/browser_encoder_timing.json, browser_bench/run.mjs).
- **Users without WebGPU get the less accurate model:**

  | Test | SigLIP | CLIP |
  |---|---|---|
  | Validation top-1 | 0.965 | 0.924 |
  | izbaiman top-1 | 0.789 | 0.724 |
  | Roboflow desi top-1 | 0.661 | 0.569 |

  So the accuracy a user sees depends on their browser and device.
- **No phone was measured;** phones will be slower, and many phone browsers have no WebGPU yet.

## 4. Servings are published, not weighed

- **Every serving comes from published sources**, as the median of the available values:
  - USDA FNDDS household portions;
  - recipe and nutrition sites with per-piece weights;
  - for plated / bowl dishes, **real portions** (amounts weighed as served or eaten).
- **Plated / bowl defaults use real portions that are not Pakistani** (decision 2026-11-24,
  evidence/servings_real_portions_change.csv):
  - rice, dal, vegetable curry: weighed meals in rural Nepal (Harris-Fry et al. 2016);
  - rice, pilau, meat curry: weighed Irish takeaway portions (safefood) and the UK FSA typical
    portion;
  - biryani is the exception: Pakistani restaurant menu weights (below);
  - all meat curries (nihari, haleem, karahi, qorma, paya, alu gosht, kofta) share one
    chicken-tikka-masala value, 411.5 g.

  These portions are large: takeaway portions were "enough for two people", and Nepali rice meals
  are big.
- **The safefood and SBP sites block automated reading.** Their numbers were taken from indexed
  page text and still need a check in a browser.
- **Biryani uses Pakistani menu weights** (decision 2026-11-25): 375 g per plate, the median of 5
  stated weights (350–500 g) from 4 restaurants on foodpanda.pk (Karachi, Lahore, Rawalpindi). Those
  pages block automated reading, so the numbers come from indexed page text and need a check in a
  browser. Menu weights are what restaurants state, not weighed.
- **Zarda and chana masala have no real-portion source** (no Pakistani menu stating grams was found),
  so they keep the USDA "1 cup" default (flagged).
- **The Pakistan Dietary Guidelines "1 plate = 100 g"** is a guideline unit, so it is offered only
  as the separate unit `guideline_serving`, never as the default.
- **USDA "Quantity not specified" is not used as a real portion.** The FNDDS documentation says it
  doesn't represent the average amount eaten.
- **Several values use assumptions:** "1 cup = 250 ml" is converted at 1 g / ml, and kabab raw
  weights are converted with USDA ground-meat cooking yields.
- **Some servings rest on a single source:** shami kabab, sajji, kheer, orange.
- **`serving_is_default = true` everywhere.** The app shows lower confidence.

## 5. Nutrition values

- **Analysed values:** cooked Pakistani dishes use the Pakistan FCT 2001 analysed values. The
  book's energy is gross (bomb calorimeter), so kcal is recalculated from its measured macros.
- **Crude fibre under-reports fibre** for the 22 foods that keep it (the Pakistani analysed
  dishes, plus jalebi and orange).
- **12 dishes are calculated from published recipes, not analysed** (decision 2026-11-25;
  nutrition/recipes.csv, evidence/recipe_calc.csv, evidence/recipe_method_change.csv):
  - gulab jamun, daal chana, daal mash, aloo gobi, saag, chicken karahi, qorma, nihari, chana chaat,
    salad, tea, lassi; 2–3 recipes each, the median is used;
  - ingredients use USDA values; spices, salt and garnish are left out;
  - **the cooked weight is estimated, not weighed:**
    - curries and daals: from dry matter, at the moisture of an analysed dish of the same type (Pakistan
      FCT daal masoor 75.1 %, chicken curry 68 %, alu gosht 73 %; USDA vegetable curry and cooked
      mustard greens);
    - gulab jamun: oil and syrup uptake from published studies of other gulab jamun formulations,
      taken from abstracts / indexed text (full papers not read); frying water loss is not modelled;
    - chaat, salad, tea, lassi: the sum of the ingredients (boiling loss in tea not modelled);
  - bone-in chicken uses USDA's edible share (61 % with skin, 43 % skinned);
  - recipes disagree a lot for some dishes (kcal per 100 g: saag 58–83, qorma 213–288, chicken karahi
    158–215, gulab jamun 298–369);
  - every recipe passes the energy check (kcal from ingredients vs Atwater within 3 %, salads 10 %);
  - **chana chaat (94 kcal) is below the screening range for snacks (100–450)**: it is mostly
    vegetables and lemon juice, so it is left flagged rather than forced into the range.
- **3 dishes remain proxies (`is_proxy = true`):**
  - **paya:** trotters are mostly bone and skin, and no published edible share was found;
  - **chapli and seekh kabab:** no published cooking loss for a fried / grilled kabab mixture.
- **Oil-level variants are not filled yet:** every level uses the base values. The recipe spread
  (evidence/recipe_calc.csv) shows how much oil varies between recipes, but it is not measured home vs
  restaurant cooking.
- **Yogurt kcal is uncertain:** local dahi may be lower-fat than USDA whole-milk yogurt.
- **Urdu names are auto-generated and unchecked** (dish_list.csv `urdu_status`).

## 6. Detector and portions

- **The detector is tested on 49 internet photos only** (desi test, mostly one dish each, 4 with a coin):
  mask mAP50 0.918 / mAP50-95 0.715 as the browser runs it. Real mixed plates will be harder.
- **It over-counts:** 64 food regions found vs 52 annotated on the desi test (one dish split in two).
- **Stage A was stopped at 15 of 25 epochs** (Colab GPU quota); Stage B started from epoch 14.
- **Portion error measured on non-desi food only:**
  - heaped plates (Nutrition5k, US cafeteria): median error 38 % of the weight (fixed default: 51 %),
    mean error 81 g / 107 kcal;
  - single items (ECUSTFD): 10 % (fixed default: 16 %); about 179 Roboflow training images are ECUSTFD
    copies, so this is somewhat optimistic;
  - only 26 rice-heavy and 18 lentil dishes were in the Nutrition5k training split, so the per-type
    grams-per-cm² values for rice (0.597) and lentils (0.497) rest on few dishes;
  - in 33 of 507 Nutrition5k test dishes no food was detected.
- **The Nutrition5k scale is the paper's per-pixel area at the plate plane** (5.957×10⁻³ cm² at 35.9 cm);
  food surfaces are higher, so areas are slightly over-estimated (the same in fitting and testing).
- **The coin is found in 88 % of ECUSTFD photos**, with a median diameter error of 6.4 % (about 13 % in
  area).
- **Portion error is not measured on desi meals:** there are no weighed desi plates.
- **The default plate is 26 cm.** Real plates vary; the user can change it.
- **The Roboflow coins are mixed:**
  - 179 of the 334 coin images are copies of ECUSTFD, which uses the Chinese 1-yuan coin (25.0 mm,
    documented);
  - the other 155 show Pakistani coins of several kinds (Rs 5 and others, checked visually).

  So the detector learns "coin" in general, and size calibration uses only the ECUSTFD images at
  25.0 mm.
- **In the app the user picks their Pakistani coin.** Diameters come from the State Bank of
  Pakistan coin page (nutrition/reference_coins.csv: Re 1 20 mm, Rs 2 22.5 mm, Rs 5 18.5 mm,
  Rs 10 25.5 mm). The SBP site blocks automated reading, so these were taken from its indexed page
  text and still need a check in a browser. **The default reference is the plate only.**

## 6b. Plate scale and model hosting (Checkpoint 4b)

- **The plate size is the user's setting** (default 26 cm). A wrong size scales the portion: on Nutrition5k's
  34 cm plates, 26 cm gave a 24 % scale error.
- **Bowls are measured as plates,** so a curry bowl's rim with the plate size over-estimates the portion.
- **Nutrition5k has square cafeteria plates:** the plate was found in 84.8 % of test dishes, but only 12 were
  round. Pakistani home plates (mostly round) are not in this evaluation.
- **With the plate, portion error is still large:** median 44 % of the weight (26 cm) vs 50 % for the
  typical serving; a perfect scale gives 37 %. Food height is not measured.
- **The model files are downloaded once from Supabase Storage (bucket food-models/v1) and Hugging Face**
  (SHA-256 checked). The first photo needs a connection to both.
- **The production host must send the COOP / COEP headers** for the faster multi-threaded WASM.

## 6c. Targets, Journey and Coach (Checkpoint 5)

- **Targets are estimates** from published equations (sources: `nutrition/targets_sources.md`), not medical
  advice; one person's needs can differ.
- **One target for every day:** past days in Journey are compared with today's target.
- **Workout calories are rough:** two Compendium MET values (3.0 / 3.5) for five exercises, from the camera's
  active time.
- **The Coach needs 7 days of data, including meals on 4 days.** Without them it suggests nothing, by design.
- **Coach approvals need a connection;** weight logs work offline.

## 6d. Safety rules (Checkpoint 5b)

- **BMI ≥ 30: protein is calculated on the weight at BMI 30.** A design choice: no published reference-weight rule
  was found for the general population, only for critically ill patients.
- **The health check is self-reported** (3 yes / no questions after the ACSM 2015 factors; our wording). It gives
  advice and blocks nothing; the app doesn't know exercise intensity.
- **Under-18, 65+, pregnancy and the Coach gates are design choices**, labelled as such in the report and the
  sources file.
- **Target history begins** when a user first opens their targets after migration 019.

## 7. Licences

- **The food detector (YOLOv8n-seg, Ultralytics) is AGPL-3.0.** It is fine for this academic
  project; a commercial release would need an Enterprise licence or another detector.
- **Several training sets are non-commercial or research-only:** Khana, UECFoodPix, Food-101,
  scraped web images.
- **A model trained on them can't be used commercially** without retraining.
