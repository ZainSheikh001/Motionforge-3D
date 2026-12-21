-- Migration 018: daily targets, Journey weight log, Adaptive Coach plan adjustments — run after 017
-- Run this in: Supabase SQL Editor → New Query.  BACK UP THE DATABASE FIRST (Phase 5 rule).
--
-- Additive only: three new tables, no existing table or row is changed.
--
-- nutrition_profiles  inputs for the daily targets (sex is optional — 'unspecified' = prefer not to
--                     say), activity level, goal, and the user's own overrides (NULL = calculated)
-- weight_logs         one weight per user per local day (idempotent upsert)
-- plan_adjustments    the Coach's proposals and their audit trail: old → new, reason, the inputs
--                     behind it, when it was proposed / approved / rejected / undone. Only the plan's
--                     target sets / reps change; the exercise engine never reads this table.

CREATE TABLE IF NOT EXISTS nutrition_profiles (
  user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sex              VARCHAR(12) NOT NULL DEFAULT 'unspecified'
                     CHECK (sex IN ('male', 'female', 'unspecified')),
  activity_level   VARCHAR(12) CHECK (activity_level IN ('light', 'active', 'vigorous')),   -- NULL = suggested
  goal             VARCHAR(10) CHECK (goal IN ('lose', 'maintain', 'gain')),                -- NULL = suggested
  kcal_override    INTEGER CHECK (kcal_override BETWEEN 800 AND 6000),
  protein_override INTEGER CHECK (protein_override BETWEEN 10 AND 400),
  carbs_override   INTEGER CHECK (carbs_override BETWEEN 0 AND 900),
  fat_override     INTEGER CHECK (fat_override BETWEEN 0 AND 300),
  fiber_override   INTEGER CHECK (fiber_override BETWEEN 0 AND 120),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS weight_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date  DATE NOT NULL,
  kg          NUMERIC(5,1) NOT NULL CHECK (kg BETWEEN 25 AND 350),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT weight_logs_user_day_key UNIQUE (user_id, local_date)
);

CREATE TABLE IF NOT EXISTS plan_adjustments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start   DATE NOT NULL,                        -- the user's local Monday of the proposal
  exercise     VARCHAR(40) NOT NULL,
  field        VARCHAR(4) NOT NULL CHECK (field IN ('sets', 'reps')),
  delta        SMALLINT NOT NULL CHECK (delta IN (-2, -1, 1, 2)),
  from_value   SMALLINT NOT NULL,
  to_value     SMALLINT NOT NULL,
  rule         VARCHAR(16) NOT NULL,                 -- struggling | ready
  reason       TEXT NOT NULL,
  inputs       JSONB NOT NULL DEFAULT '{}',          -- the numbers behind the proposal (snapshot)
  status       VARCHAR(10) NOT NULL DEFAULT 'proposed'
                 CHECK (status IN ('proposed', 'approved', 'rejected', 'undone', 'expired')),
  events       JSONB NOT NULL DEFAULT '[]',          -- audit trail [{action, at}]
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ,
  undone_at    TIMESTAMPTZ,
  CONSTRAINT plan_adjustments_bounds_chk CHECK ((field = 'sets' AND delta IN (-1, 1)) OR (field = 'reps' AND delta IN (-2, 2))),
  CONSTRAINT plan_adjustments_one_per_week UNIQUE (user_id, exercise, week_start)
);
CREATE INDEX IF NOT EXISTS idx_plan_adjustments_user ON plan_adjustments (user_id, status);

-- Row-level security, like 016: the backend connects directly and scopes every query by user; RLS keeps
-- these rows private from Supabase's PostgREST API.
ALTER TABLE nutrition_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE weight_logs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_adjustments   ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'nutrition_profiles' AND policyname = 'nutrition_profiles_owner') THEN
      EXECUTE 'CREATE POLICY nutrition_profiles_owner ON nutrition_profiles USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'weight_logs' AND policyname = 'weight_logs_owner') THEN
      EXECUTE 'CREATE POLICY weight_logs_owner ON weight_logs USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'plan_adjustments' AND policyname = 'plan_adjustments_owner') THEN
      EXECUTE 'CREATE POLICY plan_adjustments_owner ON plan_adjustments USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
