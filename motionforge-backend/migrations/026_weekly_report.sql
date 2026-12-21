-- Migration 026: the deep weekly report (branch feature/weekly-report-deep) — run after 025
-- Run this in: Supabase SQL Editor → New Query, ONLY after the PRs are merged. BACK UP THE DATABASE FIRST.
-- Rollback: migrations/rollback/026_weekly_report_down.sql
--
-- WIDENING only: every existing row stays valid, no value changes.
--   weekly_reviews.outcome      + baseline | safety | adherence | food | behind | ahead | on_track
--                               (reduce | simplify | calories | progress | keep stay allowed)
--   plan_adjustments.delta      + -150 | 100 | 150 (calorie steps; -100 and the sets / reps / level steps stay)
--   plan_adjustments bounds     kcal delta IN (-150, -100, 100, 150) (was -100 only)
--   plan_adjustments_one_weekly_change  one weekly-report change per user, week AND FIELD (was per user and week):
--                               far behind, one report changes the sets and the calories together (2 rows, 1 answer)
-- weight_logs is unchanged (25–350 kg). No new tables or columns.

ALTER TABLE weekly_reviews DROP CONSTRAINT IF EXISTS weekly_reviews_outcome_check;
ALTER TABLE weekly_reviews ADD CONSTRAINT weekly_reviews_outcome_check CHECK (outcome IN (
  'reduce', 'simplify', 'calories', 'progress', 'keep',
  'baseline', 'safety', 'adherence', 'food', 'behind', 'ahead', 'on_track'));

ALTER TABLE plan_adjustments DROP CONSTRAINT IF EXISTS plan_adjustments_delta_check;
ALTER TABLE plan_adjustments ADD CONSTRAINT plan_adjustments_delta_check CHECK (delta IN (-150, -100, -2, -1, 1, 2, 100, 150));
ALTER TABLE plan_adjustments DROP CONSTRAINT IF EXISTS plan_adjustments_bounds_chk;
ALTER TABLE plan_adjustments ADD CONSTRAINT plan_adjustments_bounds_chk CHECK (
  (field = 'sets' AND delta IN (-1, 1)) OR (field = 'reps' AND delta IN (-2, 2)) OR
  (field = 'level' AND delta IN (-1, 1) AND to_value BETWEEN 1 AND 3) OR
  (field = 'kcal' AND delta IN (-150, -100, 100, 150)));

DROP INDEX IF EXISTS plan_adjustments_one_weekly_change;
CREATE UNIQUE INDEX IF NOT EXISTS plan_adjustments_one_weekly_change
  ON plan_adjustments (user_id, week_start, field) WHERE rule LIKE 'weekly_%';
