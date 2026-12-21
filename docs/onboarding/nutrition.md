# Nutrition module (merged 29 Nov 2026; flags nutrition / journey / nutritionLayer / mealPlans = true)

BE = `motionforge-backend/app`, FE = `motionforge-frontend/src`, reports = `ml-pipeline/food/reports/`.
Sources for every target number: `ml-pipeline/food/nutrition/targets_sources.md` (S1–S15).

## 1. Daily targets (BE `nutrition/targets.py`, pure)
| Step | Rule | Code | Source |
|---|---|---|---|
| BMR | 10·kg + 6.25·cm − 5·age + s; s = +5 male, −161 female, **−78** unspecified | `:9-10, :76-78` | S1 Mifflin 1990; S1a |
| TDEE | BMR × PAL: sedentary 1.40 · **light 1.53 (default)** · active 1.76 · vigorous 2.25 | `:13-14, :89-91` | S2 / S2b FAO 2004 |
| Lose | `max(BMR, TDEE − 500)`: deficit capped at 500, **never below BMR** (note `floor_bmr`) | `:16, :103-107` | S3 NHLBI; S4 floor |
| Gain | TDEE × 1.10 | `:20, :108-109` | S6 Iraki 2019 |
| Maintain | TDEE | `:111-112` | – |
| Protein | maintain 1.4, lose / gain 2.0 g/kg; BMI ≥ 30 → on the BMI-30 weight (DESIGN CHOICE); 65+ ≥ 1.2 g/kg | `:23, :115-126, :28-36` | S7 ISSN; S12 PROT-AGE |
| Fat / carbs / fibre | fat 25 % kcal; carbs = rest; fibre 14 g / 1000 kcal | `:25-27, :127-129` | S8, S9 IOM |
| Overrides | any value can be typed ("set by you"); kcal below BMR kept with a warning | `:83-84, :132-133` | – |

**Safety rules:**
- **Under 18:** maintain only (DESIGN CHOICE). `allowed_goals` is at `:53-59` and `ADULT_AGE` at `:38`; the API
  refuses other goals with 422 (phase5b_report.md §2).
- **BMI < 18.5:** no "lose" (`:57-58`, S13).
- **65+:** default goal maintain (`suggest_goal` `:62-67`); protein floor 1.2 g/kg.
- **Pregnant / breastfeeding:** targets off (`ready=False, off="pregnancy"`, BE `nutrition/journey_service.py:148-149`).
  Logging still works and the Coach holds (`coach/rules.py:241`).
- **Hide calories:** kcal is removed everywhere; protein and meals stay (phase5b_report.md §1).
- **Health check:** 3 yes / no questions (ACSM 2015, S14). Symptoms or disease → clearance advice and no Coach
  increases; nothing is blocked.

**Workout kcal:** MET × kg × active hours, with squat / push-up 3.0 and dumbbell exercises 3.5
(BE `nutrition/journey.py:11-23`, S10–S11). It is shown separately and never added to the food budget.

## 2. Photo pipeline (all in the browser; no photo leaves it)
1. **Detect:** YOLOv8n-seg finds food regions + coin (13.3 MB ONNX). Desi test mask mAP50 0.918 (phase3_report.md §3).
2. **Name:** each region gets a top-3 from the encoder + a linear head. WebGPU → SigLIP 4-bit, otherwise CLIP 4-bit
   (FE `hooks/foodModels.js:48-53, :101`; phase3_report.md §6). External test top-1: SigLIP 0.789 / 0.661,
   CLIP 0.724 / 0.569 (limitations.md §1).
3. **Merge:** regions of one dish are merged (`utils/nutrition/regionMerge.js`; phase4_report.md §2).
4. **Portion:**
   - countable foods: pieces × piece weight;
   - heaped foods: area × g/cm² (rice 0.597, lentils 0.497, mixed 0.648). The scale is the coin if one is set and
     found, else the detected plate (default 26 cm), else the typical serving (`utils/nutrition/photoItems.js:33-69`;
     phase3_report.md §5, phase4b_report.md §2).
   - Error: median 38–44 % of the weight on Nutrition5k (limitations.md §6).
5. **User controls:**
   - Small / Normal / Large = 0.7 / 1.0 / 1.4 (`constants.js:1007`);
   - Oil less / normal / more;
   - "Biryani or Pulao?" when those two are the top pair and closer than 0.40 (`constants.js:1004-1006`);
   - the top-3 choice opens below 50 % confidence (`:967`).
6. **Model download:**
   - from the hosts in `utils/nutrition/modelManifest.json`: Supabase Storage `food-models/v1` (Mumbai since
     `f74230d`) and Hugging Face pinned commits;
   - SHA-256 checked, then cached (`foodModels.js:74-78`; docs/food-model-hosting.md).
7. **ORT from `/ort/` — why:**
   - ORT's thread workers load its JS loader by URL. When the loader was bundled into the app, the workers loaded the
     whole app and crashed ("document is not defined"), in production builds only.
   - Fix: `scripts/copy-food-models.mjs` copies the loader + `.wasm` into `public/ort/`, and `ortPaths()` points ORT
     there (FE `utils/nutrition/ortThreads.js:20-21`; `foodModels.js:80-84`).
   - A thread probe (`hooks/ortThreadProbe.js`) falls back to 1 thread.
   - Source: docs/nutrition_merge_guide.md §3.
8. **COOP / COEP headers** give cross-origin isolation, so WASM is about 2.5× faster:
   - set in `vite.config.js`, `vercel.json` and `public/_headers`;
   - the app works without them, only slower (phase4b_report.md §7).

