# FoodSight-100 (extra recognition images; Phase 2, Colab)

- **URL:** https://www.kaggle.com/datasets/maestros231/foodsight-100-dataset
- **Checked:** 2026-11-22, via the Kaggle API (`license_name`)
- **Licence:** **Attribution 4.0 International (CC BY 4.0)**
- **Size:** about 6.5 GB, 100 Indian dish classes
- **Use (decided 2026-11-22):** only the classes on our dish list (e.g. Chai → tea,
  Pakora → pakora). Downloaded and processed on **Colab in Phase 2**, never locally.
- **Duplicates:** its class names match Khana's exactly, so de-duplicate it against Khana
  before use (SHA-1 + pHash, verify_data.py).

**Attribution text** (for the data card and the report):
> Contains images from "FoodSight-100-Dataset" by maestros231 (Kaggle), licensed under
> CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Images were selected
> (subset of classes) and resized for model training.
