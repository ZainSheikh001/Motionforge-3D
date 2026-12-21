-- Migration 004: Create gamification profiles table
-- Run this in: Supabase SQL Editor → New Query
-- Requires: 001_create_users_table.sql

CREATE TABLE IF NOT EXISTS gamification_profiles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    xp_points       INTEGER DEFAULT 0,
    level           INTEGER DEFAULT 1,
    perfect_streak  INTEGER DEFAULT 0,
    total_sessions  INTEGER DEFAULT 0,
    badges          JSONB DEFAULT '[]',
    challenges      JSONB DEFAULT '[]',
    updated_at      TIMESTAMP DEFAULT NOW(),
    CONSTRAINT gamification_user_id_unique UNIQUE (user_id)
);

CREATE TRIGGER gamification_updated_at
    BEFORE UPDATE ON gamification_profiles
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE INDEX IF NOT EXISTS idx_gamification_user_id  ON gamification_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_gamification_xp       ON gamification_profiles(xp_points DESC);

ALTER TABLE gamification_profiles ENABLE ROW LEVEL SECURITY;
