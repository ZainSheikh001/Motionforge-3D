# Weekly report: what it uses from onboarding, and how far each test user was from their goal

All numbers come from the 10 test accounts (weekly-a … weekly-j@motionforge.test) on the local test database, read
from `POST /coach/weekly-report` on 9 Dec 2026, after the **Close to goal** rule (section 2). The week judged is **Mon 30 Nov – Sun 6 Dec 2026**, compared with
the week before (23–29 Nov). Rules: `motionforge-backend/app/coach/report.py`.

## 1. What the report takes from onboarding

| Onboarding answer | Where it is asked | What the report does with it |
|---|---|---|
| **Workout only / Workout + Nutrition** | Onboarding step 4 (Profile switch later) | Picks how the week is judged: W+N by the **nutrition goal** on body weight; Workout only by the **workout goal** on training data |
| **Nutrition goal** (lose / maintain / gain) | Nutrition setup | Sets the weight band to hit: lose −0.25 … −1 % a week (aim −0.5 %), gain +0.25 … +0.5 %, maintain within ±0.5 kg |
| **Workout goal** (strength, muscle, stamina, active, …) | Preferences | W+N: chooses between "+1 set" and a calorie change. Workout only: chooses the measure (strength → reps done + sets reaching their reps; stamina → 60-s challenge trend; active → days trained) |
| **Workout days** (1–6 ticked weekdays) | Preferences day picker | Builds each day's plan (training or rest day). "Days done" is counted against these days. The report **never changes** them |
| **Mode** (Gym / Athlete) + **fitness level** | Mode selection, profile | The plan for each day: exercises and sets × reps (Gym 3 × 12, Athlete 3 × 15 here) |
| **Age, height, weight, sex, activity level** | Profile setup, nutrition setup | The calorie target (BMR → TDEE → goal). Also the **floor**: no calorie cut below max(BMR, TDEE − 500) |
| **Health check** (Q2: symptoms / known disease) | Nutrition / health screening | Rule 1 (safety): a "Yes" blocks any increase in training |

What the user logs after onboarding, used every week:

- **Weigh-ins.** At least 3 a week are needed; the 7-day **average** is compared with the week before.
- **Meals.** At least 4 logged days are needed; a day is "on target" within ±10 % of the calorie target.
- **Workouts.** Valid reps done ÷ planned reps (adherence), days done (a day counts from 50 % of its planned reps), sets that reached their reps.
- **Joint Health** (from the workouts). A joint at Medium or High that morning makes that day's plan lighter or paused, and blocks extra sets.

## 2. Close to goal: only a far gap changes anything

