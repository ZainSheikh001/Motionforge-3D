"""Meal template library (Checkpoint 6c). Every template is a list of FOOD IDS + portions from `food_items`; the
nutrition is ALWAYS computed from the table (never typed in here). Diet / allergen tags come from FOOD_ATTR below.

FOOD_ATTR are recipe assumptions about how each dish is usually made (DESIGN CHOICES, not lab data). When a recipe
varies, the food is tagged "may contain" and treated as containing it ("if unsure, exclude"):
  meat      none | chicken | fish | beef | red      (red = beef OR mutton, unspecified → counts as beef)
            | unknown (could contain meat of any kind: never vegetarian, never "no beef")
  pork      True when a usual version contains pork (pepperoni pizza, ham sandwich) → excluded for halal / no pork
  egg       contains or may contain egg
  allergens contains or may contain: milk, egg, gluten, peanut, tree_nut, sesame, soy, fish, shellfish
  words     ingredient words for free-text allergy matching (with the food's own name and aliases)
Diet rules (DESIGN CHOICES): halal = no pork and no alcohol in the recipe (the app can't check how meat was
slaughtered, and says so); vegetarian = no meat, poultry, fish or egg (lacto-vegetarian: milk is allowed); no beef =
no beef and no unspecified red meat or unknown meat; no pork = no pork.
"""
from __future__ import annotations

A = lambda meat="none", pork=False, egg=False, allergens=(), words=(): dict(  # noqa: E731
    meat=meat, pork=pork, egg=egg, allergens=tuple(allergens), words=tuple(words))

FOOD_ATTR = {
    "chicken_biryani": A("chicken", allergens=("milk", "tree_nut"), words=("rice", "chicken", "yoghurt", "onion", "ghee")),
    "pulao": A("unknown", words=("rice", "meat", "onion", "stock")),
    "plain_rice": A(words=("rice",)),
    "zarda": A(allergens=("milk", "tree_nut"), words=("rice", "sugar", "ghee", "nuts", "raisins", "coconut")),
    "nihari": A("beef", allergens=("gluten",), words=("beef", "wheat flour", "ghee")),
    "haleem": A("red", allergens=("gluten",), words=("meat", "wheat", "barley", "lentils", "ghee")),
    "chicken_karahi": A("chicken", words=("chicken", "tomato", "ginger", "green chilli", "oil")),
    "qorma": A("chicken", allergens=("milk", "tree_nut"), words=("chicken", "yoghurt", "almond", "cashew", "onion", "ghee")),
    "paya": A("red", words=("trotters", "meat", "onion", "ghee")),
    "alu_gosht": A("red", words=("meat", "potato", "tomato", "onion")),
    "kofta": A("red", egg=True, allergens=("egg", "gluten"), words=("minced meat", "egg", "gram flour", "onion")),
    "daal_chana": A(allergens=("milk",), words=("chana dal", "split chickpeas", "ghee", "onion")),
    "daal_mash": A(allergens=("milk",), words=("urad dal", "black gram", "ghee", "onion")),
    "daal_masoor": A(words=("red lentils", "masoor", "onion", "garlic")),
    "kalool": A(words=("kidney beans", "black-eyed beans", "rajma", "lobia", "tomato")),
    "chana_masala": A(words=("chickpeas", "tomato", "onion")),
    "aloo_gobi": A(words=("potato", "cauliflower", "onion")),
    "saag": A(allergens=("milk",), words=("mustard greens", "spinach", "butter", "ghee")),
    "palak_paneer": A(allergens=("milk",), words=("spinach", "paneer", "cheese", "cream")),
    "roti": A(allergens=("gluten",), words=("wheat flour", "atta")),
    "naan": A(egg=True, allergens=("gluten", "milk", "egg", "sesame"), words=("wheat flour", "maida", "yoghurt", "milk", "egg", "sesame")),
    "paratha": A(allergens=("gluten", "milk"), words=("wheat flour", "ghee", "butter")),
    "puri": A(allergens=("gluten",), words=("wheat flour", "oil")),
    "halwa_suji": A(allergens=("gluten", "milk", "tree_nut"), words=("semolina", "suji", "sugar", "ghee", "nuts")),
    "white_bread": A(allergens=("gluten", "milk", "soy", "sesame"), words=("wheat flour", "yeast", "milk", "soy")),
    "chapli_kabab": A("beef", egg=True, allergens=("egg",), words=("minced beef", "egg", "maize flour", "tomato", "pomegranate seeds")),
    "seekh_kabab": A("red", words=("minced meat", "onion", "spices")),
    "shami_kabab": A("red", egg=True, allergens=("egg",), words=("minced meat", "chana dal", "egg")),
    "grilled_chicken": A("chicken", allergens=("milk",), words=("chicken", "yoghurt", "spices")),
    "sajji": A("chicken", words=("chicken", "salt")),
    "fried_fish": A("fish", egg=True, allergens=("fish", "egg", "gluten"), words=("fish", "gram flour", "egg", "batter")),
    "samosa": A("unknown", allergens=("gluten",), words=("wheat flour", "potato", "peas", "minced meat")),
    "pakora": A(allergens=("gluten",), words=("gram flour", "besan", "potato", "onion", "spinach")),
    "chana_chaat": A(allergens=("milk",), words=("chickpeas", "potato", "yoghurt", "tamarind", "onion")),
    "kheer": A(allergens=("milk", "tree_nut"), words=("rice", "milk", "sugar", "almond", "pistachio")),
    "gulab_jamun": A(allergens=("milk", "gluten", "tree_nut"), words=("milk powder", "khoya", "flour", "sugar syrup")),
    "jalebi": A(allergens=("gluten",), words=("maida", "wheat flour", "sugar syrup")),
    "halwa_gajar": A(allergens=("milk", "tree_nut"), words=("carrot", "milk", "sugar", "ghee", "nuts")),
    "fried_egg": A(egg=True, allergens=("egg",), words=("egg", "oil")),
    "boiled_egg": A(egg=True, allergens=("egg",), words=("egg",)),
    "omelette": A(egg=True, allergens=("egg", "milk"), words=("egg", "onion", "tomato", "milk")),
    "salad": A(words=("cucumber", "tomato", "onion", "lettuce", "lemon")),
    "yogurt_raita": A(allergens=("milk",), words=("yoghurt", "yogurt", "dahi", "cucumber", "mint")),
    "banana": A(words=("banana",)),
    "apple": A(words=("apple",)),
    "mango": A(words=("mango",)),
    "guava": A(words=("guava",)),
    "dates": A(words=("dates",)),
    "orange": A(words=("orange", "citrus")),
    "lassi": A(allergens=("milk",), words=("yoghurt", "milk")),
    "tea": A(allergens=("milk",), words=("tea", "milk", "sugar")),
    "peshawari_kahwa": A(allergens=("tree_nut",), words=("green tea", "cardamom", "almond")),
    "milk": A(allergens=("milk",), words=("milk",)),
    "burger": A("unknown", egg=True, allergens=("gluten", "sesame", "egg", "milk"), words=("bun", "patty", "mayonnaise", "cheese", "sesame")),
    "pizza": A("unknown", pork=True, allergens=("gluten", "milk"), words=("wheat flour", "cheese", "tomato", "pepperoni")),
    "sandwich": A("unknown", pork=True, egg=True, allergens=("gluten", "egg", "milk"), words=("bread", "chicken", "ham", "mayonnaise", "egg", "cheese")),
    "fries": A(words=("potato", "oil")),
    "green_peas": A(words=("peas",)),
}

