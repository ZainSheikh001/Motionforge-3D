# Roboflow "Pakistan Foods" (Phase 3 detector data + Phase 2 external test)

- **Source:** our own Roboflow workspace, project "Pakistan Foods", version 1, exported
  2026-11-23 as COCO Segmentation (README.roboflow.txt in the export).
- **Contents:** 812 images (mostly 1024 × 1024), polygon masks, 14 classes (Coin, Apple,
  Banana, Samosa, Biryani, Orange, Guava, Roti, Jalebi, Channey, Pizza, Fries, Burger,
  Qourma). No augmentation.
- **Where:** `data/raw/roboflow_pakistan_foods/` (gitignored; the original COCO files are
  kept untouched). The zip is at `data/raw/roboflow_pakistan_foods.zip`.

## ⚠ Original image sources NOT yet confirmed

The annotations are ours. Many images are re-uploads of public datasets: pHash / SHA-1
duplicates (evidence/phase3_roboflow_prep.json) match:

| Dataset | Duplicate images | That dataset's licence |
|---|---|---|
| ECUSTFD | 333 (fruit with coin) | none stated; research use |
| Food-101 | 62 | scientific fair use |
| Kaggle Indian Food | 17 | scraped from Google Images |
| izbaiman | 17 | CC0 |
| Khana | 10 | non-commercial research |
| our web crawl | 3 | owners' copyright |

Other images are web photos (file names like "chicken-dum-biryani-…"). Each original source
and its licence still need to be confirmed.

**Until then:** research / education use only, never redistributed, never committed.
