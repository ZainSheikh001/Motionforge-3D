-- Migration 013: one set = one workout session — run after 012
-- Run this in: Supabase SQL Editor → New Query
--
-- source: plan | custom | challenge · set_number: which set of the target this session ran ·
-- group_id: the same id for all sets of one exercise on one local day + source. NULL for older
-- sessions (each counts as one workout). target / target_reached come from 012.

ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS source     VARCHAR(16);
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS set_number INTEGER;
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS group_id   VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_workout_sessions_group ON workout_sessions (user_id, group_id);
