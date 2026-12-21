# Phase 2: near-duplicate threshold (pHash Hamming distance)

- **Date:** 2026-11-22
- **Pool:** 63,480 candidate images (the 40 classes, all sources incl. web)
- **Hash:** `imagehash.phash`, 64 bit. The observed pair distances are all even (0, 2, 4, 6…).
- **Review:** by eye, from contact sheets (local only: data/processed/phase2_neardup_*.jpg).

| Threshold | Pairs reviewed | Same photo (re-encoded / recoloured / cropped) | Different photos merged |
|---|---|---|---|
| ≤ 6 (with clusters chained by union-find) | 12 random | ≈ 7 | ≈ 5: two different gulab jamun shots, two samosas, paratha vs a rice dish, two different curries |
| = 4 (direct pairs) | 12 random | **12** | 0 |
| = 2 (direct pairs) | 12 random | **12** | 0 |

Direct pairs in the pool: distance 2 → 3,351; distance 4 → 2,316 (excluding exact SHA-1
copies).

**Decision:** `NEAR_DIST = 4`.
- A threshold of 6 merges different photos of similar plates (same bowl, same colours), which
  would wrongly throw away good training images.
- At ≤ 4, every sampled pair was the same photo.
