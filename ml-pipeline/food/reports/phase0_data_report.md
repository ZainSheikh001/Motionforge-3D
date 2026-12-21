# Phase 0 data report: nutrition module

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-22 · **Status:** 🛑 Checkpoint 0

Every number below comes from a script run, and the output is saved in
[evidence/](evidence/). The full generated tables are in
[evidence/phase0_tables.md](evidence/phase0_tables.md), produced by `scripts/report_tables.py`
from the `manifest/` CSVs.

## 1. Summary

**Downloads**
- **Done:** 10 sources downloaded or checked.
- **Deferred to Colab (your decision):** 2, FoodSeg103 and UECFoodPix.
- **Unavailable:** 1, UEC FOOD 256 (the site returns 404).

**Images**
- **About 92,500 recognition images** across 5 sources. All of them were verified: 0 corrupt
  files, and duplicates were found by SHA-1 and pHash, within and across sources.
- **All 40 dishes** on the draft list have at least 57 usable images. 18 dishes come from
  public datasets (71 to 7,260 images). 22 Pakistani or everyday dishes rely on cleaned web
  images (57 to 156 images).

**Nutrition sources**
- **USDA:** downloaded, and the nutrient IDs were confirmed.
- **Pakistan FCT 2001:** a scanned image PDF. OCR was proven on a test page.
- **IFCT 2017:** comes with a usage restriction (decision needed, section 6).

**Not done yet:** none of the team inputs exist (test photos, weighed servings, recipes,
names). They are the critical path for Phases 1–3.

## 2. Source status

| # | Source | Status | Size | Licence (licences/) |
|---|---|---|---|---|
| A1 | Pakistan FCT 2001 | ✅ downloaded. **Scanned PDF**: 0 text characters on all 73 pages; OCR test OK (evidence/pakistan_fct_ocr_test.md) | 5.4 MB | No notice found; government / UNICEF public table |
| A2 | IFCT 2017 (NIN) | ✅ downloaded. ⚠ **Copyright forbids storing the data electronically "for creating a product"** without NIN's permission | 11.8 MB | © NIN 2017 |
| A3 | USDA FDC: Foundation 2026-10-29, SR Legacy 2018-04, FNDDS 2024-10-31 | ✅ downloaded and extracted; IDs confirmed (section 5) | 110 MB | CC0 |
| A4/A5 | Recipes, oil variants | ⏳ team input (template ready) | — | — |
| A6 | Open Food Facts | ✅ checked, nothing imported: **1,969 Pakistan products, 731 with complete nutrition facts** | — | ODbL |
| B1 | FNDDS portions | ✅ inside A3: 22,046 portion rows covering 5,395 foods | — | CC0 |
| B2–B4 | Weighed servings, plate | ⏳ team input | — | — |
| B5 | Nutrition5k | ✅ metadata + overhead RGB + raw depth only: 6,991 objects, 3,490 dish photos. Public bucket over HTTPS, no gsutil needed. **Stored on C:** (junction) | 2.0 GB of the 181.4 GB archive | CC BY 4.0 |
| B6 | ECUSTFD (resized) | ✅ 2,978 images | 128 MB | None stated ("free public dataset"); cite the paper |
| C1 | Khana | ✅ streamed `dataset.tar.gz` (6.4 GB) and kept only our 29 matching dishes: **65,257 images**. **No segmentation masks** in the Drive archive | 3.3 GB | Non-commercial research and education |
| C2 | Food-101 | ✅ 13-class subset from the HF parquet: 13,000 images | 651 MB | Scientific fair use |
| C3 | Kaggle Indian Food (80 classes) | ✅ 4,000 images | 359 MB | "Other"; scraped from Google Images, so training only |
| C4 | izbaiman (211 classes) | ✅ 7,298 images. ⚠ **4,002 duplicate other sources**, essentially a full copy of C3 | 391 MB | CC0 (confirmed via API) |
| C5 | Web images (28 dishes) | ✅ crawled 4,295 → **3,009 kept** by CLIP (section 4) | 809 MB | Owners' copyright; training only |
| D1 | FoodSeg103 | ⏸ deferred to Colab (Phase 3). The official server times out; the HF mirror works | 1.2 GB | Apache 2.0 |
| D2 | UECFoodPix Complete | ⏸ deferred to Colab (Phase 3) | 0.76 GB | Non-commercial research |
| D3 | UEC FOOD 256 | ❌ unavailable: page and zip return 404, the site root 403 | — | — |
| D4 | Khana segmentation | ❌ not in the downloaded archive | — | — |
| E1/E2 | Test photos, weighed meals | ⏳ team input | — | — |