Text mode: "2 roti, 1 plate biryani, aadha plate pulao" is parsed (Roman Urdu numbers work). Unknown text →
"Not recognised", never guessed (phase4_report.md §5).

## 3. Foods and meal templates
- **Food table:** 63 foods in `food_items` (migration 017), every value sourced (USDA, Pakistan FCT 2001,
  12 recipe-calculated dishes). 3 are still proxies: paya, chapli and seekh kabab (limitations.md §5).
- **Templates:** 60 (39 South Asian, 21 Global basics), in code (BE `meals/catalog.py`). Nutrition is computed from
  `food_items`, never typed in (phase6c_report.md §8).
- **Planner** (BE `meals/planner.py`):
  - split breakfast 25 / lunch 35 / snack 10 / dinner 30 % (`:20`);
  - portions 0.75–1.5× (`:23`);
  - `OVERSIZE` 1.15 (`:26`);
  - open slots share "target − eaten − chosen" (`slot_targets` `:75-81`).
  - Every logged meal that day counts against the day; a logged meal of a slot's type fills that slot
    (BE `meals/service.py:61-69, :113-117`).
- **Diet rules / allergies:** recipe assumptions; unsure → excluded. An unmatched free-text allergy → simple foods
  only (phase6c_report.md §2).

## 4. Adaptive Coach (per exercise; BE `coach/rules.py`, header `:1-26`)
- **Rules, first match wins:**
  - 0 missing profile → nothing;
  - 1 < 2 sessions / meals on < 4 days → no data ("workouts only" mode);
  - 2 deficit (intake < 80 %, > 500 below TDEE, or losing > 1 %/wk) → never more volume;
  - 3 struggling → −1 set;
  - 4 ready (all sets on ≥ 2 days, ≥ 85 %, injury Low, protein ≥ 80 %) → +2 reps, or +1 set at the top of the band;
  - 5 hold.
- **Limits:**
  - ±1 set or ±2 reps per exercise per week (`STEP` `:45`);
  - sets 2–5 (`:44`);
  - reps within the level's band;
  - checked again on approve, by a DB CHECK and by the overlay clamp (phase5_report.md §4).
- **How often:**
  - at most one suggestion per exercise per local week;
  - at most ONE approved plan change per user per week (`coach/service.py:269`; partial unique index
    `plan_adjustments_one_weekly_change`, migration 021 `:24`);
  - injury safety cuts are exempt (`service.py:272`, `weekly_service.py:206`).
- **Gates:**
  - clearance advised → no increases;
  - pregnancy → hold;
  - 65+ → +2 reps only, at most every 2 weeks (`:31-37`).
- **Approval:** nothing changes without Approve. Undo and Reset exist, with a full audit trail.

## 5. Levels (BE `coach/levels.py:13-23`; DESIGN CHOICES)
| Level | Sessions / week | Sets |
|---|---|---|
| Start | 3 | 2 |
| Build | 4 | 3 |
| Strong | 5 | 3–4 |

- **First level:** comes from the plan days: ≤ 3 → Start, 4 → Build, ≥ 5 → Strong (`from_days` `:21-23`). It is read,
  not written.
- **Who gets levels:** only users with the nutrition layer ON and Guided (phase6b_report.md §1).

## 6. Weekly review (BE `coach/weekly.py`, header `:1-23`; one per user per week)
- **Order, first match wins:**
  1. pain / injury → reduce (one level down);
  2. < 60 % of sessions → simplify + "what got in the way?";
  3. weight flat 2–3 weeks (goal lose) → −100 kcal, only if it stays ≥ BMR and within 500 of TDEE, else keep +
     two tips;
  4. progressing 2 weeks → level up (Strong: +2 reps);
  5. keep.
- **Constants:** `:30-36`.
- **Safety on top:** clearance, pregnancy, 65+ and under-18 rules.
- **With the injury flag:** the injury gate goes first (injury.md).
- **Timing:** calculated on the first My Plan open of the local Mon–Sun week, then saved (nutrition_merge_guide.md §6).

## 7. Habit XP (BE `habits/service.py:38-40`; DESIGN CHOICES)
| Habit | XP |
|---|---|
| Day logged (≥ 2 meals) | +10, once a day |
| Planned session done (last set reached) | +15, once per session |
| Protein target met | +10, once a day |

- **Weekly cap:** 150; the award that crosses it is trimmed.
- **Ledger:** source `habit` in the existing XP ledger; idempotent; revoked when the facts go away (e.g. a meal is
  deleted).
- **Who:** layer-ON users only.
- **Never** XP for eating less or losing weight (phase6b_report.md §4).

## 8. Other layer features
- **Nutrition switch:** off for existing users.
- **Set up nutrition** (`/nutrition/setup`): goal, food rules, routine, workout window.
- **Workout window:** DESIGN-CHOICE rules (BE `preferences/window.py`).
- **"I'll manage my own plan":** insights only, no proposal rows.
- **Fuel check:** never blocks starting a workout. Thresholds: long gap ≥ 4 h, big meal ≥ 500 kcal in the last
  60 min (FE `utils/nutrition/fuelCheck.js:16-18`; phase6a_report.md).

## 9. Deferred (not built)
Self-directed analytics, "My foods", cuisine packs beyond South Asian + Global basics, balance activities for 65+,
quests, .ics, athlete training-day carbs, push notifications (docs/nutrition_v2_plan.md §5).
