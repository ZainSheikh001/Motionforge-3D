-- Migration 023: injury module pain check-ins (Part A) — run after 022 (on a database without the nutrition
-- module, after 015: it only needs users).
-- Run this in: Supabase SQL Editor → New Query.  BACK UP THE DATABASE FIRST and tell the team.
--
-- Additive: one new table. No existing table or row changes.
--
-- pain_checkins   one row per user, body region and local day (a second check-in that day replaces it):
--                 pain 0–10 and four red-flag answers. Deleted with the account (ON DELETE CASCADE), in the
--                 data export, read only by its owner.

CREATE TABLE IF NOT EXISTS pain_checkins (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date    DATE NOT NULL,
  region        VARCHAR(10) NOT NULL CHECK (region IN ('knee', 'spine', 'shoulder', 'other')),
  score         SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 10),
  sharp_pain    BOOLEAN NOT NULL DEFAULT FALSE,
  swelling      BOOLEAN NOT NULL DEFAULT FALSE,
  numbness      BOOLEAN NOT NULL DEFAULT FALSE,
  pain_at_rest  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pain_checkins_one_per_day UNIQUE (user_id, region, local_date)
);

CREATE INDEX IF NOT EXISTS pain_checkins_user_date ON pain_checkins (user_id, local_date DESC);

ALTER TABLE pain_checkins ENABLE ROW LEVEL SECURITY;

-- per-user policy for Supabase's own API (the FastAPI backend connects directly and filters every query by the
-- signed-in user itself); only created where Supabase's auth.uid() exists
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'pain_checkins' AND policyname = 'pain_checkins_owner') THEN
      EXECUTE 'CREATE POLICY pain_checkins_owner ON pain_checkins USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
