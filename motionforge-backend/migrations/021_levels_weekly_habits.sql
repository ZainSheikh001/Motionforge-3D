-- Migration 021: weekly levels, the weekly review, habit XP (Checkpoint 6b) — run after 020
-- Run this in: Supabase SQL Editor → New Query.  BACK UP THE DATABASE FIRST and tell the team.
--
-- No existing row changes value:
--   xp_events.source CHECK      + 'habit' (the existing sources and every existing event stay as they are)
--   plan_adjustments            field VARCHAR(4 → 8), + 'level' | 'kcal'; the bounds CHECK widened accordingly;
--                               at most ONE weekly-review change per user per week (partial unique index)
--   user_preferences.level      start | build | strong; NULL = derived from the plan's days (no reset)
--   weekly_reviews              one row per user per week: the diagnosis and the "why?" answer

ALTER TABLE xp_events DROP CONSTRAINT IF EXISTS xp_events_source_check;
ALTER TABLE xp_events ADD CONSTRAINT xp_events_source_check
  CHECK (source IN ('session', 'badge', 'challenge', 'backfill', 'revoke', 'habit'));

ALTER TABLE plan_adjustments ALTER COLUMN field TYPE VARCHAR(8);           -- 'level' (widening only)
ALTER TABLE plan_adjustments DROP CONSTRAINT IF EXISTS plan_adjustments_field_check;
ALTER TABLE plan_adjustments ADD CONSTRAINT plan_adjustments_field_check CHECK (field IN ('sets', 'reps', 'level', 'kcal'));
ALTER TABLE plan_adjustments DROP CONSTRAINT IF EXISTS plan_adjustments_delta_check;
ALTER TABLE plan_adjustments ADD CONSTRAINT plan_adjustments_delta_check CHECK (delta IN (-100, -2, -1, 1, 2));
ALTER TABLE plan_adjustments DROP CONSTRAINT IF EXISTS plan_adjustments_bounds_chk;
ALTER TABLE plan_adjustments ADD CONSTRAINT plan_adjustments_bounds_chk CHECK (
  (field = 'sets' AND delta IN (-1, 1)) OR (field = 'reps' AND delta IN (-2, 2)) OR
  (field = 'level' AND delta IN (-1, 1) AND to_value BETWEEN 1 AND 3) OR (field = 'kcal' AND delta = -100));
CREATE UNIQUE INDEX IF NOT EXISTS plan_adjustments_one_weekly_change
  ON plan_adjustments (user_id, week_start) WHERE rule LIKE 'weekly_%';

ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS level VARCHAR(8) CHECK (level IN ('start', 'build', 'strong'));

CREATE TABLE IF NOT EXISTS weekly_reviews (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start  DATE NOT NULL,
  outcome     VARCHAR(12) NOT NULL CHECK (outcome IN ('reduce', 'simplify', 'calories', 'progress', 'keep')),
  message     TEXT NOT NULL,
  inputs      JSONB NOT NULL DEFAULT '{}',
  answer      VARCHAR(12) CHECK (answer IN ('time', 'tired', 'pain', 'motivation', 'other')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, week_start)
);

ALTER TABLE weekly_reviews ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'weekly_reviews' AND policyname = 'weekly_reviews_owner') THEN
      EXECUTE 'CREATE POLICY weekly_reviews_owner ON weekly_reviews USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
