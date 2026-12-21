-- Migration 008: session outcome (what the summary showed) — run after 007
-- Run this in: Supabase SQL Editor → New Query
--
-- outcome: completed · needs_work · wrong_exercise · no_movement · too_short
-- (frontend utils/sessionScoring.js). Only 'completed' sessions get status 'completed' and
-- count toward the dashboard, analytics and streaks. overall_score may be NULL ("No score":
-- no rep attempts) — analytics ignore NULL scores, they are never stored as 0 or 100.

ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS outcome        VARCHAR(20);
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS outcome_reason VARCHAR(24);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_sessions_outcome_check') THEN
    ALTER TABLE workout_sessions ADD CONSTRAINT workout_sessions_outcome_check
      CHECK (outcome IS NULL OR outcome IN ('completed', 'needs_work', 'wrong_exercise', 'no_movement', 'too_short'));
  END IF;
END $$;
