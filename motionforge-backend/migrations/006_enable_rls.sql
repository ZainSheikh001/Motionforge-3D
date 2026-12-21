-- Migration 006: Enable Row Level Security on all tables
-- Run this in: Supabase SQL Editor → New Query
--
-- Why: Our FastAPI backend connects via a direct postgres connection (DATABASE_URL)
-- which bypasses RLS automatically. RLS only affects access via Supabase's
-- PostgREST API (anon/authenticated keys). Enabling RLS with no policies
-- blocks all direct PostgREST access — our backend is unaffected.

ALTER TABLE users                ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles             ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_sessions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE exercise_sets        ENABLE ROW LEVEL SECURITY;
ALTER TABLE rep_data             ENABLE ROW LEVEL SECURITY;
ALTER TABLE injury_flags         ENABLE ROW LEVEL SECURITY;
ALTER TABLE gamification_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_history         ENABLE ROW LEVEL SECURITY;
