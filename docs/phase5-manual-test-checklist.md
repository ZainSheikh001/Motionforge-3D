# Targets, Journey and Adaptive Coach: manual test checklist

**For:** anyone on the team testing Phase 5 of the nutrition module before a demo or a release.
**Time:** about 25 minutes. Mark each line Pass / Fail and note what you saw.

**Before you start**
- Migration **018** (`motionforge-backend/migrations/018_targets_journey_coach.sql`) is already applied on
  Supabase (2026-11-26). A new database needs it after 017.
- Use a **test account** whose profile has age, height and weight, in **Gym** or **Athlete** mode.
- For the Coach test (section D) the account needs, **in the last 7 days**:
  - meals logged on at least **4** days;
  - at least **2** completed sessions of one plan exercise;
  - every planned set of it reached on **2** days, at 85 % form or better.

  The quickest way: on 2 days, do all of today's plan sets of one exercise from **My Plan → Start**.

## A. Daily targets (Nutrition → Food log)

| # | Step | Expected |
|---|---|---|
| A1 | Open Nutrition | A **Today's targets** card under the totals: calories, protein, carbs, fat, fibre, each "eaten / target" with a bar. Below it: "These targets are estimates … not medical advice" |
| A2 | Use an account without height or age | The card says "Add your height, age in your profile" with a link; no numbers are made up |
| A3 | **How** | Shows the real sum: Mifflin-St Jeor with your weight, height, age; × the activity factor; the goal; protein g / kg; fat 25 %; fibre 14 g / 1000 kcal |
| A4 | **Edit** → Sex: *Prefer not to say* → Save | The "How" sheet says "− 78 (the average of the male and female equations)" |
| A5 | Edit → Sex: Female → Save; then Male → Save | Calories go down (female), then up by 166 kcal × activity factor (male) |
| A6 | Edit → Goal: Lose weight → Save | Calories = daily needs − 500, and **never below resting needs (BMR)**. With a small, older profile the card says "held at your resting needs … the deficit is N kcal, not 500" |
| A7 | Edit → type your own Protein (e.g. 150) → Save | Protein shows 150 and "set by you"; the other values stay calculated |
| A8 | Edit → type Calories below your BMR (e.g. 900) → Save | Saved, with a red warning "below your resting needs … the app never goes this low by itself" |
| A9 | Edit → clear the fields → Save | Back to the calculated values |
| A10 | Go to a past day (←) | The card shows targets only (no "eaten" bars) |

## B. Journey (side menu → Journey)

