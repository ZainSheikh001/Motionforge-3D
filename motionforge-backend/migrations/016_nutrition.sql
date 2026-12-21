-- Migration 016: nutrition (calorie) module — run after 015, then 017 (food_items seed)
-- Run this in: Supabase SQL Editor → New Query
--
-- Photos NEVER reach the server: the app detects, names and weighs food in the browser and sends
-- only the meal record (foods, grams, nutrients, where the name / portion came from). The feedback
-- table holds only a prediction and the user's choice — never an image, embedding or pixel data.
--
-- food_items      the nutrition table (ml-pipeline/food/nutrition/food_items.csv → 017 seed)
-- meal_logs       one logged meal; idempotent on client_meal_id (device-made UUID, outbox retries)
-- meal_items      the foods of a meal with grams and the nutrients the app computed
-- nutrition_feedback   dish confirmed / corrected from the photo top-3 (accuracy from real use)
-- nutrition_settings   per-user plate size and reference coin

CREATE TABLE IF NOT EXISTS food_items (
  id                 VARCHAR(40) PRIMARY KEY,
  name               VARCHAR(80)  NOT NULL,
  name_urdu          VARCHAR(80),
  food_group         VARCHAR(30)  NOT NULL,
  category           VARCHAR(12)  NOT NULL,           -- heaped | countable | drink
  model_class        VARCHAR(40),                     -- image class of the photo classifier
  kcal_100g          NUMERIC(7,2) NOT NULL,
  protein_100g       NUMERIC(6,2) NOT NULL,
  carbs_100g         NUMERIC(6,2) NOT NULL,
  fiber_100g         NUMERIC(6,2),
  fat_100g           NUMERIC(6,2) NOT NULL,
  fiber_method       TEXT,
  servings           JSONB NOT NULL DEFAULT '[]',     -- [{unit, grams, default, source}]
  variants           JSONB NOT NULL DEFAULT '{}',
  aliases            TEXT[] NOT NULL DEFAULT '{}',
  source             TEXT,
  source_ref         VARCHAR(40),
  quality            VARCHAR(12),                     -- measured | recipe | proxy
  is_proxy           BOOLEAN NOT NULL DEFAULT FALSE,
  serving_is_default BOOLEAN NOT NULL DEFAULT TRUE,
  uncertain_fields   TEXT[] NOT NULL DEFAULT '{}',
  plausibility       TEXT,
  recipe_ref         TEXT,
  note               TEXT,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meal_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_meal_id  UUID NOT NULL,
  eaten_at        TIMESTAMPTZ NOT NULL,                -- UTC
  timezone        VARCHAR(64) NOT NULL DEFAULT 'UTC',  -- the user's IANA zone at logging
  local_date      DATE NOT NULL,                       -- the user's local calendar day (daily totals)
  meal_type       VARCHAR(12) NOT NULL DEFAULT 'meal', -- breakfast | lunch | dinner | snack | meal
  mode            VARCHAR(12) NOT NULL,                -- photo | photo_text | text
  note            VARCHAR(500),
  app_version     VARCHAR(20),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT meal_logs_client_meal_id_key UNIQUE (client_meal_id),
  CONSTRAINT meal_logs_mode_chk CHECK (mode IN ('photo', 'photo_text', 'text'))
);
CREATE INDEX IF NOT EXISTS idx_meal_logs_user_day ON meal_logs (user_id, local_date);

