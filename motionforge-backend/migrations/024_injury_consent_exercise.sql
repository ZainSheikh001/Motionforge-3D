-- Migration 024: injury module, Part C — run after 023.
-- Run this in: Supabase SQL Editor → New Query.  BACK UP THE DATABASE FIRST and tell the team.
--
-- Additive: one new column, one new table. No existing row changes.
--
-- pain_checkins.exercise   region "other": which exercise hurt (that exercise is paused, A5)
-- injury_settings          the one-time consent before the first pain check-in (what is stored, why, export, delete)

ALTER TABLE pain_checkins ADD COLUMN IF NOT EXISTS exercise VARCHAR(40);

CREATE TABLE IF NOT EXISTS injury_settings (
  user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  consent_at       TIMESTAMPTZ NOT NULL,
  consent_version  SMALLINT NOT NULL DEFAULT 1,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE injury_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'injury_settings' AND policyname = 'injury_settings_owner') THEN
      EXECUTE 'CREATE POLICY injury_settings_owner ON injury_settings USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
