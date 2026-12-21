# Injury module: manual test checklist

**For:** testers. Use a test build with the `injury` flag ON (`src/utils/features.js`), against a test database,
**never Supabase production**. Tick each row; note the build and the date.

**Setup:**
- a fresh user (U1);
- a user with ≥ 3 saved squat sessions (U2);
- the demo account after `refresh_demo_dates.py` (D).

## K. Body check states

| # | Steps | Expected |
|---|---|---|
| K1 | U1, no workouts → Body check | "Complete 2 workouts to see your body check" + Start Workout |
| K2 | U1 after ONE workout | "Your first session" card: region + level + top fault in plain words, "Complete 1 more workout…" |
| K3 | U2 (≥ 2 sessions, front view) | Body figure coloured by level, overall level + trend, 3 region cards, "Based on N sessions in 14 days" |
| K4 | Region card | "Top: knee caved in on X of Y squat reps this week" (or "in the last 14 days") |
| K5 | Squats filmed from the side only | Knee card "Not checked · Knee not checked: front view needed"; overall says "in the regions that were checked" |
| K6 | No check-in in 7 days | "No pain data this week…" card with Check in |
| K7 | Footer on every injury screen | "General training guidance, not medical advice. Stop and consult a professional if you feel pain." |
| K8 | Wording everywhere | "form risk" / "body check"; never "injury detected" |

## L. Check-ins and consent

| # | Steps | Expected |
|---|---|---|
| L1 | First check-in ever | Consent screen (what is stored, why, export, delete, 12-month deletion). "Not now" closes, nothing saved |
| L2 | "I agree" | The check-in form opens; consent is in Export my data (`injury_consent`) |
| L3 | After a session | The quick check-in opens once (≈ 5 s, Skip works, no auto-close) |
| L4 | Region "Other" | "Which exercise hurt?" picker appears |
| L5 | Offline (DevTools → Offline) → Save | "Saved on this device: it will sync when you're online"; back online → it syncs (Body check updates) |
| L6 | 65+ user, or injury history "ghutna dard" → Start squats | "How does it feel today?" check-in before the session |
| L7 | A check-in older than 12 months (test DB), any user | Deleted on backend restart or on the day's first check-in by anyone |
| L8 | Queue a check-in offline, make the server reject it (e.g. a date in the future), go online | Toast "A pain check-in wasn't saved" with the region, date and reason; it leaves the outbox |

## M. Pause and banner

| # | Steps | Expected |
|---|---|---|
| M1 | Check in knee 6 | Squats paused: Body check "Paused: squat (Knee) for 0 days…", Setup Start disabled + "How is it now? Check in" + safer options |
| M2 | Check in knee 4 | Still paused (3–4 keeps a pause) |
| M3 | Check in knee 1 | Pause ends |
| M4 | A warning sign (e.g. swelling) | High + "Please see a medical professional…" + pause |
| M5 | A pause 7+ days old (test DB date) | "Still paused after N days: consider seeing a professional." |
| M6 | My Plan with a paused exercise today | Chip "Paused (knee) until a pain-free check-in · Check in" |
| M7 | Everything in today's plan paused | Setup: "Everything in today's plan is paused. Take a rest day, or try a safer option" + supported alternatives |
| M8 | Live workout, the same fault on 3 reps in a row | Banner "Knee caving on 3 reps: slow down or end the set"; Slow down hides it; End set ends the set |
| M9 | Live page at high form risk | "High form risk: consider resting or reducing intensity." |

## N. Coach precedence (R1–R7, A1–D1)

| # | Steps | Expected |
|---|---|---|
| N1 | Pause + Coach / weekly review | "Stop squats today… paused until you check in pain-free"; no plan change used |
| N2 | Region High | −1 set offered at once (also mid-week, also for weekly-review users); approve works even after another change this week |
| N3 | Region Medium, ready to progress | No +2 reps for that region's exercises (Coach: "no increase while your knee form risk is Medium") |
| N4 | Medium + a level up (D) | "Level up: Start → Build… Squats stay at 2 × 8 while knee form risk is Medium."; after approving, squats keep 2 × 8 while the knee is Medium |
| N5 | A week with paused days | The "< 60 % of sessions" step leaves the paused days out |
| N6 | Habit XP / check-ins | Check-ins earn no XP; a pause never counts against "planned session done" |
| N7 | "I'll manage my own plan" user | −1 set / holds shown as insights (no Approve); pauses still apply |
| N8 | Flag OFF | Coach, weekly review, My Plan and Setup behave exactly as before |

## O. Demo (D)

| # | Steps | Expected |
|---|---|---|
| O1 | Body check | Knee Medium (~35), back / shoulder Low, "knee caved in on 21 of 48 squat reps this week" |
| O2 | My Plan weekly review (flag on) | The R1 level-up message |
| O3 | No pain check-ins left from rehearsals; consent already given | First check-in opens the form directly |
