-- 025 · custom foods: a meal item can be a food that isn't in the app's food table (the Claude Code food-photo API
-- identifies any food and estimates its nutrients). Additive and reversible; existing rows are unchanged.
--   food_id      now optional (still references food_items when given)
--   custom_name  the food's name when it isn't (or isn't only) a table food, e.g. "salmon nigiri"
--   a row needs at least one of the two
--   portion_source  + 'ai' (Claude's own estimate of the portion and nutrients)
-- Run in: Supabase SQL Editor (or psql), after a restore-tested backup. Ask the team first.
-- Undo:      DELETE FROM meal_items WHERE food_id IS NULL;
--            ALTER TABLE meal_items DROP CONSTRAINT IF EXISTS meal_items_food_or_name;
--            ALTER TABLE meal_items DROP COLUMN IF EXISTS custom_name;
--            ALTER TABLE meal_items ALTER COLUMN food_id SET NOT NULL;
--            DELETE FROM meal_items WHERE portion_source = 'ai';  (then restore the 016 portion_source check)


ALTER TABLE meal_items ADD COLUMN IF NOT EXISTS custom_name VARCHAR(80);
ALTER TABLE meal_items ALTER COLUMN food_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meal_items_food_or_name') THEN
    ALTER TABLE meal_items ADD CONSTRAINT meal_items_food_or_name
      CHECK (food_id IS NOT NULL OR (custom_name IS NOT NULL AND length(btrim(custom_name)) > 0));
  END IF;
END $$;

ALTER TABLE meal_items DROP CONSTRAINT IF EXISTS meal_items_portion_source_chk;
ALTER TABLE meal_items ADD CONSTRAINT meal_items_portion_source_chk
  CHECK (portion_source IN ('coin', 'plate', 'default_serving', 'pieces', 'text', 'user', 'ai'));
