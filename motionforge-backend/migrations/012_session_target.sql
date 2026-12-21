-- Migration 012: sets / target the live workout followed — run after 011
-- Run this in: Supabase SQL Editor → New Query
--
-- target: { sets, reps, rest_s } from Workout Setup (NULL = free workout and older sessions)
-- sets_completed, target_reached, rest_seconds_total (rest is part of duration_seconds;
-- active_seconds never includes it). The target only decides WHEN a session ends: outcome,
-- XP, badges, challenges and analytics are computed exactly as for a manually ended session.

ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS target             JSONB;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS sets_completed     INTEGER;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS target_reached     BOOLEAN;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS rest_seconds_total INTEGER;
