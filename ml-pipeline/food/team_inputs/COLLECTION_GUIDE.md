# Collection guide: what the team needs to collect

The calorie module needs some data that only a person can make: our own photos, weights from
a kitchen scale, recipes and Urdu food words. This guide lists each job, the folder for the
files and the CSV to fill in.

**General rules**

- **Food only, no people.** Frame only the plate. If a hand or person shows up, that person
  must agree first. Never photograph a face.
- **Use dish names exactly as in [dish_list.csv](dish_list.csv)** (the `dish` column, e.g.
  `chicken_biryani`). If a food isn't on the list, write it in plain English and tell us.
- **Delete the `EXAMPLE_` rows** in each CSV once you add real rows.
- **Image folders are never committed to git** (they are in `.gitignore`). Share them with the
  team on Google Drive, and commit only the CSVs.
- **Remove location data if you can.** Phone photos often store GPS. Turn off location for the
  camera app before you start.

---

## 1. Test photos (E1): 80–120 real meals over 2 weeks

**Folder:** `ml-pipeline/food/data/raw/own_photos/test/`
**CSV:** `ml-pipeline/food/data/raw/own_photos/test/labels.csv` with the columns `file,items`

1. Photograph the meal **before you eat**.
2. Shoot **straight down from above**, with the **whole plate in the frame**.
3. Use normal room light or daylight. Don't use flash.
4. If you can, put a **normal dinner spoon** beside the plate. It helps with size.
5. Name the files `meal_<yourinitials>_<number>.jpg`, e.g. `meal_sh_001.jpg`.
6. Add one line per photo to `labels.csv`, listing every food on the plate with `|` between
   them, e.g. `meal_sh_001.jpg,chicken_biryani|yogurt_raita`.

Aim for variety: different dishes, homes, plates and lighting. These photos are **only for
testing and are never used for training**, so they show how the app does on real meals.

## 2. Weighed servings (B2, B3, B4)

**Folder:** `ml-pipeline/food/data/raw/own_weighed/`
**CSV:** [portions.csv](portions.csv) with the columns `file,dish,grams,plate_diameter_cm`

You need a kitchen scale (1 g steps) and a tape measure.

**B4 plate diameter.** Measure the dinner plate you use across the middle, rim to rim, in cm.
Write it on every row.

**B2 standard servings (10–15 items).** Weigh **one normal serving** of each:
1 roti, 1 paratha, 1 naan, 1 plate of plain rice, 1 plate of biryani, 1 bowl of daal,
1 bowl of curry, 1 seekh kabab, 1 chapli kabab, 1 samosa, 1 boiled egg, 1 cup of tea,
1 glass of lassi.

For each item:
1. Put the empty plate, bowl or cup on the scale and press **TARE (zero)**.
2. Add the food and write down the grams.
3. Put the plate on the table and take one photo **from above** (as in section 1).
4. Add a row: `w_roti_01.jpg,roti,42,26`. These numbers are only an example.

**B3 small / normal / large (optional, best for rice, biryani, curry, daal).** Do the same
three times per dish with a small, a normal and a large portion on the **same plate**. Name the
files `w_plain_rice_small.jpg` and so on. This teaches the app how many grams a given area of
food on a plate weighs.

## 3. Weighed test meals (E2): about 30 meals

**Folder:** `ml-pipeline/food/data/raw/own_weighed/test_meals/`
**CSV:** [test_meals.csv](test_meals.csv) with the columns `file,items,typed_text,true_grams_per_item`

For each meal:
1. Weigh **each food separately** before you put it on the plate (tare between foods).
2. Plate the meal and take the photo from above.
3. Write what a user would **type** to log it, in your own words. Roman Urdu is fine, e.g.
   `2 roti aur aadhi plate daal`.
4. Fill the row:
   - `items`: `roti|daal_chana`
   - `typed_text`: what you wrote in step 3
   - `true_grams_per_item`: `roti:84|daal_chana:190`

## 4. Recipes (A4, A5)

**CSV:** [recipes.csv](recipes.csv) with the columns `dish,variant,ingredient,grams,cooked_weight_g,source_link`

For each cooked dish (biryani, karahi, nihari, haleem, qorma, daal chana, daal mash, saag,
aloo gobi, pulao, kheer, halwa…):
- **One row per raw ingredient**, in **grams**. Convert cups and spoons: 1 tbsp oil ≈ 14 g,
  1 cup rice ≈ 185 g.
- **`cooked_weight_g`:** the weight of the whole finished pot. Weigh the empty pot, then the
  full pot, and subtract. This is the most important number. If the recipe doesn't give it and
  you can't cook it, leave it empty and say so.
- **`variant`:** `home` (normal home oil) or `restaurant` (more oil or ghee). If you only know
  one, add only that one. If you add both, use the same ingredients and change only the oil
  or ghee.
- **`source_link`:** the recipe web page or book. For a family recipe, write `family recipe`.

## 5. Food names and Urdu words (F1, F2)

**CSV:** [food_names.csv](food_names.csv) with the columns `food,spellings,urdu,roman_urdu`

For each dish, list every way people **write** it: English spellings, Urdu script and Roman
Urdu, with `|` between them (e.g. `biryani|biriyani|briyani`).

Also check these quantity words and correct anything wrong:
- aadha / aadhi = ½
- paao = ¼
- pona = ¾
- dedh = 1½
- dhai / dhaai = 2½
- ek, do, teen, chaar, paanch = 1–5
- plate, piyala (bowl), cup, glass, chamach (spoon), tukra / piece

Also check the Urdu names in [dish_list.csv](dish_list.csv) and fix any that are wrong.

## 6. The 10-minute web-image check (one per dish)

**Folder:** `ml-pipeline/food/data/raw/web_images/<dish>/`

The crawler downloads web photos and CLIP removes the obvious junk. A person still has to
look:
1. Open the dish's folder in large-icon view.
2. **Delete** every image that is:
   - not that dish;
   - a drawing, logo, menu, collage or text;
   - mostly people;
   - raw ingredients rather than the cooked dish;
   - a watermark covering the food.
3. Spend about 10 minutes per dish. Don't agonise over borderline images: delete when unsure.
4. Write your name and the date in `ml-pipeline/food/data/raw/web_images/CHECKED.txt`, e.g.
   `nihari, checked by SH, 2026-11-25`.

Rejected images are in `web_images_rejected/<dish>/`. If a good photo was rejected, you may
move it back.

## 7. Dish list confirmation (C6)

Read [dish_list.csv](dish_list.csv):
- **Remove** dishes the app doesn't need.
- **Add** missing dishes. 40–60 is the target.
- **Fix** groups and other names.

Then tell the developer so the class mapping can be rebuilt.
