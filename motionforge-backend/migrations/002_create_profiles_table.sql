-- Migration 002: Create profiles table
-- Run this in: Supabase SQL Editor → New Query
-- Requires: 001_create_users_table.sql

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL
    REFERENCES users(id) ON DELETE CASCADE,
  full_name VARCHAR(100),
  age INTEGER CHECK (age >= 10 AND age <= 100),
  height_cm DECIMAL(5,2)
    CHECK (height_cm >= 50 AND height_cm <= 250),
  weight_kg DECIMAL(5,2)
    CHECK (weight_kg >= 10 AND weight_kg <= 300),
  fitness_level VARCHAR(20)
    DEFAULT 'beginner'
    CHECK (fitness_level IN (
      'beginner', 'intermediate', 'advanced'
    )),
  injury_history TEXT,
  preferred_mode VARCHAR(20)
    DEFAULT 'athlete'
    CHECK (preferred_mode IN (
      'gym', 'athlete', 'posture'
    )),
  feedback_sensitivity VARCHAR(20)
    DEFAULT 'medium'
    CHECK (feedback_sensitivity IN (
      'low', 'medium', 'high'
    )),
  difficulty_level VARCHAR(20)
    DEFAULT 'intermediate'
    CHECK (difficulty_level IN (
      'beginner', 'intermediate', 'advanced'
    )),
  workout_plan JSONB DEFAULT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Add workout_plan column if it was not in a prior run
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS workout_plan JSONB DEFAULT NULL;

-- Update preferred_mode constraint to include 'gym' (safe to re-run)
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_preferred_mode_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_preferred_mode_check
  CHECK (preferred_mode IN ('gym', 'athlete', 'posture'));

-- Auto-update updated_at (drop first so this file is safe to re-run)
DROP TRIGGER IF EXISTS profiles_updated_at ON profiles;
CREATE TRIGGER profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Index for faster user lookups
CREATE INDEX IF NOT EXISTS idx_profiles_user_id
  ON profiles(user_id);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
