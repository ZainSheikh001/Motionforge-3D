-- Migration 011: Athlete-mode performance metrics — run after 010
-- Run this in: Supabase SQL Editor → New Query
--
-- athlete_metrics: { reps_per_min, consistency_pct, fatigue: { first_third_accuracy,
--   last_third_accuracy, drop, message }, challenge: { duration_s, score, personal_best,
--   previous_best, new_best } } — computed on the device from the per-rep data
--   (frontend utils/athleteMetrics.js). NULL for Gym / Posture sessions and older rows.

ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS athlete_metrics JSONB;
