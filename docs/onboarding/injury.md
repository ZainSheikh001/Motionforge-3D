# Injury module (merged 30 Nov 2026; flag `injury` = true)

BE = `motionforge-backend/app/injury`. Report text: docs/injury-module/report-summary.md; checkpoints IA / IB / IC in
the same folder. Wording rule: "form risk" / "body check", never "injury detected". The footer on every screen:
"General training guidance, not medical advice. Stop and consult a professional if you feel pain."

## 1. Region score per session (`tracker.py:71-113`, constants `catalog.py:10-22`)
```
score = min(100, 100 × t_error / t_active + 50 × t_high / t_active + 20 × flags)      (tracker.py:109)
```
- **t_error:** that region's per-rep error `duration_ms` (capped at the rep's length).
- **t_high:** the same, for the exercise's safety checks only.
- **t_active:** `active_seconds`. Sessions under 20 s and posture sessions are skipped.
- **flags:** the same error on 3 reps in a row (2 for a region in the user's injury history), once per streak.
  `different_movement` reps are skipped.
- **Regions:** knee, spine ("back"), shoulder ("shoulder / elbow"). The key → region map is `catalog.py:47`
  (frontend mirror: `utils/constants.js` `INJURY_REGION_OF_KEY` `:541`).
- **Weights 100 / 50 / 20:** DESIGN CHOICE (report-summary.md "Design choices").

## 2. Over 14 days, levels, trend
- **Window:** 14 days (`TRACKER_WINDOW_DAYS`); recency weight `0.5^(age_days / 7)` (`RECENCY_HALF_LIFE_DAYS` 7,
  `tracker.py:235`); region score = weighted mean (`:247`).
- **Levels:** ≤ 30 Low, ≤ 60 Medium, > 60 High (`catalog.py:12-13`); the overall level is the worst region.
- **Trend:** newer half vs older half; < 5 points = steady.
- **Minimum data:** < 2 sessions → "not enough data"; 1 session → its own "first session" summary.
- **Camera-view rule:** squat knee is counted from the FRONT view only (`REGION_VIEWS`, `catalog.py:82-84`).
  Otherwise the screen says "Knee not checked: front view needed" and the session isn't counted for that region
  (checkpoint-IC B3).
- **Injury history:** words in `profiles.injury_history`, English + Roman Urdu (ghutna, kamar, gardan, kandha;
  never "qamar") → a stricter 2-in-a-row flag (`tracker.py:13-41`).

## 3. Pain check-ins (`tracker.py:168-188`; table `pain_checkins`, migrations 023 / 024)
| Check-in (last 7 days unless stated) | Result |
|---|---|
| Any red flag (sharp pain, swelling, numbness / tingling, pain at rest) | High + "please see a medical professional" + pause |
| Score ≥ 5 | High (7 days) + pause |
| The two latest both ≥ 3 | High + "consider seeing a professional" |
| Latest 3–4 | at least Medium |
| 0–2 | no change; counts as pain-free |

- **Source:** Silbernagel et al. 2007 pain-monitoring model (`catalog.PAIN_SOURCE` `:32`). Treating 5 as High is
  stricter than the model (DESIGN CHOICE).
- **Pause:** lasts until a pain-free check-in (0–2, no red flag). A 3–4 check-in keeps it. After 7 days paused →
  "consider seeing a professional" (`PRO_PROMPT_DAYS` `:85`).
- **Region "other":** pauses the exercise the user names (checkpoint-IC A5).
- **Consent:** once, before the first check-in (409 without it). Check-ins are deleted after 12 months, purged daily
  (`RETENTION_DAYS` 365, `:86`).
- **XP:** check-ins never touch the XP ledger. A skipped check-in = unknown, never pain-free.

## 4. What each level does to the plan
| State | Effect |
|---|---|
| Pause (pain ≥ 5 or red flag) | Every exercise loading that region is paused. Start is disabled on Setup; safer alternatives are offered. It costs no XP and no plan progress, and paused days aren't "skipped" |
| High | −1 set for exercises loading that region (at 2 sets: hold), offered at once, also mid-week |
| Recovering (after High) | No increases until 2 weeks at Low AND a pain-free check-in |
| Medium | No increases for that region's exercises. A level up is still offered, but those exercises stay put ("Squats stay at 2 × 8 while knee form risk is Medium.") |
| Low | No effect |

**Exercise → regions** (`catalog.py:67-75`, DESIGN CHOICE):

| Exercise | Regions |
|---|---|
| Squat | knee, back |
| Push-up | back, shoulder |
| Row | back, shoulder |
| Side bend | back |
| Curl | shoulder / elbow |

## 5. Precedence (most cautious wins) and the ONE gate
**Order:**
1. Pause.
2. Region High → −1 set (recovering / Medium → hold increases).
3. Nutrition guards → hold.
4. Not enough data → no suggestion.
5. Progress, which the user approves.

**Sources:** `coaching.py:1-13`; report-summary.md "Coach precedence".

**The gate:**
- `gate()` in BE `app/injury/coaching.py:138-156` returns pause / reduce / hold or None.
- Both Coach paths use it:
  - per exercise: `coach/rules.py:162-165`, `coach/service.py:170`;
  - weekly review: `coach/weekly_service.py:77-80`.
- Only with the flag on (the app sends `injury: true`). With the flag off, both paths are unchanged
  (checkpoint-IB §3).
- Safety reductions are never blocked by "one change a week".

## 6. Live page
- **Banner** (`components/injury/LiveFlagBanner.jsx`): "Knee caving on 3 reps: slow down or end the set". It reads the
  engine's own `sessionInjury` flags. It is the only addition to LiveWorkoutPage (`:28`, `:1161`), plus the text
  "High form risk: consider resting or reducing intensity." (`:1167`).
- **Live tracker:** `utils/injuryRisk.js` (+5 per cue, +10 safety, +20 for 3 in a row) is a SEPARATE older score,
  saved as `record.injury`. The body check doesn't use it for levels (checkpoint-IA §I0).

## 7. Demo
After `refresh_demo_dates.py`:
- knee Medium (~35): "knee caved in on 21 of 48 squat reps this week";
- back and shoulder Low;
- consent given;
- no check-ins;
- the weekly review shows the level-up message with the squat hold (checkpoint-IB §4, merge-plan.md).
