-- Migration 007: session record fields + analytics indexes
-- Run this in: Supabase SQL Editor → New Query
-- Requires: 003_create_sessions_tables.sql
--
-- One workout_sessions row per completed exercise run (POST /sessions/complete), with one
-- exercise_sets row and its rep_data rows. Only per-rep / per-session summaries are stored —
-- never landmarks, angle streams or video. Timestamps are stored in UTC; `timezone` is the
-- user's IANA zone at the time, used to bucket days / weeks in their local calendar.

ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS client_session_id  UUID;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS exercise_type      VARCHAR(40);
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS timezone           VARCHAR(64) DEFAULT 'UTC';
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS camera_view        VARCHAR(16);
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS active_seconds     INTEGER DEFAULT 0;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS reps_valid         INTEGER DEFAULT 0;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS reps_rejected      INTEGER DEFAULT 0;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS accuracy_best_rep  DECIMAL;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS status             VARCHAR(16) DEFAULT 'completed';
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS plan_date          DATE;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS plan_week          INTEGER;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS reps_target        INTEGER;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS rejected_reasons   JSONB DEFAULT '{}';
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS error_counts       JSONB DEFAULT '{}';
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS mismatch_episodes  JSONB DEFAULT '[]';
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS injury_summary     JSONB;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS app_version        VARCHAR(32);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_sessions_client_session_id_key') THEN
    ALTER TABLE workout_sessions ADD CONSTRAINT workout_sessions_client_session_id_key UNIQUE (client_session_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_sessions_status_check') THEN
    ALTER TABLE workout_sessions ADD CONSTRAINT workout_sessions_status_check
      CHECK (status IN ('completed', 'incomplete'));
  END IF;
END $$;

ALTER TABLE rep_data ADD COLUMN IF NOT EXISTS valid            BOOLEAN DEFAULT TRUE;
ALTER TABLE rep_data ADD COLUMN IF NOT EXISTS rejected_reason  VARCHAR(40);
ALTER TABLE rep_data ADD COLUMN IF NOT EXISTS key_metric       DECIMAL;
ALTER TABLE rep_data ADD COLUMN IF NOT EXISTS side             VARCHAR(8);
ALTER TABLE rep_data ADD COLUMN IF NOT EXISTS attempt_index    INTEGER;   -- order of attempts, rejected included
ALTER TABLE rep_data ADD COLUMN IF NOT EXISTS extra            JSONB;     -- a few named scalars, e.g. squat min_hip_angle
-- (errors_detected JSONB already exists: [{ key, first_ms, peak_severity, duration_ms }])

CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_started
  ON workout_sessions (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_exercise_started
  ON workout_sessions (user_id, exercise_type, started_at);
CREATE INDEX IF NOT EXISTS idx_rep_data_set_id ON rep_data (set_id);
CREATE INDEX IF NOT EXISTS idx_injury_flags_session_id ON injury_flags (session_id);
