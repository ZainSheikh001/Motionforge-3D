-- Migration 020: nutrition layer + "Set up nutrition" preferences (Checkpoint 6a) — run after 019
-- Run this in: Supabase SQL Editor → New Query.  BACK UP THE DATABASE FIRST and tell the team.
--
-- Additive: one new table. No existing table or row changes. A user without a row has the nutrition layer
-- OFF (existing users keep their Phase 5 experience exactly as it is).
--
-- user_preferences   nutrition layer on / off, set-up progress, cuisines + diet rules (never inferred),
--                    routine and the suggested workout window, coaching style (guided | self)

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  nutrition_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
  setup_done         BOOLEAN NOT NULL DEFAULT FALSE,
  setup_steps        TEXT[]  NOT NULL DEFAULT '{}',            -- steps saved so far: goal | food | routine | window
  cuisines           TEXT[]  NOT NULL DEFAULT '{}',            -- south_asian | global_basics
  diet_rules         TEXT[]  NOT NULL DEFAULT '{}',            -- halal | vegetarian | no_beef | no_pork
  allergies          TEXT[]  NOT NULL DEFAULT '{}',            -- common allergens + the user's own words
  wake_time          TIME,
  work_start         TIME,
  work_end           TIME,                                     -- may be earlier than work_start (night shift)
  meal_times         TIME[]  NOT NULL DEFAULT '{}',
  workout_time       TIME,                                     -- preferred
  workout_window     JSONB,                                    -- {start, end, reason, edited}
  coaching_style     VARCHAR(8) NOT NULL DEFAULT 'guided' CHECK (coaching_style IN ('guided', 'self')),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT user_preferences_cuisines_chk CHECK (cuisines <@ ARRAY['south_asian', 'global_basics']::TEXT[]),
  CONSTRAINT user_preferences_diet_chk CHECK (diet_rules <@ ARRAY['halal', 'vegetarian', 'no_beef', 'no_pork']::TEXT[]),
  CONSTRAINT user_preferences_steps_chk CHECK (setup_steps <@ ARRAY['goal', 'food', 'routine', 'window']::TEXT[]),
  CONSTRAINT user_preferences_meals_chk CHECK (cardinality(meal_times) <= 6),
  CONSTRAINT user_preferences_allergies_chk CHECK (cardinality(allergies) <= 20)
);

ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_preferences' AND policyname = 'user_preferences_owner') THEN
      EXECUTE 'CREATE POLICY user_preferences_owner ON user_preferences USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
