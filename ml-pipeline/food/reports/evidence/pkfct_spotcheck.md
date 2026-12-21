# Pakistan FCT 2001: 20-row manual spot-check (Phase 1)

- **Date:** 2026-11-22
- **Who / how:** Claude compared each parsed row by eye against a crop of the scanned page
  (200 dpi). The crops are local only (data/processed/pkfct_spotcheck_*.png, gitignored);
  re-make them with `scripts/pkfct_ocr.py crop <page> <sr>`.
- **Selection:** 20 rows across all 17 table pages (13–45, odd), saved in
  data/processed/pkfct_spotcheck_rows.csv:
  - all 8 rows where an OCR cell had to be "cleaned" (punctuation noise);
  - 12 rows drawn at random (seed 20261122), at least one per remaining page.
- **Checked:** kcal, moisture, protein, fat, carbohydrate, fibre and ash (7 values per row).

| Page | Sr | Food | Result |
|---|---|---|---|
| 13 | 10 | Rice polished, fried | ✓ all 7 (checked in the Phase 0 OCR test of page 13) |
| 15 | 21 | Wheat bread (Puri) | ✓ 293 / 37.2 / 8.6 / 9.1 / 44.3 / 0.0 / 0.8 |
| 17 | 27 | Chickpea, cooked | ✓ 187 / 51.9 / 12.4 / 3.8 / 28.8 / 3.7 / 1.3 |
| 19 | 40 | Pea garden, raw | ✓ 336 / 12.0 / 23.1 / 1.2 / 58.2 / 4.8 / 2.2 (the page really prints these; they look like **dry** peas) |
| 21 | 44 | Bath sponge (tori) | ✓ 18 / 94.0 / 1.0 / 0.2 / 4.0 / 0.7 / 0.4 |
| 21 | 50 | Cabbage | ✓ (cleaned fat ".0.2" → 0.2, correct) |
| 23 | 64 | Tinda | ✓ 23 / 93.5 / 1.9 / 0.1 / 3.6 / 0.7 / 0.6 |
| 25 | 71 | Potato | ✓ (cleaned ash → 0.8, correct) |
| 27 | 74 | Caraway (ajwain) | ✓ 377 / 6.4 / 19.1 / 17.5 / 43.8 / 11.9 / 6.5 |
| 29 | 94 | Lemon | ✗ **fat: OCR "2'0" → 2.0; the page prints 0.7.** Corrected |
| 31 | 102 | Mulberry, black | ✓ 76 / 80.8 / 1.4 / 1.0 / 15.4 / 0.9 / 0.7 |
| 31 | 115 | Zizyphus (desi ber) | ✓ 79 / 74.8 / 1.6 / 0.4 / 22.4 / 1.1 / 0.7 |
| 33 | 127 | Sesame seed | ✓ 580 / 5.9 / 19.2 / 51.6 / 17.0 / 3.5 / 3.1 |
| 35 | 139 | Yogurt | ✓ (cleaned protein "·3.5" → 3.5, correct) |
| 37 | 149 | Goat liver | ✓ (cleaned fat ":8.3" → 8.3, correct) |
| 37 | 152 | Sheep meat | ✓ (cleaned fibre "0:" → 0, correct) |
| 39 | 161 | Lobster | ✓ 91 / 78.2 / 18.5 / 1.3 / 0.9 / 0 / 1.5 |
| 41 | 164 | Chicken egg white, raw | ✓ 50 / 87.8 / 10.5 / 0.1 / 1.4 / 0 / 0.6 |
| 43 | 184 | Sesame oil | ✓ (cleaned kcal ".886" → 886, correct) |
| 45 | 196 | Coffee, instant powder | ✗ **ash: OCR "4'6" → 4.6; the page prints 9.7.** Corrected |

## Result

**138 of 140 values correct (98.6%).**
- **Normally parsed cells:** 0 errors in 132 values.
- **Auto-cleaned cells:** 2 errors in 8 (both from the rule that reads an apostrophe as a
  decimal point).

## Action taken

1. **All 8 cleaned cells** are now set from nutrition/pkfct_manual_corrections.csv
   (hand-verified values).
2. **Policy in `pkfct_ocr.py`:** a cleaned cell that is not in the corrections file is
   **blanked, never used**.
3. **The energy sanity check** (Phase 1 report) runs on all 198 rows as a second net for
   misreads in cells that weren't spot-checked.
