-- Migration 010: store session / gamification timestamps as TIMESTAMPTZ — run after 009
-- Run this in: Supabase SQL Editor → New Query
--
-- The columns held naive UTC values (TIMESTAMP). They become TIMESTAMPTZ, interpreting the
-- existing values as UTC (no data changes, only the type). The API returns ISO 8601 with 'Z';
-- local days / weeks still use each session's own `timezone` (e.g. Asia/Karachi).
-- Safe to run again: a column that is already TIMESTAMPTZ is skipped.

DO $$
DECLARE
  col RECORD;
BEGIN
  FOR col IN
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.data_type = 'timestamp without time zone'
      AND (c.table_name, c.column_name) IN (
        ('workout_sessions', 'started_at'), ('workout_sessions', 'ended_at'), ('workout_sessions', 'created_at'),
        ('exercise_sets', 'started_at'), ('exercise_sets', 'ended_at'),
        ('rep_data', 'created_at'),
        ('injury_flags', 'flagged_at'),
        ('xp_events', 'created_at'),
        ('user_badges', 'earned_at'),
        ('user_challenges', 'completed_at'), ('user_challenges', 'created_at'),
        ('gamification_profiles', 'last_awarded_session_at'), ('gamification_profiles', 'updated_at')
      )
  LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE TIMESTAMPTZ USING %I AT TIME ZONE ''UTC''',
                   col.table_name, col.column_name, col.column_name);
  END LOOP;
END $$;
