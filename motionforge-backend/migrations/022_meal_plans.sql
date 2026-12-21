-- Migration 022: meal plans (Checkpoint 6c) — run after 021
-- Run this in: Supabase SQL Editor → New Query.  BACK UP THE DATABASE FIRST and tell the team.
--
-- Additive; no existing row changes value:
--   user_preferences.cuisines CHECK   + cuisines without a meal pack yet (the plan then shows Global basics + a message)
--   user_preferences.meal_split       the user's own daily split (NULL = breakfast 25 / lunch 35 / snack 10 / dinner 30)
--   meal_plans                        the meals a user chose (Swap) per day, and the last plan shown (variety)
--   template_feedback                 per-template picks and "Don't suggest again"
-- The meal templates themselves are code (app/meals/catalog.py: food ids + portions; nutrition from food_items).

ALTER TABLE user_preferences DROP CONSTRAINT IF EXISTS user_preferences_cuisines_chk;
ALTER TABLE user_preferences ADD CONSTRAINT user_preferences_cuisines_chk CHECK (cuisines <@ ARRAY[
  'south_asian', 'global_basics', 'middle_eastern', 'east_asian', 'mediterranean', 'west_african', 'latin_american'
]::TEXT[]);
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS meal_split JSONB;

CREATE TABLE IF NOT EXISTS meal_plans (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date  DATE NOT NULL,
  fixed       JSONB NOT NULL DEFAULT '{}',
  shown       JSONB NOT NULL DEFAULT '{}',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, local_date)
);

CREATE TABLE IF NOT EXISTS template_feedback (
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id  VARCHAR(40) NOT NULL,
  picks        INTEGER NOT NULL DEFAULT 0 CHECK (picks >= 0),
  hidden       BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, template_id)
);

ALTER TABLE meal_plans        ENABLE ROW LEVEL SECURITY;
ALTER TABLE template_feedback ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meal_plans' AND policyname = 'meal_plans_owner') THEN
      EXECUTE 'CREATE POLICY meal_plans_owner ON meal_plans USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'template_feedback' AND policyname = 'template_feedback_owner') THEN
      EXECUTE 'CREATE POLICY template_feedback_owner ON template_feedback USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
