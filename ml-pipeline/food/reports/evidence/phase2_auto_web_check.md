# Automatic web-image check (replaces the team's manual check, decision 2026-11-23)

There is no human check (`CHECKED.txt`). Web images (C5) are **auto-accepted** after two
automatic filters:

1. **CLIP zero-shot cleaning at crawl time** (threshold 0.6, evidence/clip_threshold_calibration.md).
2. **Embedding outlier filter** (`phase2_lib.auto_web_outliers`). Per class, each image's
   SigLIP cosine similarity to the class centroid is computed. A web image is dropped when it
   is more than 3 robust SD (1.4826 × MAD) below the class median.
   **372 web images dropped** (list: phase2_auto_web_outliers.json).

**Visual review of 24 random drops** (2026-11-23, by eye; contact sheet local only):

| | Count |
|---|---|
| **Genuinely wrong / junk** | **≈ 14:** recipe thumbnails with text banners (saag, haleem, sajji, keema paratha, chana chaat, biryani), product packets (daal chana, paya), raw ingredients (saag leaves, raw seekh on skewers), wrong dish (oats chaat, samosa chaat) |
| **Fine photos dropped too** | **≈ 10:** kabuli pulao, naans, cooked saag, mangoes, roti |

**Conclusion.** The filter removes real junk at the cost of some good images; it only ever
removes. Junk that is not an outlier (e.g. a clean photo of the wrong dish) is **not**
caught. This is a stated limitation (reports/limitations.md).