# (id, name, cuisine, meal_type, [(food_id, amount, unit)])   unit: "g" (grams) | "pc" (whole pieces)
SA, GB = "south_asian", "global_basics"
B, M, S = "breakfast", "main", "snack"          # main = lunch or dinner
TEMPLATES = [
    # ── South Asian ───────────────────────────────────────────────────────────
    ("sa_paratha_omelette_chai", "Paratha, omelette and chai", SA, B, [("paratha", 1, "pc"), ("omelette", 110, "g"), ("tea", 240, "g")]),
    ("sa_halwa_puri", "Halwa puri with cholay", SA, B, [("puri", 2, "pc"), ("chana_masala", 150, "g"), ("halwa_suji", 80, "g")]),
    ("sa_roti_egg_chai", "Roti, fried egg and chai", SA, B, [("roti", 1, "pc"), ("fried_egg", 1, "pc"), ("tea", 240, "g")]),
    ("sa_paratha_raita", "Paratha with dahi", SA, B, [("paratha", 1, "pc"), ("yogurt_raita", 150, "g")]),
    ("sa_lassi_paratha", "Paratha and lassi", SA, B, [("paratha", 1, "pc"), ("lassi", 237, "g")]),
    ("sa_anda_bread_chai", "Boiled eggs, bread and chai", SA, B, [("boiled_egg", 2, "pc"), ("white_bread", 2, "pc"), ("tea", 240, "g")]),
    ("sa_cholay_roti", "Cholay with roti", SA, B, [("chana_masala", 185, "g"), ("roti", 1, "pc")]),
    ("sa_omelette_roti_chai", "Omelette, roti and chai", SA, B, [("omelette", 110, "g"), ("roti", 1, "pc"), ("tea", 240, "g")]),
    ("sa_biryani_raita", "Chicken biryani with raita and salad", SA, M, [("chicken_biryani", 300, "g"), ("yogurt_raita", 100, "g"), ("salad", 35, "g")]),
    ("sa_pulao_raita", "Pulao with raita and salad", SA, M, [("pulao", 280, "g"), ("yogurt_raita", 100, "g"), ("salad", 35, "g")]),
    ("sa_daal_chana_roti", "Daal chana with roti and salad", SA, M, [("daal_chana", 220, "g"), ("roti", 2, "pc"), ("salad", 35, "g")]),
    ("sa_daal_mash_roti", "Daal mash with roti", SA, M, [("daal_mash", 220, "g"), ("roti", 2, "pc")]),
    ("sa_daal_masoor_rice", "Daal masoor with rice and salad", SA, M, [("daal_masoor", 220, "g"), ("plain_rice", 200, "g"), ("salad", 35, "g")]),
    ("sa_kalool_rice", "Lobia / rajma with rice", SA, M, [("kalool", 220, "g"), ("plain_rice", 200, "g")]),
    ("sa_cholay_rice", "Cholay with rice", SA, M, [("chana_masala", 185, "g"), ("plain_rice", 200, "g")]),
    ("sa_aloo_gobi_roti", "Aloo gobi with roti and raita", SA, M, [("aloo_gobi", 150, "g"), ("roti", 2, "pc"), ("yogurt_raita", 100, "g")]),
    ("sa_saag_roti", "Saag with roti", SA, M, [("saag", 150, "g"), ("roti", 2, "pc")]),
    ("sa_palak_paneer_roti", "Palak paneer with roti", SA, M, [("palak_paneer", 200, "g"), ("roti", 2, "pc")]),
    ("sa_karahi_naan", "Chicken karahi with naan and salad", SA, M, [("chicken_karahi", 240, "g"), ("naan", 1, "pc"), ("salad", 35, "g")]),
    ("sa_karahi_roti", "Chicken karahi with roti and salad", SA, M, [("chicken_karahi", 240, "g"), ("roti", 2, "pc"), ("salad", 35, "g")]),
    ("sa_qorma_naan", "Chicken qorma with naan", SA, M, [("qorma", 200, "g"), ("naan", 1, "pc")]),
    ("sa_nihari_naan", "Nihari with naan", SA, M, [("nihari", 240, "g"), ("naan", 1, "pc")]),
    ("sa_haleem_naan", "Haleem with naan", SA, M, [("haleem", 240, "g"), ("naan", 1, "pc")]),
    ("sa_alu_gosht_roti", "Aloo gosht with roti", SA, M, [("alu_gosht", 240, "g"), ("roti", 2, "pc")]),
    ("sa_kofta_roti", "Kofta curry with roti", SA, M, [("kofta", 240, "g"), ("roti", 2, "pc")]),
    ("sa_paya_naan", "Paya with naan", SA, M, [("paya", 240, "g"), ("naan", 1, "pc")]),
    ("sa_seekh_kabab_naan", "Seekh kabab with naan, raita and salad", SA, M, [("seekh_kabab", 3, "pc"), ("naan", 1, "pc"), ("yogurt_raita", 100, "g"), ("salad", 35, "g")]),
    ("sa_chapli_kabab_naan", "Chapli kabab with naan and salad", SA, M, [("chapli_kabab", 1, "pc"), ("naan", 1, "pc"), ("salad", 35, "g")]),
    ("sa_shami_kabab_roti", "Shami kabab with roti and raita", SA, M, [("shami_kabab", 2, "pc"), ("roti", 2, "pc"), ("yogurt_raita", 100, "g")]),
    ("sa_sajji_rice", "Sajji with rice and salad", SA, M, [("sajji", 1, "pc"), ("plain_rice", 150, "g"), ("salad", 35, "g")]),
    ("sa_fish_roti", "Fried fish with roti and salad", SA, M, [("fried_fish", 2, "pc"), ("roti", 1, "pc"), ("salad", 35, "g")]),
    ("sa_tikka_roti_raita", "Chicken tikka with roti and raita", SA, M, [("grilled_chicken", 1, "pc"), ("roti", 2, "pc"), ("yogurt_raita", 100, "g")]),
    ("sa_samosa_chai", "Samosa and chai", SA, S, [("samosa", 1, "pc"), ("tea", 240, "g")]),
    ("sa_pakora_chai", "Pakoras and chai", SA, S, [("pakora", 100, "g"), ("tea", 240, "g")]),  # a serving by weight; USDA value unchanged
    ("sa_chana_chaat", "Chana chaat", SA, S, [("chana_chaat", 185, "g")]),
    ("sa_kahwa_dates", "Kahwa with dates", SA, S, [("peshawari_kahwa", 240, "g"), ("dates", 3, "pc")]),
    ("sa_lassi", "A glass of lassi", SA, S, [("lassi", 237, "g")]),
    ("sa_kheer", "A small bowl of kheer", SA, S, [("kheer", 125, "g")]),
    ("sa_guava_chai", "Guava and chai", SA, S, [("guava", 2, "pc"), ("tea", 240, "g")]),
    # ── Global basics ─────────────────────────────────────────────────────────
    ("gb_eggs_toast_milk", "Boiled eggs, toast and milk", GB, B, [("boiled_egg", 2, "pc"), ("white_bread", 2, "pc"), ("milk", 244, "g")]),
    ("gb_omelette_toast_orange", "Omelette, toast and an orange", GB, B, [("omelette", 110, "g"), ("white_bread", 2, "pc"), ("orange", 1, "pc")]),
    ("gb_milk_banana_toast", "Milk, banana and toast", GB, B, [("milk", 244, "g"), ("banana", 1, "pc"), ("white_bread", 1, "pc")]),
    ("gb_egg_toast_apple", "Fried eggs, toast and an apple", GB, B, [("fried_egg", 2, "pc"), ("white_bread", 2, "pc"), ("apple", 1, "pc")]),
    ("gb_yogurt_banana_toast", "Yoghurt, banana and toast", GB, B, [("yogurt_raita", 200, "g"), ("banana", 1, "pc"), ("white_bread", 1, "pc")]),
    ("gb_chicken_rice_salad", "Grilled chicken, rice and salad", GB, M, [("grilled_chicken", 1, "pc"), ("plain_rice", 200, "g"), ("salad", 70, "g")]),
    ("gb_sandwich_apple", "Sandwich and an apple", GB, M, [("sandwich", 1, "pc"), ("apple", 1, "pc")]),
    ("gb_rice_omelette_salad", "Rice, omelette and salad", GB, M, [("plain_rice", 200, "g"), ("omelette", 110, "g"), ("salad", 35, "g")]),
    ("gb_burger_salad", "Burger and salad", GB, M, [("burger", 1, "pc"), ("salad", 70, "g")]),
    ("gb_pizza_salad", "Two slices of pizza and salad", GB, M, [("pizza", 2, "pc"), ("salad", 70, "g")]),
    ("gb_fish_rice_salad", "Fried fish, rice and salad", GB, M, [("fried_fish", 2, "pc"), ("plain_rice", 150, "g"), ("salad", 35, "g")]),
    ("gb_veg_rice_bowl", "Rice, peas, yoghurt and salad", GB, M, [("plain_rice", 200, "g"), ("green_peas", 145, "g"), ("yogurt_raita", 150, "g"), ("salad", 35, "g")]),
    ("gb_bread_yogurt_fruit", "Toast, yoghurt and a banana", GB, M, [("white_bread", 2, "pc"), ("yogurt_raita", 245, "g"), ("banana", 1, "pc")]),
    ("gb_chicken_bread_salad", "Grilled chicken, toast and salad", GB, M, [("grilled_chicken", 1, "pc"), ("white_bread", 2, "pc"), ("salad", 70, "g")]),
    ("gb_apple", "An apple", GB, S, [("apple", 1, "pc")]),
    ("gb_banana", "A banana", GB, S, [("banana", 1, "pc")]),
    ("gb_orange", "An orange", GB, S, [("orange", 1, "pc")]),
    ("gb_mango_yogurt", "Mango with yoghurt", GB, S, [("mango", 1, "pc"), ("yogurt_raita", 150, "g")]),
    ("gb_boiled_eggs", "Two boiled eggs", GB, S, [("boiled_egg", 2, "pc")]),
    ("gb_milk", "A glass of milk", GB, S, [("milk", 244, "g")]),
    ("gb_dates_milk", "Dates and milk", GB, S, [("dates", 3, "pc"), ("milk", 244, "g")]),
]

PACKS = ("south_asian", "global_basics")         # cuisines that have a meal pack today
DIET_RULES = ("halal", "vegetarian", "no_beef", "no_pork")
COMMON_ALLERGENS = {                              # the set-up chips → allergen tags
    "peanuts": "peanut", "tree nuts": "tree_nut", "milk": "milk", "eggs": "egg", "wheat / gluten": "gluten",
    "soy": "soy", "fish": "fish", "shellfish": "shellfish", "sesame": "sesame",
}