**Also checked (extra Kaggle sets):** listing and metadata only, nothing downloaded.
Evidence: [evidence/extra_kaggle_candidates.txt](evidence/extra_kaggle_candidates.txt).

| Dataset | Files | Classes / overlap | Licence | Verdict |
|---|---|---|---|---|
| ps2004 "Indian Cooked Food Images" | 11,372 files, 1.77 GB | 37 classes: Biryani, Samosa, Kheer, Gulab Jamun, Aloo Puri, Sarson ka Saag… | **Unknown** | Skip: unclear licence; Khana already covers it |
| maestros231 FoodSight-100 | ≥ 12,000 files, 6.5 GB | 100 classes; **adds Chai (tea), Pakora, Burger, Seekh Kebab…** | **CC BY 4.0** (best licence) | Worth adding on Colab in Phase 2. Its class names match Khana's exactly, so check for duplicates first |
| DataCluster Labs Indian Food | 1,000 files (500 images + 500 annotations) | — | "© Original Authors" | Skip |

## 3. Inventory (scripts/verify_data.py → manifest/inventory.csv)

| Source | Classes | Images | Corrupt | Dup. within | Dup. across sources | Labels | Size |
|---|---|---|---|---|---|---|---|
| khana | 29 | 65,257 | 0 | 3,824 | 129 | class | 3.3 GB |
| food101 | 13 | 13,000 | 0 | 11 | 0 | class | 651 MB |
| kaggle_indian_food | 80 | 4,000 | 0 | 0 | 455 | class | 359 MB |
| kaggle_izbaiman | 211 | 7,298 | 0 | 98 | **4,002** | class | 391 MB |
| web_images | 28 | 3,009 | 0 | 0 | 0 | class (CLIP-cleaned) | 809 MB |
| web_images_rejected | 28 | 1,286 | 0 | 21 | 120 | none | 269 MB |
| ecustfd | 40* | 2,978 | 0 | 22 | 0 | box (food + coin), weight, volume | 128 MB |
| nutrition5k | — | 3,490 | 0 | 17 | 0 | weight, nutrients, depth | 2.0 GB |
| own_photos / own_weighed | — | 0 | — | — | — | — | — |

\* ECUSTFD "classes" are parsed from file names (food type + view letter); its labels are boxes.

**Duplicate rule:** the first copy, in source-name order, is the original. Coverage counts
`unique_images`, so every picture is counted once. Phase 2 must split on these hashes so the
same picture never lands in both training and validation (izbaiman ⊃ C3).

## 4. Web images (C5)

**Search engine.** Bing was tried first and failed in two ways:
- icrawler's parser found 0 results.
- Bing's endpoint returned images **unrelated to the query** (e.g. "halwa puri" → religious
  posters and news photos). CLIP rejected 97% of them, and a manual look confirmed they were
  junk.

That output was archived (logs in [evidence/bing_attempt/](evidence/bing_attempt/)) and the
crawler switched to **DuckDuckGo** (`ddgs`).

**Cleaning** (`clean_with_clip.py`, CLIP ViT-B/32, threshold 0.6). The threshold was
calibrated by reviewing 48 images by eye (see
[evidence/clip_threshold_calibration.md](evidence/clip_threshold_calibration.md)). Two junk
prompts were added as a result: "a product package, jar or box" and "a document or page of
text".

| | Images |
|---|---|
| Crawled | 4,295 |
| **Kept** | **3,009** (70%) |
| Rejected: junk (text, logo, person, packaging…) | 394 |
| Rejected: other dish | 585 |
| Rejected: low confidence | 166 |
| Rejected: duplicate (within web or of C1–C4) | 141 |

Kept per dish ranges from 57 (fried egg) and 65 (boiled egg, daal mash) up to 156 (nihari).
The full table is in [evidence/phase0_tables.md](evidence/phase0_tables.md). The calibration
review suggests **about 1 in 3 of the lowest-scoring kept images is still wrong**, so the
team's 10-minute check per dish is required before training.