The coach changes the plan or the calorie target **only when the user is far from the goal**. Just outside the
on-track band is **Close to goal**: the plan stays the same (a tip, like A's food tip, may still show).

| Goal | On track | Close to goal (no change) | Far (one change) |
|---|---|---|---|
| Lose weight | −0.25 … −1 % a week | −0.10 … −0.25 % (a bit slow) · −1 … −1.25 % (a bit fast) | slower than −0.10 % · faster than −1.25 % |
| Gain weight | +0.25 … +0.5 % | +0.10 … +0.25 % · +0.5 … +0.75 % | under +0.10 % · over +0.75 % |
| Maintain | within ±0.5 kg | 0.5 … 1.0 kg | more than 1.0 kg |
| Strength / muscle (Workout only) | reps ≥ 80 %, sets reaching reps ≥ 90 % | reps 70–80 %, sets 80–90 % | below that |
| Stamina / agility | challenge / pace up ≥ 5 % | 0 … +5 % | went down |
| Stay active, burn, targets off | ≥ 80 % | 70–80 % | under 70 % |

Gain, far behind: +100 kcal; +150 only when the weight didn't go up at all.

## 3. Each user: where they were against the goal

"Gap" = the distance to the nearest edge of the on-track band. Example: losing at −0.04 % when −0.25 % is needed means 0.21 points short.

### A: Close to goal, food over on 3 of 6 days → no change, food tip (rule 3)
- **Onboarding:** female, 35 y, 165 cm, 82.4 kg, light activity; W+N, goal **lose**; Gym, Build Muscle, Mon/Tue/Thu/Fri. Calorie target **1,824 kcal**.
- **Weight:** 7-day average 82.50 → 82.37 kg = **−0.13 kg (−0.16 %)**. Needed at least −0.25 % (−0.21 kg). **Short by 0.08 kg, inside the close zone (−0.10 … −0.25 %) → Close to goal.** The aim (−0.5 %) was −0.41 kg.
- **Food:** over on Tue 2,161 (+337, +18 %), Thu 2,237 (+413, +23 %) and Sat 2,370 (+546, +30 %). That is **3 of 6 logged days**, so the rule's "half of the logged days" is met.
- **Workouts:** 312 / 360 reps = 87 %, 4 / 4 days done (Thu partial, 60 / 108).
- **Why this suggestion:** close to goal, so nothing changes. The food tip still shows (it changes nothing): plan Tue, Thu and Sat ahead near 1,824 kcal.

### B: Workout only, Improve Stamina, challenge +3 % → Close to goal, no change
- **Onboarding:** Workout only; Athlete, **Improve Stamina**, Mon/Tue/Thu/Fri.
- **Goal measure:** 60-s push-up challenge **34 → 35 reps (+3 %)**. Needed **+5 %** (36 reps). **Short by 1 rep, inside the close zone (0 … +5 %).**
- **Workouts:** 397 / 405 reps = **98 %**, 4 / 4 days.
- **Why:** close to goal, so the plan stays at 3 sets. (Before the Close-to-goal rule this was +1 set.) If the challenge had gone **down**, it would be far: +1 set.

### C: Lose weight, far behind, health check "Yes" → no increase (rule 1)
- **Onboarding:** male, 30 y, 178 cm, 80 kg; W+N, goal **lose**; Gym, Build Strength; health check Q2 = **Yes**.
- **Weight:** 80.00 → 79.97 kg = **−0.03 kg (−0.04 %)**. Needed −0.25 % (−0.20 kg). **Far behind (slower than −0.10 %), short by 0.17 kg.**
- **Food / workouts:** 7 / 7 days on 2,204 kcal; 360 / 360 reps, 4 / 4 days.
- **Why:** this user would normally get an increase (as E did), but the health check blocks it. The plan stays the same, with the tip "Check with your doctor before training harder."

### D: Account 3 days old → baseline week, no verdict
- **Onboarding:** W+N, goal **maintain**; Gym, Build Strength.
- **Progress toward a first report:** weigh-ins **1 / 3**, meal days **2 / 4**, 2 workouts. First report on **14 Dec 2026**.
- **Why:** under 7 days there is nothing to compare, so nothing is judged or saved.

### E: Lose weight, everything on plan, weight not moving → +1 set, calories at the safe floor (rule 4)
- **Onboarding:** male, 30 y, 178 cm, 78 kg; W+N, goal **lose**; Gym, **Build Muscle**. Target 2,174 kcal.
- **Weight:** 78.00 → 77.97 kg = **−0.03 kg (−0.04 %)**. Needed −0.25 % (−0.195 kg). **Far behind (slower than −0.10 %), short by 0.17 kg.**
- **Food / workouts:** 6 / 6 logged days on target; 339 / 360 reps = **94 %**, 4 / 4 days.
- **Why:** far behind with food and training on plan, so the plan AND the calories should change. The sets part is
  **+1 set (3 → 4)**. The calorie part (−100 kcal) can't be offered: a Lose-weight target is already the daily burn − 500
  (2,674 − 500 = 2,174), which is the safety floor. The card says "Your calorie target stays at 2,174 kcal: it is already
  the lowest safe target", followed by the two checks (activity level, log everything).

### F: Lose weight too fast → eat 100 kcal more (rule 5)
- **Onboarding:** male, 30 y, 178 cm, 80.5 kg; W+N, goal **lose**; Gym, Build Strength.
- **Weight:** 80.5 → 79.3 kg = **−1.2 kg (−1.49 %)**. The safe limit is −1 % (−0.81 kg). **Far ahead (faster than −1.25 %), 0.4 kg too fast.**
- **Food:** 1,764 kcal every day vs a target of 2,212 → 2,194 (about **−440 kcal a day**). The target dropped mid-week because the weekly weight went down.
- **Workouts:** 360 / 360, 4 / 4 days.
- **Why:** losing too fast. The target rises **2,194 → 2,294 kcal** (+100).

### G: Workout only, Build Strength, missed 2 of 4 days → keep the plan (rule 2)
- **Onboarding:** Workout only; Gym, **Build Strength**, Mon/Tue/Thu/Fri.
- **Workouts:** 216 / 360 reps = **60 %**, which is not below the 60 % limit. **Days done 2 / 4 = 50 %**, which is below 60 %. Missed Tue and Fri.
- **Why:** rule 2 fires on the **days** condition. Adding training to a missed week makes no sense, so the plan stays the same, with a tip that the workout days can be changed in Settings.

### H: Gain weight too slowly, knee at High → eat 100 kcal more (rule 4, sets blocked)
- **Onboarding:** male, 30 y, 178 cm, 70 kg; W+N, goal **gain**; Gym, Build Muscle.
- **Weight:** 70.00 → 70.03 kg = **+0.03 kg (+0.04 %)**. Needed +0.25 % (+0.175 kg). **Far behind (under +0.10 %), short by 0.15 kg.**
- **Joint Health:** knee **High**, so squats were paused on Tue and Fri (planned 36 reps instead of 72). The planned reps were all done (288 / 288).
- **Food:** 7 / 7 days on 2,806 kcal.
- **Why:** a High joint blocks extra sets, but more food is safe. The weight did go up a little, so the step is +100: **2,806 → 2,906 kcal**.

### I: Workout only, Stay Active, Sat + Sun → on track (rule 6)
- **Onboarding:** Workout only; Gym, **Stay Active**, days **Sat + Sun** only.
- **Goal measure:** trained **2 / 2** picked days (needed 80 %), 180 / 180 reps. The extra squat set on Wed (a rest day) is shown as "extra" and doesn't change the plan.
- **Why:** on track, so nothing changes.

### J: Maintain, only 2 weigh-ins → not enough data
- **Onboarding:** male, 30 y, 178 cm, 77 kg; W+N, goal **maintain**.
- **Weight:** **2 / 3** weigh-ins (Mon 77.0, Thu 77.1), so the week can't be judged. For reference, the average 77.03 → 77.05 kg would have been inside ±0.5 kg.
- **Food / workouts:** 7 / 7 days on target; 360 / 360 reps.
- **Why:** the plan stays the same, with a reminder to weigh in Mon / Wed / Fri.

## 4. Near cases: how close each user was to a different result

| User | Result | The edge it was near | What would change it |
|---|---|---|---|
| A | Close, food tip | Over on **3 of 6** days = exactly half | 2 over-days → under half → Close, no change, no tip |
| A | Close | −0.16 % vs −0.25 % | 0.08 kg more loss → On track; 0.05 kg less → far (−0.10 %) → food tip still first |
| B | Close | +3 % vs +5 % | **1 more rep** (36) → On track; challenge going down → far → +1 set |
| C | Behind (far), safety | Health check Yes | Health check No → +1 set (same as E) |
| D | Baseline | Account age 3 days | From 14 Dec, with ≥ 3 weigh-ins and ≥ 4 meal days |
| E | Behind (far), +1 set (kcal at the floor) | −0.04 % vs −0.10 % (close zone) | 0.05 kg more loss → Close, no change; reps < 80 % → no increase |
| F | Too fast (far) | −1.49 % vs −1.25 % (close zone) | 0.2 kg less loss → Close, no change; 0.4 kg less → On track |
| G | Rule 2 | Reps **exactly 60 %**; days 50 % | One more day done (3 / 4 = 75 %) → rule 2 no longer fires on either condition |
| H | Behind (far), +100 kcal | +0.04 % vs +0.10 % (close zone) | 0.05 kg more gain → Close, no change; weight not going up → +150 |
| I | On track | 2 / 2 days | 1 of 2 days (50 %) → Behind (far) |
| J | Not enough data | 2 of 3 weigh-ins | 1 more weigh-in → judged; average change +0.02 kg = On track (maintain) |

## 5. Report history and the monthly report

Week 1 is the account's **first full Mon–Sun week**. Weeks 1–4 form Month 1, Weeks 5–8 form Month 2, and so on. On the
Weekly report page the user can open any finished week, or the month's report:

- **The latest week** is the live report, the only one that can be answered (Accept / Keep / Got it).
- **An older week the user opened** shows the saved report and the answer they gave.
- **An older week never opened** is rebuilt from the saved workouts, meals and weigh-ins, marked "not answered".
  Nothing is written when it is rebuilt.
- **The monthly report** sums up the month: adherence, training days, food days, the average weight from the start
  to the end of the month (judged as the average rate a week, with the same Close-to-goal bands), each week's verdict,
  suggestion and answer. It **never changes the plan**.

The test accounts now have 5 finished weeks (2 Nov – 6 Dec): Month 1 = Weeks 1–4, Month 2 · Week 1 = the latest.
Weeks 1–3 repeat the "week before" pattern with the weight continuing the same trend.

| Account | Month 1 verdict | Why |
|---|---|---|
| A | Close to goal | 82.9 → 82.5 kg over 3 weeks, −0.16 % a week |
| B | Close to goal | 60-s challenge 31 → 34 (+10 % in 3 weeks, about +3 % a week; goal +5 % a week) |
| C | Behind | 80.1 → 80.0 kg, −0.04 % a week |
| E | Behind | 78.2 → 78.0 kg, −0.07 % a week |
| F | Ahead (too fast) | 84.1 → 80.5 kg, −1.43 % a week |
| G | On track | 80 % of the planned reps (12 of 16 days) |
| H | Close to goal | 69.8 → 70.0 kg, +0.10 % a week |
| I | On track | 8 of 8 workout days |
| J | On track | 77.0 → 77.0 kg (maintain) |
| D | — | still in the baseline week (account 3 days old) |

Weight change is counted from Week 1 to Week 4 ("over 3 weeks") because the accounts have no weigh-ins before Week 1.

### K: Gain weight, far behind → eat 100 kcal more AND +1 set (one Accept)
- **Onboarding:** male, 30 y, 178 cm, 68 kg; W+N, goal **gain**; Gym, Build Muscle. Target 2,773 kcal.
- **Weight:** 68.00 → 68.05 kg average (+0.05 kg, +0.07 %), far behind (under +0.10 %); food and workouts on plan.
- **Suggestion:** "Eat 100 kcal more a day: 2,773 → 2,873 kcal. Add 1 set to each exercise: 3 → 4 sets." One Accept
  applies both; Keep my plan declines both. (H is the same case with the knee at High, so its extra set is blocked and only the calories change.)

### The "last week" sentence
"This is your first weekly report." only appears in a user's real Week 1. From Week 2 on, the card says what happened
the week before: "Last week you accepted +1 set and +100 kcal. …" or, if that report was never opened,
"Last week (Week 4): Behind. You didn't open that report, so your plan didn't change."

## 6. What each answer changes

| User | Accept | Keep my plan |
|---|---|---|
| E | My Plan 3 → **4 sets × 12**, marked "Coach" | Nothing changes, report marked "kept" |
| F | Calorie target **2,194 → 2,294** | Nothing changes |
| H | Calorie target **2,806 → 2,906** | Nothing changes |
| K | Calorie target **2,773 → 2,873** and My Plan **4 sets** · Coach | Nothing changes (both parts declined) |
| A, B, C, G, I, J | Only "Got it" (no change offered) | — |
| D | No buttons (baseline) | — |

Accepted changes apply **from the same day**. Workout days are never changed.
