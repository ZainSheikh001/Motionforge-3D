# Injury module: merge plan

**For:** the team member who merges `feature/injury-module` after the nutrition module. **Don't merge before the
nutrition PR is in `main`.**

## State (2026-11-29)

| | |
|---|---|
| `main` | Still `da7efd6`: the nutrition PR is **not** merged yet |
| `feature/injury-module` | Contains the approved nutrition head (`9c34a58`, merged in as `97dcdda`) + injury Parts A–C |
| Migrations on Supabase | 016–024 applied (024 on 2026-11-29, after the restore-tested backup `2026-11-29T124141Z`) |

## Steps

1. **Nutrition first:** merge the nutrition PR into `main` (its own merge guide: `docs/nutrition_merge_guide.md`).
2. **Bring `main` into the injury branch:**
   ```
   git checkout feature/injury-module
   git fetch origin
   git merge origin/main
   ```
   It should change nothing: the nutrition commits are already here. If Git reports conflicts, keep the injury side
   where both added lines (as in `export.py`).
3. **Test on the branch:**
   - backend `venv/Scripts/python -m pytest`;
   - frontend `npm test`, `npm run test:qa` (the same 4 D-4 failures only), `npm run build`.
4. **Migration 024 on Supabase:** done on 2026-11-29.
   - Backup restore-tested first.
   - Verified: the column, the table, RLS on, and every existing table's row count unchanged.
5. **Open the PR:** `feature/injury-module` → `main`, with `docs/injury-module/pr-description.md`. Don't merge until
   reviewed.
6. **Merge day:**
   - back up again;
   - merge the PR;
   - deploy the backend, then the frontend.
7. **Turn on the flag:** `injury: true` in `src/utils/features.js`, then rebuild and deploy.
   - `injuryRisk` can stay on: with `injury` on, `/injury` goes to the new body check and the old menu item is hidden.
   - `chatbot` stays off.
8. **Smoke test:**
   - sign in → Body check;
   - a check-in (consent screen first);
   - Setup shows a pause after pain 6;
   - Settings → Privacy → Export contains `pain_checkins` and `injury_consent`.
9. **Manual checklist:** `docs/injury-module/manual-checklist.md`, sections K–O.
10. **Retention:** automatic. Check-ins older than 12 months are deleted for everyone once a day, on backend startup
    and on the first check-in of the day.

## Demo (evaluation day)

`scripts/refresh_demo_dates.py` (after a backup, ON the evaluation day, as in the nutrition merge guide) covers the
injury demo data:

| Item | How |
|---|---|
| Knee Medium | The seed's squat sets carry the knee faults, filmed front-on so the knee is checked |
| Check-ins cleared | `DELETE FROM pain_checkins` for the demo only |
| Consent given | The seed calls `POST /injury/consent` (migration 024 is on Supabase) |
| R1 message shown | With the `injury` flag on, the weekly review says "Squats stay at 2 × 8 while knee form risk is Medium." |

Tested locally twice: 21 sessions, no duplicates, XP ledger = cache.