**Crawled dishes** (28 in total):
- the 9 Pakistani-only dishes from the prompt;
- 13 dishes with fewer than 20 public images;
- 6 dishes crawled early by mistake (biryani, aloo gobi, roti, naan, paratha, part of seekh
  kabab). They are kept as Pakistani-style extras.

## 5. Nutrition source notes (for Phase 1)

USDA nutrient IDs were confirmed in each `nutrient.csv`. Evidence:
[evidence/usda_nutrient_ids.txt](evidence/usda_nutrient_ids.txt).

**IDs used:** energy 1008 kcal, protein 1003, fat 1004, carbohydrate 1005, fiber 1079.

**SR Legacy:** all 7,793 foods have 1008; 7,231 have fiber.

**Foundation:** of 498 foundation foods, only 135 have 1008. Another **295 have energy only
as Atwater 2047 (general) or 2048 (specific)**, and 68 have no energy at all. Rule: use 1008,
else 2048, else 2047; record which one was used; compute energy from the macros if all are
missing.

**FNDDS / Survey:** `food_nutrient.nutrient_id` holds the **legacy nutrient number** (208
energy, 203 protein, 204 fat, 205 carbs, 291 fiber), not `nutrient.id`. With that mapping,
all 5,431 foods have all five nutrients.

**Pakistan FCT 2001:** a scanned image, so it needs OCR. On page 13 RapidOCR read all 84
numbers correctly, but some rows wrapped. Columns:
- kcal, moisture, protein, fat, carbs, **fibre**, ash per 100 g;
- English, Roman Urdu and scientific names.

Its preface says it also covers **traditional recipes**.

## 6. Coverage (manifest/coverage.csv, unique images)

| Coverage | Dishes |
|---|---|
| **Public sets ≥ 71 images** (18) | biryani 6,568 · sandwich 7,260 · pizza 6,321 · naan 5,849 · samosa 5,028 · seekh kabab 3,995 · paratha 3,258 · gulab jamun 2,981 · roti 2,358 · salad 2,073 · aloo gobi 1,093 · kheer 1,060 · burger 1,046 · fries 1,000 · omelette 998 · lassi 937 · pakora 289 · grilled chicken 71 |
| **Web images only** (22, need the team check) | nihari 156 · chicken karahi 143 · plain rice 137 · chana chaat 135 · chapli kabab 134 · pulao 131 · tea 124 · halwa puri 123 · saag 117 · yogurt/raita 114 · haleem 111 · daal chana 111 · kahwa 103 · qorma 99 · paya 97 · mango 91 · sajji 89 · banana 73 · apple 71 · daal mash 65 · boiled egg 65 · fried egg 57 |

**Class imbalance is about 100:1** (sandwich 7,260 vs fried egg 57). Phase 2 uses
class-balanced logistic regression and caps images per class.

### Candidate mappings: the team decides (not counted yet)

These source classes look like one of our dishes but aren't the same food. Full list:
`manifest/class_mapping.csv` with `match = candidate`.

| Source class (images) | → dish? | Why it's doubtful |
|---|---|---|
| Khana palak paneer (2,830), Indian Food palak paneer (44) | saag | Green purée, but with paneer (more fat and protein) |
| Indian Food dal makhani, dal tadka | daal mash, daal chana | Different dals, with cream or butter |
| Khana anda curry (2,840) | boiled egg | Boiled eggs, but in curry |
| Khana chana masala (2,464), papdi chaat (934) | chana chaat | Chickpea curry, or chaat on papdi |
| Khana chole bhature (1,166), puri bhaji (527) | halwa puri | Same puri bread, different sides |
| Food-101 chicken curry (1,000), butter chicken | qorma | Generic or Indian curry |
| Food-101 fried rice, izbaiman kabsa / mandi | pulao | Rice dishes of other cuisines |
| Khana dal khichdi, rajma chawal | plain rice | Rice mixed with lentils or beans |

**Decided merges** (counted, and justified):
- **phirni → kheer:** both are rice puddings and indistinguishable in a photo, with similar
  nutrition.
- **chapati → roti:** the same bread.
- **garlic naan → naan; margherita / pepperoni / chicken pizza → pizza.**
- **tandoori chicken / chicken tikka → grilled chicken:** grilled without gravy.

## 7. Remaining gaps

1. **Team inputs: none received yet** (see the manual-action list). E1 is the only valid
   test set for Phase 2, so Phase 2 cannot be evaluated without it.