| # | Step | Expected |
|---|---|---|
| B1 | New account, no weight logs | "Log your weight to see the trend." |
| B2 | Type a weight → **Log** | "Weight saved"; a dot appears today. Logging again today **replaces** it (one per day) |
| B3 | Log weights on several days (or ask a teammate's account) | White dots = logs, lime line = 7-day average, "trend −x % of body weight a week" once two logs are ≥ 5 days apart |
| B4 | Calories eaten vs target | Lime bars = eaten, dashed white line = target. **Days without meals have no bar** (no data, not 0) |
| B5 | Workout calories | A separate grey chart, "(≈ estimate)". **Method** names the 2024 Compendium codes 02056 (3.0 MET) and 02054 (3.5 MET) and the formula MET × kg × hours |
| B6 | Check the food budget | The calorie target on the Food log does **not** go up after a workout |
| B7 | Week by week | Plain sentences only from real data, e.g. "−0.2 kg this week, intake 97 % of target (4 days logged), protein 104 g a day, 7 workout sessions" |
| B8 | DevTools → Network → Offline, then log a weight | "Weight saved on this device"; the dot shows. Back online: it is sent **once** (Network: one `PUT /weights/…`) |
| B9 | 4 weeks / 12 weeks / All | The charts change range |

## C. Coach: no suggestion without data

| # | Step | Expected |
|---|---|---|
| C1 | An account with no meals this week → My Plan | The Coach card lists each plan exercise with "Not enough data this week … meals logged on N of 4 days". **No Approve button anywhere** |
| C2 | An account with meals but < 2 sessions of an exercise | That exercise says "… 1 of 2 sessions" |
| C3 | An account without height / age | "Add your height, age in your profile so the Coach can check …" |
| C4 | Eat well below target for a week (< 80 % of it), with an exercise that would otherwise be "ready" | **No extra volume:** "Eat closer to your target before adding volume …" |

## D. Coach: approve, reject, undo (the account from "Before you start")

| # | Step | Expected |
|---|---|---|
| D1 | Open **AI Coach** | A small card "1 plan suggestion waiting" → tap it → opens My Plan |
| D2 | My Plan → Coach card | Next to the exercise: e.g. "You reached all 3 sets of squats on 2 days at 92 % form; +2 reps (8 → 10)?" with **Approve +2 reps** / **Not now**. The change is at most ±1 set or ±2 reps |
| D3 | **Approve** | The exercise shows "3 sets × 10 reps · Coach +2 reps"; toast "Plan updated: Squat 8 → 10 reps"; the Day tab shows the new target for that exercise only |
| D4 | Workout → Setup → the same exercise (on a day it's in the plan) | "Today's plan … 3 × 10"; Next: Set 1 of 3 · 10 reps |
| D5 | Back to My Plan → **Undo** | Back to 3 × 8; status "Undone" |
| D6 | **History** | "Squat: reps 8 → 10 · Undone", the reason, and "suggested … · approved … · undone …" with dates |
| D7 | Reload My Plan | **No new suggestion** for that exercise this week (one change per exercise per week) |
| D8 | (Another account) **Not now** → **Undo** | Rejected, then waiting again (only during the same week) |
| D9 | Approve, then **Reset to plan** | Every approved change is undone; History shows "reset to plan" |
| D10 | Do a workout after approving | Rep counting, scoring, XP and the live feedback are exactly as before: the Coach only changed the target numbers |

## E. Feature flag

| # | Step | Expected |
|---|---|---|
| E1 | Set `journey: false` in `src/utils/features.js` and reload | No Journey menu item, `/journey` → Dashboard, no targets card, no Coach card in My Plan or on AI Coach, and the plan shows its generated sets × reps (approved changes ignored). Set it back to `true` |

## F. Privacy and data

| # | Step | Expected |
|---|---|---|
| F1 | Settings → Privacy → export your data | The file has `weights`, `nutrition_profile` and `plan_adjustments` (with every decision), only yours |
| F2 | Delete a test account | Its weight logs, targets settings and Coach history are deleted with it (database cascade) |

## G. Checkpoint 5b: safety rules, hide calories, demo account

Migration **019** must be applied (done on Supabase 2026-11-28, after a backup).

| # | Step | Expected |
|---|---|---|
| G1 | New account → Nutrition | "Quick health check before training: 3 yes / no questions" → opens Settings → Nutrition & health |
| G2 | Answer No / No / No → Save | "Nothing in your answers needs a doctor's check …"; no advice banners |
| G3 | Answer **Yes** to the symptoms question → Save | "Please get clearance from a doctor before moderate or hard exercise. You can still do light sessions and log your meals." on this page, the Food log and Workout Setup. Workouts can still be started |
| G4 | (G3 account with a "ready" exercise) My Plan | The Coach holds: "… Please get clearance from a doctor before adding volume." A −1 set suggestion is still possible |
| G5 | Settings → **Hide calorie numbers** on | No calorie numbers on the Food log (totals, targets, meals, history), Log meal, Edit meal, or Journey (calorie charts replaced by a note). Protein and meals still show. Off → back |
| G6 | Eat more protein than the target | Grey bar and "N above target"; nothing red |
| G7 | Profile age **16** | Goal list: Maintain only; note "Under 18 …". Calories = daily needs |
| G8 | Height 172 cm, weight 52 kg (BMI 17.6) | "Lose weight" not offered; note "BMI is under 18.5 …" |
| G9 | Age **70** | Suggested goal Maintain; note "From 65 …"; typing protein below 1.2 g/kg is raised to it |
| G10 | BMI over 30 (e.g. 170 cm, 120 kg) | Note "Protein is calculated on 86.7 kg … not from a published source" |
| G11 | Settings → **pregnant or breastfeeding** on | "Daily targets are off …"; meals can still be logged; the Coach adds no volume |
| G12 | Activity level list | Sedentary (1.40), Light (1.53, the default), Active (1.76), Vigorous (2.25); a 5-day plan no longer suggests Active |
| G13 | Delete all meals of a "ready" account, log 3 weights ≥ 5 days apart | The Coach still suggests "+2 reps … (based on workouts only)". Without weight logs: "log your weight to unlock increases: hold" |
| G14 | Change the goal today; open Journey | Past days keep the old target line; from today the new one |
| G15 | Sign in as **demo@motionforge.local** (password shared privately) | AI Coach: "1 plan suggestion waiting"; My Plan: squats "+2 reps (8 → 10)?". Food log, Journey and history show 2 weeks of sample data |
| G16 | Export data (G3 account) | `health_screening` (yes / no only) and `target_history` are in the file |

## H. Checkpoint 6a: nutrition switch, Set up nutrition, workout window, own plan, fuel check

Migration **020** must be applied (done on Supabase 2026-11-29, after a backup). Flag: `FEATURES.nutritionLayer`.

| # | Step | Expected |
|---|---|---|
| H1 | Existing account → Settings → Nutrition & health | "Track nutrition" is **off**. Food log, targets and Journey work exactly as before |
| H2 | Switch it **on** (first time) | Opens **Set up nutrition**, step 1 of 4 |
| H3 | Step 1 Goal | Only the goals the safety rules allow (under 18: maintain; BMI < 18.5: no lose). Save or Skip |
| H4 | Step 2 Food | Nothing preselected (not even for a Pakistani name or Urdu browser). Tick cuisines, diet rules, allergies, add your own allergy |
| H5 | Step 3 Routine | Wake, work start / end, meal times (up to 6), preferred workout time; anything can stay empty |
| H6 | Step 4 Workout time | A suggested window with the reason, e.g. preferred 10:00 during work → "first free slot after work" 17:00; "How we pick it" note (the app's own rules); change the start time → "Set by you". Finish → Food log |
| H7 | Leave halfway, come back | Settings shows "Finish setting up (N of 4 steps saved)"; saved steps have a ✓ |
| H8 | Dashboard and Workout page | "Your workout window today: HH:MM–HH:MM". No push notification ever |
| H9 | Settings → **I'll manage my own plan** on → My Plan | The Coach shows "Insight · you manage your own plan" with the diagnosis, **no Approve / Not now**. Off again → suggestions next review |
| H10 | Fuel check, no meal today → Workout → Start | Sheet "Had anything today?" [Add] [Skip and start]; Skip starts at once |
| H11 | Last meal 4 h+ ago → Start | "Anything since 1:00 PM? … A small snack before training can help" [Add] [Skip and start] |
| H12 | A big meal (≈ 500 kcal+) within the hour → Start | "You've just eaten … you could start a bit later" [Start anyway] [OK, later] |
| H13 | A meal 1–4 h ago → Start | No sheet; the quiet line "Last meal 1 h 30 min ago."; the workout starts at once |
| H14 | Any sheet | Shown at most once per visit; never in Posture mode; no calorie numbers in it |
| H15 | Switch the layer **off** | No window note, no fuel check; the rest of the app as before |
| H16 | Set `nutritionLayer: false` in `features.js` | No switch, no set-up route (redirects to the Food log), no window, no fuel check |
| H17 | Export data | `preferences` (switch, cuisines, diet rules, allergies, routine, window, style) |
| H18 | Rep counting / scoring / XP after a workout | Unchanged (the fuel check lives only on the Setup page) |

## I. Checkpoint 6b: weekly levels, weekly review, habit XP

Migration **021** must be applied (done on Supabase 2026-11-29, after a backup).

| # | Step | Expected |
|---|---|---|
| I1 | Nutrition layer OFF, or "I'll manage my own plan" ON → My Plan | No level, no weekly review: the Phase 5 Coach card (or insights) as before; plan days unchanged |
| I2 | Layer ON + Guided, plan 3 days → My Plan | "Level: Start · 3 sessions a week · 2 sets · from your plan days"; 4 days → Build (3 sets); 5 → Strong (3–4 sets). No days changed by turning it on |
| I3 | Day view of My Plan | Each exercise shows the level's sets (Start 2, Build 3, Strong 3–4); reps unchanged |
| I4 | A session with injury risk High last week | Weekly review "Ease off": level one down (Start: advice only) |
| I5 | Under 60 % of planned sessions done | "Simplify": one level down + "What got in the way?" chips; the answer is saved |
| I6 | Goal lose, weight flat 2–3 weeks (≥ 2 weigh-ins a week), target above the 500 kcal limit | "Calories": −100 kcal, never below BMR or more than 500 under daily needs; at the limit it says so and changes nothing |
| I7 | Every planned session done at ≥ 85 % form two weeks running, no pain | "Progress": level up (Strong: +2 reps on the best exercise; 65+: +2 reps, at most every 2 weeks) |
| I8 | Otherwise | "Keep going", no change |
| I9 | Approve a level up | Level and plan days change (Start 3 → Build 4); the workout window shows only on the new workout days |
| I10 | Undo | Level and days back; History: proposed / approved / undone with dates |
| I11 | A sets / reps change already approved this week, then the review | The diagnosis shows "(Not offered: you already have a plan change this week. One change per week.)" |
| I12 | Health check advising clearance / pregnant / 65+ | No level up (clearance, pregnancy); 65+ gets +2 reps instead, at most every 2 weeks |
| I13 | Log 2 meals today → Gamification | "Habit XP this week": "Habit: day logged (2+ meals) +10 XP" |
| I14 | Reach the protein target / finish the LAST set of a planned session | "+10 protein target met" / "+15 planned session done" (once per session, not per set) |
| I15 | A big week | Habit XP stops at 150 for the week ("trimmed by the weekly cap") |
| I16 | Delete a meal so the day has 1 | The day's habit XP is removed (a "Removed" ledger row; nothing edited) |
| I17 | Layer OFF | No habit XP at all; session XP, badges, challenges as before |
| I18 | A tiny-intake day or weight loss | No XP for it (only the three consistency habits exist) |

## J. Checkpoint 6c: meal plans

Migration **022** must be applied (done on Supabase 2026-11-29, after a backup). Flag: `FEATURES.mealPlans`.

| # | Step | Expected |
|---|---|---|
| J1 | Nutrition layer OFF | No "Meal plan" button; `/nutrition/plan` says it needs the layer on |
| J2 | Layer ON, set-up: South Asian + Halal → Food log → **Meal plan** | 4 meals (breakfast, lunch, snack, dinner) from South Asian and Global basics only; nothing with pork (pizza, sandwich never appear) |
| J3 | Another account: Global basics only + Vegetarian | Only Global basics; no meat, chicken, fish or egg anywhere (plan, Swap, What should I eat) |
| J4 | Choose only a cuisine without a pack (e.g. Middle Eastern) | "Showing global basics until your cuisine is added." and a full plan of Global basics |
| J5 | Allergies: Peanuts, Milk / Eggs + Wheat / gluten / free text "Mango" / "almonds" | None of those foods in any suggestion; a meal slot with nothing allowed shows "a lighter option (nothing else fits your choices)", never empty |
| J6 | A free-text allergy the app can't match (e.g. "kiwi") | "We couldn't check dishes for "kiwi", so only simple foods are suggested…" |
| J7 | **Swap** on a meal | 3 alternatives that follow every rule, labels "≈ same" / "more protein" / "−10 g protein" (and ± kcal unless hidden), whole roti / naan / eggs; **Choose** → "your pick", the rest of the day adjusts; reload keeps it |
| J8 | **Don't suggest again** | That meal never appears again (plan or Swap) |
| J9 | **What should I eat?** | The next meal by time of day, fitting what's left of today (shown), best fit + 2 options |
| J10 | **Log this** | The meal is logged for that slot (Food log shows it; works offline) and the slot shows "Logged" |
| J11 | **I ate something else** | Opens Log meal with that meal type pre-set; after saving you're back on the plan, the slot shows "Logged", the other meals re-planned (smaller after a big meal), neutral wording |
| J12 | Hide calories ON | The plan, Swap and What should I eat show protein and meals only, no kcal |
| J13 | Pregnant / breastfeeding ON | "Meal ideas only: there are no targets…"; meals at their usual portions |
| J14 | Demo account | Today's plan is South Asian + Global basics, halal |
| J15 | Export data | `meal_plans` and `template_feedback` included |
