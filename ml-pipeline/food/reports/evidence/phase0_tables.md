## Sources (manifest/sources.csv)

| section | id | status | size | files | note |
|---|---|---|---|---|---|
| A1 | pakistan_fct_2001 | downloaded | 5.4 MB | 1 |  |
| A2 | ifct_2017 | downloaded | 11.8 MB | 1 |  |
| A3 | usda_fdc | downloaded | 110.1 MB | 62 | Foundation 2026-10-29, SR Legacy 2018-04, FNDDS 2024-10-31 (extracted); first run failed on a script bug, fixed and re-run |
| A6 | open_food_facts | checked |  |  | Pakistan products: 1969; nutrition complete: 731 |
| B5 | nutrition5k | downloaded | 2.0 GB | 6991 | subset: (metadata//dish_ids///rgb\.png$//depth_raw\.png$) |
| B6 | ecustfd | downloaded | 128.1 MB | 5963 | GitHub master zip, extracted (first run failed on a script bug after the download; fixed and re-run) |
| C1 | khana | downloaded | 3.3 GB | 65260 | streamed dataset.tar.gz; kept 65258 of 148153 archive entries (29 dishes on our list) |
| C2 | food101 | downloaded | 651.0 MB | 13011 | subset 13 classes of 101 from HF parquet |
| D1 | foodseg103 | deferred_phase3_colab | 1.2 GB |  | Deferred to Phase 3 (decided 2026-11-22): only needed for the plate detector, which trains on Colab/Kaggle GPU; download there with download_all.py --only foodseg103. Laptop disk D: had ~5 GB free. |
| D2 | uecfoodpix_complete | deferred_phase3_colab | 778.2 MB |  | Deferred to Phase 3 (decided 2026-11-22): only needed for the plate detector, which trains on Colab/Kaggle GPU; download there with download_all.py --only uecfoodpix_complete. Laptop disk D: had ~5 GB free. |
| D3 | uec_food_256 | manual_action_needed |  |  | http://foodcam.mobi/dataset256.html: the zip link (dataset256.zip) returns 404 and the page gives no direct download; it needs the form or a mirror. |
| C3 | kaggle_indian_food | downloaded | 359.3 MB | 4001 |  |
| C4 | kaggle_izbaiman | downloaded | 390.6 MB | 7394 |  |

## Inventory (manifest/inventory.csv)

| source | classes | images | corrupt | dup_within | dup_cross | labels | size |
|---|---|---|---|---|---|---|---|
| ecustfd | 40 | 2978 | 0 | 22 | 0 | box (food + coin reference), weight, volume | 128.1 MB |
| food101 | 13 | 13000 | 0 | 11 | 0 | class | 651.0 MB |
| kaggle_indian_food | 80 | 4000 | 0 | 0 | 455 | class | 359.3 MB |
| kaggle_izbaiman | 211 | 7298 | 0 | 98 | 4002 | class | 390.6 MB |
| khana | 29 | 65257 | 0 | 3824 | 129 | class (no masks in the Drive archive) | 3.3 GB |
| nutrition5k |  | 3490 | 0 | 17 | 0 | weight, nutrients (per dish + ingredient), depth | 2.0 GB |
| own_photos |  | 0 | 0 | 0 | 0 | class (labels.csv) | 0 B |
| own_weighed |  | 0 | 0 | 0 | 0 | weight (portions.csv) | 0 B |
| web_images | 28 | 3009 | 0 | 0 | 0 | class (crawler search term, CLIP-cleaned) | 809.4 MB |
| web_images_rejected | 28 | 1286 | 0 | 21 | 120 | none (rejected by CLIP) | 269.0 MB |

## Coverage (manifest/coverage.csv)

| dish | group | khana | food101 | kaggle IN | izbaiman | web | total | candidates | crawl |
|---|---|---|---|---|---|---|---|---|---|
| chicken_biryani | rice dish | 6361 | 0 | 45 | 25 | 137 | 6568 | 0 | no |
| pulao | rice dish | 0 | 0 | 0 | 0 | 131 | 131 | 1049 | yes |
| plain_rice | rice dish | 0 | 0 | 0 | 8 | 129 | 137 | 1893 | yes |
| nihari | meat curry | 0 | 0 | 0 | 0 | 156 | 156 | 0 | yes |
| haleem | meat curry | 0 | 0 | 0 | 0 | 111 | 111 | 0 | yes |
| chicken_karahi | meat curry | 0 | 0 | 0 | 0 | 143 | 143 | 46 | yes |
| qorma | meat curry | 0 | 0 | 0 | 0 | 99 | 99 | 1069 | yes |
| paya | meat curry | 0 | 0 | 0 | 0 | 97 | 97 | 0 | yes |
| daal_chana | lentils | 0 | 0 | 0 | 0 | 111 | 111 | 45 | yes |
| daal_mash | lentils | 0 | 0 | 0 | 0 | 65 | 65 | 48 | yes |
| aloo_gobi | vegetable curry | 968 | 0 | 43 | 0 | 82 | 1093 | 0 | no |
| saag | vegetable curry | 0 | 0 | 0 | 0 | 117 | 117 | 2920 | yes |
| roti | bread | 2193 | 0 | 40 | 0 | 125 | 2358 | 0 | no |
| naan | bread | 5684 | 0 | 42 | 0 | 123 | 5849 | 0 | no |
| paratha | bread | 3129 | 0 | 0 | 0 | 129 | 3258 | 0 | no |
| halwa_puri | bread | 0 | 0 | 0 | 0 | 123 | 123 | 1693 | yes |
| chapli_kabab | kabab | 0 | 0 | 0 | 0 | 134 | 134 | 0 | yes |
| seekh_kabab | kabab | 3920 | 0 | 0 | 0 | 75 | 3995 | 25 | no |
| grilled_chicken | kabab | 0 | 0 | 46 | 25 | 0 | 71 | 25 | no |
| sajji | kabab | 0 | 0 | 0 | 0 | 89 | 89 | 0 | yes |
| samosa | snack | 4028 | 1000 | 0 | 0 | 0 | 5028 | 0 | no |
| pakora | snack | 289 | 0 | 0 | 0 | 0 | 289 | 0 | no |
| chana_chaat | snack | 0 | 0 | 0 | 0 | 135 | 135 | 3443 | yes |
| kheer | sweet | 1014 | 0 | 46 | 0 | 0 | 1060 | 0 | no |
| gulab_jamun | sweet | 2932 | 0 | 49 | 0 | 0 | 2981 | 0 | no |
| fried_egg | egg | 0 | 0 | 0 | 0 | 57 | 57 | 0 | yes |
| boiled_egg | egg | 0 | 0 | 0 | 0 | 65 | 65 | 3837 | yes |
| omelette | egg | 0 | 998 | 0 | 0 | 0 | 998 | 25 | no |
| salad | side | 0 | 1998 | 0 | 75 | 0 | 2073 | 0 | no |
| yogurt_raita | side | 0 | 0 | 0 | 0 | 114 | 114 | 0 | yes |
| banana | fruit | 0 | 0 | 0 | 0 | 73 | 73 | 0 | yes |
| apple | fruit | 0 | 0 | 0 | 0 | 71 | 71 | 0 | yes |
| mango | fruit | 0 | 0 | 0 | 0 | 91 | 91 | 0 | yes |
| lassi | drink | 894 | 0 | 43 | 0 | 0 | 937 | 0 | no |
| tea | drink | 0 | 0 | 0 | 0 | 124 | 124 | 0 | yes |
| peshawari_kahwa | drink | 0 | 0 | 0 | 0 | 103 | 103 | 0 | yes |
| burger | fast food | 0 | 999 | 0 | 47 | 0 | 1046 | 0 | no |
| pizza | fast food | 5275 | 999 | 0 | 47 | 0 | 6321 | 0 | no |
| sandwich | fast food | 5210 | 2000 | 0 | 50 | 0 | 7260 | 0 | no |
| fries | fast food | 0 | 1000 | 0 | 0 | 0 | 1000 | 0 | no |

## Web images (reports/evidence/web_clean_summary.csv)

| dish | crawled | kept | rejected | clip_junk | clip_other_dish | clip_low_confidence | duplicate | small | corrupt |
|---|---|---|---|---|---|---|---|---|---|
| aloo_gobi | 130 | 82 | 48 | 10 | 15 | 7 | 16 | 0 | 0 |
| apple | 129 | 71 | 58 | 34 | 22 | 2 | 0 | 0 | 0 |
| banana | 125 | 73 | 52 | 36 | 11 | 5 | 0 | 0 | 0 |
| boiled_egg | 141 | 65 | 76 | 34 | 40 | 1 | 1 | 0 | 0 |
| chana_chaat | 160 | 135 | 25 | 10 | 8 | 2 | 5 | 0 | 0 |
| chapli_kabab | 169 | 134 | 35 | 4 | 19 | 5 | 7 | 0 | 0 |
| chicken_biryani | 145 | 137 | 8 | 3 | 2 | 3 | 0 | 0 | 0 |
| chicken_karahi | 171 | 143 | 28 | 9 | 7 | 6 | 6 | 0 | 0 |
| daal_chana | 159 | 111 | 48 | 13 | 23 | 10 | 2 | 0 | 0 |
| daal_mash | 150 | 65 | 85 | 11 | 51 | 17 | 6 | 0 | 0 |
| fried_egg | 160 | 57 | 103 | 26 | 66 | 3 | 8 | 0 | 0 |
| haleem | 152 | 111 | 41 | 5 | 27 | 8 | 1 | 0 | 0 |
| halwa_puri | 160 | 123 | 37 | 7 | 22 | 3 | 5 | 0 | 0 |
| mango | 130 | 91 | 39 | 22 | 15 | 2 | 0 | 0 | 0 |
| naan | 162 | 123 | 39 | 11 | 8 | 9 | 11 | 0 | 0 |
| nihari | 186 | 156 | 30 | 5 | 12 | 2 | 11 | 0 | 0 |
| paratha | 151 | 129 | 22 | 5 | 7 | 3 | 7 | 0 | 0 |
| paya | 159 | 97 | 62 | 27 | 25 | 7 | 3 | 0 | 0 |
| peshawari_kahwa | 187 | 103 | 84 | 46 | 26 | 9 | 3 | 0 | 0 |
| plain_rice | 178 | 129 | 49 | 15 | 28 | 0 | 6 | 0 | 0 |
| pulao | 151 | 131 | 20 | 11 | 3 | 1 | 5 | 0 | 0 |
| qorma | 161 | 99 | 62 | 10 | 41 | 9 | 2 | 0 | 0 |
| roti | 157 | 125 | 32 | 5 | 13 | 8 | 6 | 0 | 0 |
| saag | 153 | 117 | 36 | 11 | 9 | 9 | 7 | 0 | 0 |
| sajji | 156 | 89 | 67 | 12 | 30 | 16 | 9 | 0 | 0 |
| seekh_kabab | 86 | 75 | 11 | 0 | 0 | 0 | 11 | 0 | 0 |
| tea | 169 | 124 | 45 | 5 | 29 | 11 | 0 | 0 | 0 |
| yogurt_raita | 158 | 114 | 44 | 7 | 26 | 8 | 3 | 0 | 0 |

## Open Food Facts

```json
{
  "countries_tags=pakistan": 1969,
  "with nutriments (energy-kcal_100g present)": 731,
  "sample_100_top_categories": [
    [
      "en:beverages-and-beverages-preparations",
      22
    ],
    [
      "en:snacks",
      18
    ],
    [
      "en:plant-based-foods-and-beverages",
      18
    ],
    [
      "en:beverages",
      14
    ],
    [
      "en:plant-based-foods",
      12
    ],
    [
      "en:sweet-snacks",
      11
    ],
    [
      "en:dairies",
      8
    ],
    [
      "en:salty-snacks",
      6
    ],
    [
      "en:milks-liquid-and-powder",
      5
    ],
    [
      "en:beverage-preparations",
      2
    ],
    [
      "en:condiments",
      2
    ],
    [
      "en:creams",
      2
    ],
    [
      "en:Yums",
      1
    ],
    [
      "en:fermented-foods",
      1
    ],
    [
      "en:incorrect-product-type",
      1
    ]
  ],
  "sample_100_with_kcal": 40,
  "checked_at": "2026-11-22"
}
```

## Disk

| folder | size |
|---|---|
| data/raw/ecustfd | 128.1 MB |
| data/raw/food101 | 651.0 MB |
| data/raw/foodseg103 | 0 B |
| data/raw/kaggle_indian_food | 359.3 MB |
| data/raw/kaggle_izbaiman | 390.6 MB |
| data/raw/khana | 3.3 GB |
| data/raw/nutrition5k | 2.0 GB |
| data/raw/own_photos | 0 B |
| data/raw/own_weighed | 0 B |
| data/raw/uec_food_256 | 0 B |
| data/raw/uecfoodpix_complete | 0 B |
| data/raw/web_images | 809.4 MB |
| data/raw/web_images_rejected | 269.0 MB |
| data/crawl_incoming | 522.6 KB |
| data/processed | 12.9 MB |
| nutrition_sources | 127.3 MB |
| TOTAL ml-pipeline/food | 8.2 GB |
| free on drive | 2.9 GB |