CREATE TABLE IF NOT EXISTS meal_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_id         UUID NOT NULL REFERENCES meal_logs(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position        INTEGER NOT NULL DEFAULT 0,
  food_id         VARCHAR(40) NOT NULL REFERENCES food_items(id),
  grams           NUMERIC(7,1) NOT NULL CHECK (grams > 0 AND grams <= 5000),
  kcal            NUMERIC(7,1) NOT NULL CHECK (kcal >= 0),
  protein         NUMERIC(6,1) NOT NULL CHECK (protein >= 0),
  carbs           NUMERIC(6,1) NOT NULL CHECK (carbs >= 0),
  fat             NUMERIC(6,1) NOT NULL CHECK (fat >= 0),
  fiber           NUMERIC(6,1),
  pieces          NUMERIC(5,1),                        -- countable foods
  size_factor     NUMERIC(3,2) NOT NULL DEFAULT 1.0,   -- Small 0.7 / Normal 1 / Large 1.4
  oil_level       VARCHAR(8),                          -- less | normal | more (oily groups)
  name_source     VARCHAR(12) NOT NULL,                -- photo | text | user
  portion_source  VARCHAR(16) NOT NULL,                -- coin | plate | default_serving | pieces | text | user
  confidence      NUMERIC(4,3),                        -- photo: top-1 probability; else NULL
  CONSTRAINT meal_items_name_source_chk CHECK (name_source IN ('photo', 'text', 'user')),
  CONSTRAINT meal_items_portion_source_chk CHECK (portion_source IN ('coin', 'plate', 'default_serving', 'pieces', 'text', 'user'))
);
CREATE INDEX IF NOT EXISTS idx_meal_items_meal ON meal_items (meal_id);
CREATE INDEX IF NOT EXISTS idx_meal_items_user ON meal_items (user_id);

CREATE TABLE IF NOT EXISTS nutrition_feedback (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_event_id  UUID NOT NULL UNIQUE,               -- device-made, idempotent outbox retries
  predicted_top1   VARCHAR(40) NOT NULL,               -- image class
  predicted_top3   TEXT[] NOT NULL,
  chosen_dish      VARCHAR(40) NOT NULL,               -- what the user kept or picked
  confidence       NUMERIC(4,3) NOT NULL,              -- top-1 probability
  model_version    VARCHAR(60) NOT NULL,               -- e.g. 'siglip-b16-q4 + classifier 2026-11-23'
  created_at       TIMESTAMPTZ NOT NULL                -- device timestamp, UTC
);
CREATE INDEX IF NOT EXISTS idx_nutrition_feedback_user ON nutrition_feedback (user_id);

CREATE TABLE IF NOT EXISTS nutrition_settings (
  user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plate_diameter_cm  NUMERIC(4,1) NOT NULL DEFAULT 26 CHECK (plate_diameter_cm BETWEEN 10 AND 45),
  coin_id            VARCHAR(16),                      -- NULL = plate only (the default)
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Row-level security. The FastAPI backend connects directly (DATABASE_URL) and bypasses RLS; it scopes
-- every query by the signed-in user. RLS protects the tables from Supabase's PostgREST API: user-owned
-- rows are visible only to their owner (auth.uid()), food_items is read-only for everyone.
ALTER TABLE food_items         ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_logs          ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_items         ENABLE ROW LEVEL SECURITY;
ALTER TABLE nutrition_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE nutrition_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'food_items' AND policyname = 'food_items_read') THEN
    CREATE POLICY food_items_read ON food_items FOR SELECT USING (true);
  END IF;
  -- auth.uid() exists on Supabase only (not on the local test database)
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth' AND p.proname = 'uid') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meal_logs' AND policyname = 'meal_logs_owner') THEN
      EXECUTE 'CREATE POLICY meal_logs_owner ON meal_logs USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meal_items' AND policyname = 'meal_items_owner') THEN
      EXECUTE 'CREATE POLICY meal_items_owner ON meal_items USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'nutrition_feedback' AND policyname = 'nutrition_feedback_owner') THEN
      EXECUTE 'CREATE POLICY nutrition_feedback_owner ON nutrition_feedback USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'nutrition_settings' AND policyname = 'nutrition_settings_owner') THEN
      EXECUTE 'CREATE POLICY nutrition_settings_owner ON nutrition_settings USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())';
    END IF;
  END IF;
END $$;
