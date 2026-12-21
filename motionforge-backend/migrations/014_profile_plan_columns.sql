-- Migration 014: profile plan columns — run after 013
-- Run this in: Supabase SQL Editor → New Query
--
-- workout_goal, days_per_week and workout_plan are used by the profile model
-- (app/profiles/models.py) but were added to Supabase by hand, so a database built only from
-- migrations/ was missing them (GET /profile/me → 500). Types and defaults match the live
-- Supabase columns (information_schema, 2026-10-16). Safe to re-run: existing columns are left
-- as they are.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS workout_goal  VARCHAR(20) DEFAULT 'strength';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS days_per_week INTEGER     DEFAULT 4;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS workout_plan  JSONB;
