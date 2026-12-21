## Injury module: body check, pain check-ins, safer Coach (behind the `injury` flag)

Adds the injury module from "Injury Module v2: Aligned with MotionForge Coach". **Don't merge until reviewed**, and only
after the nutrition PR (this branch already contains it).

### What it adds
- **Body check:** a 14-day form-risk level per region (knee, back, shoulder / elbow), built only from what the engine
  already saves per rep: error time, safety checks, 3-in-a-row flags. Recency-weighted, with a trend.
  - "Not checked" when the camera view can't see a region's safety checks.
  - A first-session summary.
  - "No pain data this week" when the user hasn't checked in.
- **Pain check-ins:** region, 0–10, four warning signs, and for "other" which exercise hurt. Plus:
  - one-time consent;
  - an offline outbox;
  - 12-month retention;
  - included in the data export and deleted with the account.
- **Pause:** pain ≥ 5 or a warning sign pauses the exercises that load that region until a pain-free check-in. Setup
  blocks them and offers safer supported alternatives, or a rest day. My Plan shows a chip. After 7 days:
  "consider seeing a professional".
- **Coach precedence** (one shared gate, both Coach paths):
  1. Pause.
  2. High → −1 set, offered at once and never blocked by "one change a week".
  3. Nutrition guards.
  4. Not enough data.
  5. Progress.

  Medium regions get no increases, also inside a level up ("Squats stay at 2 × 8 while knee form risk is Medium.").
  Paused days don't count as skipped.
- **Screens:** Body check, Recommendations, check-in sheet, consent, the live "3 reps in a row" banner (reads the
  engine's own flags), summary and Dashboard lines.

### Not touched (engine freeze)
Engine, validators, specs, mismatch detection, set tracking, rep counting, scoring, classifier, `form_rules.json`. The
live page: one component placed + one approved text change.

### Database
- **023** `pain_checkins`: on Supabase.
- **024** `pain_checkins.exercise` + `injury_settings`: on Supabase (applied 2026-11-29 after a restore-tested backup).

### Flag
`injury: true` in `src/utils/features.js` (off = everything exactly as before; tested).

### Tests
- Backend: tracker parity (shared fixture JS ↔ Python), precedence, R1–R7, A1–A5, B3, B6, B7 behaviour simulation,
  C1, D1.
- Frontend: region map coverage, parity, wording, outbox, holds.
- QA engine regression: identical.

Docs: `docs/injury-module/` (checkpoints I-A, I-B, I-C, report summary, manual checklist K–O, merge plan).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
