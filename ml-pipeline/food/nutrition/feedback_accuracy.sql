-- In-app accuracy logging (photo mode), decision 2026-11-23.
-- The table is created by migration 016_nutrition.sql (Phase 4). Rows come from the app's outbox
-- when the user confirms or corrects a photo item from the top-3 list.
-- NEVER a photo, image data or embedding: only these fields.
--
-- CREATE TABLE nutrition_feedback (
--   id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
--   user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
--   client_event_id  UUID NOT NULL UNIQUE,          -- device-made, idempotent outbox retries
--   predicted_top1   VARCHAR(40) NOT NULL,          -- image class
--   predicted_top3   TEXT[] NOT NULL,
--   chosen_dish      VARCHAR(40) NOT NULL,          -- what the user kept or picked
--   confidence       NUMERIC(4,3) NOT NULL,         -- top-1 softmax probability
--   model_version    VARCHAR(40) NOT NULL,          -- e.g. 'clip-b32-q4 + classifier 2026-11-23'
--   created_at       TIMESTAMPTZ NOT NULL           -- device timestamp, UTC
-- );

-- Developer view: top-1 / top-3 accuracy from real use (last 30 days, per model version).
SELECT model_version,
       COUNT(*)                                                   AS n,
       ROUND(AVG((predicted_top1 = chosen_dish)::int), 3)          AS top1_accuracy,
       ROUND(AVG((chosen_dish = ANY (predicted_top3))::int), 3)    AS top3_accuracy,
       ROUND(AVG(confidence), 3)                                   AS mean_confidence
FROM nutrition_feedback
WHERE created_at >= now() - INTERVAL '30 days'
GROUP BY model_version
ORDER BY model_version;

-- Most-corrected dishes (where the model is wrong most often).
SELECT predicted_top1, chosen_dish, COUNT(*) AS n
FROM nutrition_feedback
WHERE predicted_top1 <> chosen_dish
GROUP BY predicted_top1, chosen_dish
ORDER BY n DESC
LIMIT 20;
