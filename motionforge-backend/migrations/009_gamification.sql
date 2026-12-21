-- Migration 009: gamification — XP ledger, badges, weekly challenges — run after 008
-- Run this in: Supabase SQL Editor → New Query
--
-- xp_events is the source of truth for XP: one row per award (session, badge, challenge,
-- backfill) or revoke (negative amount). UNIQUE (user_id, source, source_id) makes every award
-- idempotent. gamification_profiles becomes a cache recomputed from these tables
-- (app/gamification/service.py). Every query in the backend filters by the current user.

CREATE TABLE IF NOT EXISTS xp_events (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source      VARCHAR(16) NOT NULL CHECK (source IN ('session', 'badge', 'challenge', 'backfill', 'revoke')),
    source_id   VARCHAR(80) NOT NULL,
    amount      INTEGER NOT NULL,
    breakdown   JSONB DEFAULT '{}',
    created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT xp_events_user_source_key UNIQUE (user_id, source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_xp_events_created ON xp_events (created_at);
CREATE INDEX IF NOT EXISTS idx_xp_events_user_created ON xp_events (user_id, created_at);

CREATE TABLE IF NOT EXISTS user_badges (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badge_key   VARCHAR(40) NOT NULL,
    earned_at   TIMESTAMP NOT NULL DEFAULT NOW(),
    session_id  UUID REFERENCES workout_sessions(id) ON DELETE SET NULL,
    CONSTRAINT user_badges_user_badge_key UNIQUE (user_id, badge_key)
);

CREATE TABLE IF NOT EXISTS user_challenges (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_key         VARCHAR(40) NOT NULL,
    week_start            DATE NOT NULL,
    target                INTEGER NOT NULL,
    progress              INTEGER NOT NULL DEFAULT 0,
    xp_reward             INTEGER NOT NULL,
    status                VARCHAR(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'expired')),
    completed_at          TIMESTAMP,
    completed_session_id  UUID REFERENCES workout_sessions(id) ON DELETE SET NULL,
    created_at            TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT user_challenges_user_key_week UNIQUE (user_id, challenge_key, week_start)
);
CREATE INDEX IF NOT EXISTS idx_user_challenges_user_week ON user_challenges (user_id, week_start);

-- gamification_profiles: a cache derived from the tables above. perfect_streak → current_streak;
-- the badges / challenges JSONB columns are kept for backward compatibility but no longer read.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'gamification_profiles' AND column_name = 'perfect_streak') THEN
    ALTER TABLE gamification_profiles RENAME COLUMN perfect_streak TO current_streak;
  END IF;
END $$;
ALTER TABLE gamification_profiles ADD COLUMN IF NOT EXISTS current_streak          INTEGER DEFAULT 0;
ALTER TABLE gamification_profiles ADD COLUMN IF NOT EXISTS best_streak             INTEGER DEFAULT 0;
ALTER TABLE gamification_profiles ADD COLUMN IF NOT EXISTS level_title             VARCHAR(40) DEFAULT 'Beginner';
ALTER TABLE gamification_profiles ADD COLUMN IF NOT EXISTS last_awarded_session_at TIMESTAMP;

ALTER TABLE xp_events       ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_badges     ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_challenges ENABLE ROW LEVEL SECURITY;
