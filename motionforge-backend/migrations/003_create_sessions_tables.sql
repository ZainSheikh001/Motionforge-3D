-- Migration 003: Create workout sessions, exercise sets, rep data, injury flags
-- Run this in: Supabase SQL Editor → New Query
-- Requires: 001_create_users_table.sql

CREATE TABLE IF NOT EXISTS workout_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode                VARCHAR,
    started_at          TIMESTAMP DEFAULT NOW(),
    ended_at            TIMESTAMP,
    duration_seconds    INTEGER,
    overall_score       DECIMAL,
    total_reps          INTEGER DEFAULT 0,
    injury_risk_score   DECIMAL,
    notes               TEXT,
    created_at          TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exercise_sets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id      UUID NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    exercise_type   VARCHAR,
    rep_count       INTEGER DEFAULT 0,
    avg_accuracy    DECIMAL,
    avg_speed_ms    DECIMAL,
    avg_depth_degrees DECIMAL,
    started_at      TIMESTAMP DEFAULT NOW(),
    ended_at        TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rep_data (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    set_id          UUID NOT NULL REFERENCES exercise_sets(id) ON DELETE CASCADE,
    rep_number      INTEGER,
    accuracy_score  DECIMAL,
    duration_ms     INTEGER,
    depth_degrees   DECIMAL,
    errors_detected JSONB DEFAULT '[]',
    created_at      TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS injury_flags (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  UUID NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    set_id      UUID REFERENCES exercise_sets(id) ON DELETE SET NULL,
    risk_level  VARCHAR,
    body_part   VARCHAR,
    description TEXT,
    flagged_at  TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_id ON workout_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_exercise_sets_session_id ON exercise_sets(session_id);
CREATE INDEX IF NOT EXISTS idx_rep_data_set_id          ON rep_data(set_id);
CREATE INDEX IF NOT EXISTS idx_injury_flags_user_id     ON injury_flags(user_id);

ALTER TABLE workout_sessions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE exercise_sets     ENABLE ROW LEVEL SECURITY;
ALTER TABLE rep_data          ENABLE ROW LEVEL SECURITY;
ALTER TABLE injury_flags      ENABLE ROW LEVEL SECURITY;
