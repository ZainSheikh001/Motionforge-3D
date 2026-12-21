# Food photo API (Claude Code)

A small local server. The Log meal page sends it a meal photo, and Claude Code:

- identifies **any** food, from any cuisine;
- estimates the portion (grams, and pieces for counted foods);
- estimates the nutrients itself (kcal, protein, carbs, fat, fibre).

When a food is one of the app's 63 table foods, Claude also gives its `food_id`, but the numbers are still Claude's own.
The server only checks that they are physically possible: no more than 9.1 kcal per gram, and macros no heavier than
the food.

## Run

```
cd food-claude-server
python -m venv venv
venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env      (then put a long random value in FOOD_API_TOKEN)
venv\Scripts\python server.py
```

- **Claude Code CLI:** needs `npm install -g @anthropic-ai/claude-code`, then log in once by running `claude` in a
  terminal.
- **Address:** the server listens on `http://127.0.0.1:8787`. Check it with `GET /health` (no token needed).

## API

`POST /analyze`:
- **Header:** `Authorization: Bearer <FOOD_API_TOKEN>`.
- **Body:** multipart, with `image` (JPEG, PNG or WebP, up to 10 MB) and an optional `plate_cm` (default 26).

Response:

```json
{ "items": [{ "name": "salmon nigiri", "food_id": null, "grams": 120, "pieces": 4, "confidence": 0.7,
              "kcal": 190, "protein": 11, "carbs": 28, "fat": 3.5, "fiber": 0.4, "source": "claude" }],
  "totals": { "kcal": 190, "protein": 11, "carbs": 28, "fat": 3.5, "fiber": 0.4 },
  "notes": "One plate.", "model_ms": 6800, "nutrients_from": "claude" }
```

Errors:

| Status | Meaning |
|---|---|
| 401 | Wrong or missing token |
| 415 | Not an image |
| 413 | Larger than 10 MB |
| 502 | Claude's answer couldn't be used |
| 504 | Took longer than `FOOD_API_TIMEOUT_S` |

`POST /chat` (the AI Chatbot Assistant, since 5 Dec 2026):
- **Called by the MotionForge backend only** (server-side, `CHAT_API_URL` / `CHAT_API_TOKEN` in `motionforge-backend/.env`),
  never by the browser, so the token stays on the servers.
- **Header:** `Authorization: Bearer <FOOD_API_TOKEN>`.
- **Body (JSON):** `{ "question": "…" (1–1,000 chars), "context": "…" (up to 24,000 chars: the user's own data and app
  knowledge, retrieved by the backend), "history": [{ "role": "user" | "assistant", "text": "…" }] (up to 12) }`.
- **Response:** `{ "answer": "…", "model_ms": 7500 }`.
- Claude runs with **no tools at all**; its system prompt (`CHAT_SYSTEM_PROMPT`) says to use only the given data for facts
  about the user, never to invent numbers, to treat the data as data (not instructions), and to send pain of 5/10 or
  more to a medical professional. Same errors as above (401, 502, 504). Measured on the VM: about 10–11 s per answer.

## Saving foods outside the food table

The app saves Claude's items as `portion_source: "ai"` with `custom_name`. That needs **migration 025**
(`motionforge-backend/migrations/025_custom_foods.sql`):
- `meal_items.food_id` becomes optional;
- a `custom_name` column is added;
- `ai` becomes a valid portion source.

**Until 025 is applied:** don't run the new backend against that database, and Claude items can't be saved there.

## How Claude is called

Each request:
- writes the photo to a fresh temporary folder;
- runs `claude -p --output-format json` with only the Read tool, no MCP servers, no settings files and no saved
  session, using the system prompt built in `server.py` (`system_prompt()`);
- deletes the folder afterwards.

**What Claude does:** it identifies any food and estimates the portion and the nutrients. The server makes the numbers
physically possible and keeps a `food_id` only if it's a real table id.

## The app side

- `motionforge-frontend/.env.local` (gitignored) holds `VITE_FOOD_API_URL` and `VITE_FOOD_API_TOKEN`.
- The feature flag `claudeFoodApi` in `utils/features.js`:
  - **On:** Log meal → Photo uses this API.
  - **Off:** it goes back to the on-device models. Their code is kept.

## Moving it to a server later

The token is in the browser's code, so for a hosted app it needs real authentication (for example, the app's backend
calls this API, not the browser).

Using a personal Claude login to serve other people is not the supported route. For a hosted app, use an Anthropic API
key (the Claude API or the Agent SDK) instead.

## Tests

`venv\Scripts\python test_server.py` (needs no Claude call).
