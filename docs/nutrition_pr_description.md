## Nutrition module (Phases 0–6c)

Adds the nutrition module to MotionForge, behind feature flags (`nutrition`, `journey`, `nutritionLayer`, `mealPlans`
in `src/utils/features.js`). Existing users keep today's app until they switch "Track nutrition" on. **Not to be merged
until the team has reviewed it.**

### What's in it, by phase

| Phase | What it adds |
|---|---|
| 0–3 | Data, the nutrition table (63 foods, sourced), food photo recognition in the browser (YOLOv8n-seg + CLIP / SigLIP); photos never leave the browser |
| 4–4b | Food log: photo, text or both; plate- or coin-based portions; edit / delete; offline outbox; biryani-or-pulao question; models hosted on Supabase (SHA-256 checked); meals in the data export; cross-origin isolation |
| 5 | Daily targets (Mifflin-St Jeor, FAO, NHLBI, ISSN, IOM; every number sourced), Journey (weight, eaten vs target, workout calories from 2024 Compendium METs), Adaptive Coach (±1 set / ±2 reps, approve + undo) |
| 5b | Safety rules: health check (ACSM 2015 factors), under 18, 65+, BMI < 18.5, pregnancy, hide calories, neutral wording, target history, demo account |
| 6a | Nutrition switch (off for existing users), Set up nutrition (goal, food, routine → workout window), "I'll manage my own plan", non-blocking fuel check |
| 6b | Weekly levels Start / Build / Strong (layer-on + Guided only), diagnose-then-act weekly review (one change a week, approve + undo), habit XP (consistency only, own source ids, existing XP unchanged) |
| 6c | Meal plans: 60 templates built only from the food table, plans that follow each user's cuisine, diet and allergy choices; Swap, What should I eat, I ate something else |

### Not touched (engine freeze)
The exercise engine, validators, rep counting, scoring, the existing XP rules, sessions, and the onboarding steps.

### Database
Migrations **016–022**, all additive and already applied on Supabase (each after a backup from 019 on). See
`docs/nutrition_merge_guide.md`. Checked again on merge day (2026-11-29, read-only): every table / column present,
the 63 foods seeded, `habit` allowed as an XP source, RLS on for every table. The injury module's 023 / 024 are also
on Supabase; `main`'s code doesn't use them. Merge-day backup: `2026-11-29T125336Z`, restore-tested (27 tables, all
row counts match).

### Since the last review
- **Habit XP fix:** +15 per planned **session** done (its last planned set reached), as agreed in
  `nutrition_v2_plan.md` 6b-3. It was +15 per set. The weekly cap (150) is unchanged; there were no habit rows on
  Supabase, so no live XP changes. Test: `test_habit_plan_xp_is_per_planned_session_not_per_set`.
- **Hosting headers:** `motionforge-frontend/vercel.json` (Vercel) and `public/_headers` + `public/_redirects`
  (Netlify / Cloudflare Pages) send the two cross-origin isolation headers (guide, section 3).

### Tests (final run, 2026-11-29)
| Suite | Result |
|---|---|
| Backend `pytest` (incl. `tests/qa`, 190) | **450 / 450** |
| Frontend `npm test` | **293 / 293** |
| QA `npm run test:qa` | 439 / 443: the same 4 known D-4 `UF-bound-end` failures as `main` |
| Build | OK (`dist/` has `_headers` and `_redirects`) |
| Engine files vs `main` | identical (specs, validator, session, mismatch, set tracker, scoring, classifier, form rules, Live page) |

Manual checklists: `docs/nutrition-manual-test-checklist.md`, `docs/phase5-manual-test-checklist.md` (sections A–J).
Reports: `ml-pipeline/food/reports/` (latest: `phase6c_report.md`).

### Before deploying
- The frontend host must send `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp` (ready-made for Vercel / Netlify / Cloudflare Pages; nginx lines in the
  guide).
- The four flags must be on.
- Then follow the merge-day checklist in `docs/nutrition_merge_guide.md`.

### Demo
`demo@motionforge.local` (password shared privately). On the evaluation day, run `scripts/refresh_demo_dates.py`
(guide, section 5).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
