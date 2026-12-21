-- Migration 019: nutrition safety rules + target history — run after 018
-- Run this in: Supabase SQL Editor → New Query.  BACK UP THE DATABASE FIRST and tell the team.
--
-- Additive: two new tables and three new columns with defaults; one CHECK widened (activity level
-- 'sedentary' added). No existing row changes value.
--
-- health_screenings  the exercise pre-participation answers (ACSM 2015 factors), yes / no only
-- target_history     a row whenever the calculated daily targets change, with the day it took effect
-- nutrition_profiles + pregnant_or_breastfeeding (self-declared; targets off), hide_calories

ALTER TABLE nutrition_profiles ADD COLUMN IF NOT EXISTS pregnant_or_breastfeeding BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE nutrition_profiles ADD COLUMN IF NOT EXISTS hide_calories BOOLEAN NOT NULL DEFAULT FALSE;

-- activity level: FAO's lower bound "sedentary" (PAL 1.40) added to light / active / vigorous
ALTER TABLE nutrition_profiles DROP CONSTRAINT IF EXISTS nutrition_profiles_activity_level_check;
ALTER TABLE nutrition_profiles ADD CONSTRAINT nutrition_profiles_activity_level_check
  CHECK (activity_level IN ('sedentary', 'light', 'active', 'vigorous'));

CREATE TABLE IF NOT EXISTS health_screenings (
  user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  currently_active BOOLEAN NOT NULL,   -- planned exercise most weeks for the last 3 months
  symptoms         BOOLEAN NOT NULL,   -- signs / symptoms of cardiovascular, metabolic or renal disease
  known_disease    BOOLEAN NOT NULL,   -- diagnosed cardiovascular, metabolic or renal disease
  answered_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS target_history (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  effective_date  DATE NOT NULL,                       -- the user's local day the targets took effect
  kcal            INTEGER,                             -- NULL while targets are off (pregnancy)
  protein         INTEGER,
  carbs           INTEGER,
  fat             INTEGER,
  fiber           INTEGER,
  inputs          JSONB NOT NULL DEFAULT '{}',         -- weight, goal, activity, … that produced them
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT target_history_user_day_key UNIQUE (user_id, effective_date)
);

ALTER TABLE health_screenings ENABLE ROW LEVEL SECURITY;
ALTER TABLE target_history    ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'health_screenings' AND policyname = 'health_screenings_owner') THEN
      EXECUTE 'CREATE POLICY health_screenings_owner ON health_screenings USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'target_history' AND policyname = 'target_history_owner') THEN
      EXECUTE 'CREATE POLICY target_history_owner ON target_history USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
