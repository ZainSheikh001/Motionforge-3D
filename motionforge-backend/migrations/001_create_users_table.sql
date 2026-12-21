-- Migration 001: Create users table
-- Run this in: Supabase SQL Editor → New Query

CREATE TABLE IF NOT EXISTS users (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email                   VARCHAR UNIQUE NOT NULL,
    hashed_password         VARCHAR NOT NULL,
    role                    VARCHAR NOT NULL DEFAULT 'user',
    is_active               BOOLEAN NOT NULL DEFAULT true,
    show_on_leaderboard     BOOLEAN NOT NULL DEFAULT true,
    onboarding_step         VARCHAR NOT NULL DEFAULT 'not_started',
    notifications_settings  JSONB DEFAULT '{}',
    created_at              TIMESTAMP DEFAULT NOW(),
    updated_at              TIMESTAMP DEFAULT NOW()
);

-- Auto-update updated_at on any row change
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Index for faster email lookups
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- Block all direct PostgREST access (our FastAPI backend uses a direct postgres
-- connection which bypasses RLS, so this does not affect the backend at all)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
