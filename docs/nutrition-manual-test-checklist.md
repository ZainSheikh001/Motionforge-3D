# Nutrition module: manual test checklist

**For:** anyone on the team testing the calorie module before a demo or a release.
**Time:** about 30 minutes. Mark each line Pass / Fail and note what you saw.

**Before you start**
- Run the backend with migrations **016** and **017** applied (Supabase SQL editor, in that order).
- Run the frontend with `npm run dev`. It copies the food models into `public/models/` (about 175 MB,
  once). If it says *MISSING*, the files under `ml-pipeline/food` are not on this machine.
- Use Chrome 113+ on a laptop. Have 2–3 food photos ready (a plate of rice / biryani, a plate with
  several samosas or rotis, a curry in a bowl).
- Sign in with a test account, not a real user.

## A. Navigation and privacy

| # | Step | Expected |
|---|---|---|
| A1 | Open the side menu | **Nutrition** is listed between Analytics and Injury Risk |
| A2 | Open Nutrition → **Log meal** | The page says "Photos are analysed on this device and never uploaded" |
| A3 | DevTools → Network, then analyse a photo (B2) | **No request carries the image.** Only `/models/...` downloads (first time) and, on save, one `POST /meals` with a small JSON body |
| A4 | Set `FEATURES.nutrition = false` in `src/utils/features.js` and reload | The menu item disappears; `/nutrition` redirects to the Dashboard. Set it back to `true` |

## B. Photo mode

| # | Step | Expected |
|---|---|---|
| B1 | Choose a photo → **Analyse photo** (first time on this browser) | A progress bar shows the one-time download with the real total (about 77 MB + runtime). With WebGPU it says SigLIP, without it CLIP |
| B2 | Wait for the result | "Found N items", the time in ms, and one card per food with **≈ kcal** |
| B3 | Analyse a second photo | No download again; the result comes in about 1–3 s |
| B4 | A photo of a plate of biryani / rice | One item, portion "typical serving" (biryani 375 g) unless a coin is set |
| B5 | A photo with 3 samosas (or rotis) | **One** item "Samosa × 3" (pieces counted, not merged into one blob) |
| B6 | An item with a low "% sure" | Its top-3 choice opens by itself; pick another dish → name, grams and kcal change; the card says "chosen by you" |
| B7 | **Small / Normal / Large** | Grams change to 0.7× / 1× / 1.4× of the normal portion; kcal follow |
| B8 | A curry or daal item | An **Oil: Less / Normal / More** choice appears; More raises fat and kcal. Rice dishes have no oil choice (no data) |
| B9 | Type new grams | kcal and macros update at once; the card says "edited" |
| B10 | Delete an item (bin icon) | It disappears; the meal total drops |
| B11 | A photo with no food (a wall, a face) | "No food was found in this photo…", nothing to save |

## C. Photo + text mode

| # | Step | Expected |
|---|---|---|
| C1 | Analyse a photo, then type `1 cup chai` | Chai is **added**; the photo items stay |
| C2 | The photo shows biryani but the app says pulao; type `half plate biryani` | The pulao item is **replaced** by "Chicken biryani" 188 g (typed). Not counted twice |
| C3 | Type a quantity for a food the photo found, e.g. `2 roti` | That photo item takes the typed quantity |

## D. Text mode

| # | Step | Expected |
|---|---|---|
| D1 | `2 roti, 1 plate biryani, 1 cup chai` | Roti × 2 (136 g), Chicken biryani (375 g), Tea (240 g) |
| D2 | `aadha plate pulao, do anda, 200g rice` | Half a plate of pulao, 2 eggs, 200 g plain rice |
| D3 | `1 glass roti` | Roti with a note "no 'glass' serving… used 1 piece" |
| D4 | `1 unicorn cake` | "Not recognised: 1 unicorn cake"; nothing is guessed |

## E. Saving, daily summary, history

| # | Step | Expected |
|---|---|---|
| E1 | **Save meal** (online) | Toast "Meal saved"; the Food log opens; the meal is listed under today |
| E2 | Daily totals | Calories, Protein, Carbs, Fat and Fibre equal the sum of today's meals (all shown with ≈) |
| E3 | Previous / next day arrows | Other days' meals and totals; "next" is disabled on today |
| E4 | Last 14 days | One row per day with meals; clicking a row opens that day |
| E5 | Delete a meal → confirm | The meal goes and the totals drop; it does not come back after a reload |
| E6 | Log in on a second browser with the same account | The same meals and totals |

## F. Offline

| # | Step | Expected |
|---|---|---|
| F1 | Open Log meal online, then DevTools → Network → **Offline** | The page still works (text mode; photo mode if the models were downloaded before) |
| F2 | Save a meal while offline | Toast "Saved on this device"; the meal shows **syncing**; the day says "offline: showing this device's meals" |
| F3 | Switch back **Online** | Within seconds the "syncing" label goes; after a reload the meal is there **once** (not twice) |
| F4 | Repeat F2–F3 and toggle online/offline quickly several times | Still saved exactly once |

## G. Settings and feedback

| # | Step | Expected |
|---|---|---|
| G1 | Food log → **Portions** → set plate 28 cm and coin "Rs 10" → Save | "Settings saved"; reopening shows the same values |
| G2 | Photo with a Rs 10 coin flat next to the food | "size from your Rs 10 coin"; heaped portions change from the typical serving |
| G3 | Photo without the coin (coin still set) | "no coin found: typical servings used" |
| G4 | Save a photo meal where you corrected a dish | Database table `nutrition_feedback` gets one row per photo item: prediction, top-3, your choice. **No image or pixel data** |

## H. What is NOT expected to work yet (don't log as bugs)

- **Plate size → portion size** (the plate size is saved, but no plate-rim estimate yet).
- **Editing a saved meal** in the app. The API supports it (`PUT /meals/{id}`); only delete is in the UI.
- **Daily targets, the Journey page, the Adaptive Coach.** Not part of this phase.
- **Exact calories.** Values are estimates from typical servings and published data; adjust grams if
  you know them.