2. **22 dishes are web-only**, with 57–156 images each, and some junk remains until the team
   check. Fruit and eggs are the weakest (57–91).
3. **No segmentation data on the laptop.** Khana has no masks; FoodSeg103 and UECFoodPix are
   deferred to Colab. Desi plates may need our own D5 labels (decided in Phase 3).
4. **The IFCT licence decision** affects which sources Phase 1 may store.
5. **The Pakistan FCT needs OCR**, plus a hand-check of at least 20 rows against the page
   images in Phase 1.
6. **Disk:** D: 2.9 GB free, C: 5.0 GB free. Phase 2 embeddings and training should run on
   Colab (upload the processed subset, not the raw folders).

## 8. Disk use

| Location | Size |
|---|---|
| `ml-pipeline/food/data/raw` on D: (Khana 3.3 GB, web 1.1 GB, Food-101 651 MB, Kaggle 750 MB, ECUSTFD 128 MB) | ≈ 6.0 GB |
| Nutrition5k, junction to `C:\MotionForge-data\nutrition5k` | 2.0 GB |
| `nutrition_sources` | 127 MB |
| `data/archive_bing_2026-11-22` (discarded Bing crawl, safe to delete) | 280 MB |
| Python packages (torch CPU, transformers…) in `ml-pipeline/venv` | added to the existing venv |
| **Free afterwards** | D: 2.9 GB · C: 5.0 GB |

## 9. Team inputs still missing

| File | What | Guide section |
|---|---|---|
| `team_inputs/dish_list.csv` | **Confirm** the 40 dishes, Urdu names, groups | §7 |
| `class_mapping.csv` candidates (table above) | Yes / no per candidate | — |
| `data/raw/web_images/<dish>/` | **10-minute check × 28 dishes**, then sign `CHECKED.txt` | §6 |
| `data/raw/own_photos/test/` + `labels.csv` | E1: 80–120 real meal photos over 2 weeks | §1 |
| `team_inputs/portions.csv` + photos | B2–B4: weighed servings, plate diameter | §2 |
| `team_inputs/test_meals.csv` + photos | E2: about 30 weighed meals with typed text | §3 |
| `team_inputs/recipes.csv` | A4–A5: recipes with grams, cooked weight, home vs restaurant | §4 |
| `team_inputs/food_names.csv` | F1–F2: spellings, Urdu, Roman Urdu, quantity words | §5 |

---

## 🛑 Manual-action list

| # | Action | Where | Status |
|---|---|---|---|
| 1 | Kaggle API token | `C:\Users\Syed Hamza\.kaggle\access_token` | ✅ Done. Optionally regenerate it, since the old one appeared in a screenshot |
| 2 | **Decide on IFCT 2017:** (a) cross-check only [default] or (b) email NIN (nin@ap.nic.in, ifct2017@gmail.com) for written permission | licences/ifct_2017.md | ⏳ Your decision |
| 3 | **Confirm the dish list** and decide the candidate merges | team_inputs/dish_list.csv, manifest/class_mapping.csv | ⏳ Team |
| 4 | **Web-image check**, 10 min per dish, 28 dishes (≈ 5 h; split it across the team) | ml-pipeline/food/data/raw/web_images/<dish>/ | ⏳ Team |
| 5 | Start **E1 test photos** now (they take 2 weeks) | data/raw/own_photos/test/ | ⏳ Team |
| 6 | Weighed servings, plate diameter, weighed meals | data/raw/own_weighed/, team_inputs/ | ⏳ Team |
| 7 | Recipes with gram quantities and cooked weight | team_inputs/recipes.csv | ⏳ Team |
| 8 | Check the Urdu names and quantity words | team_inputs/food_names.csv, dish_list.csv | ⏳ Team |
| 9 | USDA API key: **not needed** for now (bulk CSVs downloaded). Only if API look-ups are wanted: https://fdc.nal.usda.gov/api-key-signup, then set `USDA_API_KEY` in `ml-pipeline/food/.env` | — | Optional |
| 10 | FoodSeg103 + UECFoodPix | Colab, Phase 3 | ⏸ Decided |
| 11 | FoodSight-100 (CC BY 4.0, 6.5 GB): add on Colab in Phase 2? | — | ⏳ Your decision |
| 12 | gsutil login, Khana by hand, UEC-256 form | — | Not needed (public HTTPS, streaming, site offline) |
