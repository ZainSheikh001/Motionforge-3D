-- Rollback of migration 026 (the deep weekly report): back to the 021 rules.
-- Rows that only the new report can write (new outcomes, calorie steps other than -100) would break the old CHECKs,
-- so they are removed first. Their calorie change, if approved, stays in nutrition_profiles.kcal_override (undo it in
-- the app BEFORE rolling back if needed). Everything else is untouched. Run in one transaction:
BEGIN;
DELETE FROM plan_adjustments WHERE field = 'kcal' AND delta <> -100;
DELETE FROM weekly_reviews WHERE outcome NOT IN ('reduce', 'simplify', 'calories', 'progress', 'keep');
-- a two-part weekly change (sets + kcal) → keep the sets row only, so the old one-per-week index fits
DELETE FROM plan_adjustments k WHERE k.rule LIKE 'weekly_%' AND k.field = 'kcal' AND EXISTS (
  SELECT 1 FROM plan_adjustments o WHERE o.user_id = k.user_id AND o.week_start = k.week_start
    AND o.rule LIKE 'weekly_%' AND o.id <> k.id);
DROP INDEX IF EXISTS plan_adjustments_one_weekly_change;
CREATE UNIQUE INDEX plan_adjustments_one_weekly_change ON plan_adjustments (user_id, week_start) WHERE rule LIKE 'weekly_%';

ALTER TABLE weekly_reviews DROP CONSTRAINT IF EXISTS weekly_reviews_outcome_check;
ALTER TABLE weekly_reviews ADD CONSTRAINT weekly_reviews_outcome_check
  CHECK (outcome IN ('reduce', 'simplify', 'calories', 'progress', 'keep'));

ALTER TABLE plan_adjustments DROP CONSTRAINT IF EXISTS plan_adjustments_delta_check;
ALTER TABLE plan_adjustments ADD CONSTRAINT plan_adjustments_delta_check CHECK (delta IN (-100, -2, -1, 1, 2));
ALTER TABLE plan_adjustments DROP CONSTRAINT IF EXISTS plan_adjustments_bounds_chk;
ALTER TABLE plan_adjustments ADD CONSTRAINT plan_adjustments_bounds_chk CHECK (
  (field = 'sets' AND delta IN (-1, 1)) OR (field = 'reps' AND delta IN (-2, 2)) OR
  (field = 'level' AND delta IN (-1, 1) AND to_value BETWEEN 1 AND 3) OR (field = 'kcal' AND delta = -100));
COMMIT;
