# Pakistan FCT 2001: OCR feasibility test (Phase 0)

- **Date:** 2026-11-22
- **File:** nutrition_sources/pakistan_fct_2001/pakistan_fct_2001.pdf
- **What the PDF is:** 73 pages, a scanned image only. PDF metadata: Creator "TOSHIBA
  e-STUDIO255", Producer "MFPImgLib V4.0". pdfplumber finds 0 text characters on every page,
  so pdfplumber / camelot cannot extract it.
- **Test:** page 13 ("A) Cereal and cereal products", rows 1–12) rendered at 200 dpi and read
  with RapidOCR (onnxruntime). It took 4.9 s on CPU.
- **Columns in the table:** Energy kcal, Moisture g, Protein g, Lipid (fat) g,
  Carbohydrate g, Fibre g, Ash g, per 100 g edible portion. English, Urdu (Roman) and
  scientific names.

**Result.** Compared by eye with the page image, all 84 numbers in rows 1–12 were read
correctly, for example "10. Rice Polished Fried 268 | 52.3 | 4.4 | 12.4 | 33.7 | 0.6 | 0.9".
Two rows were split across lines (rows 8 and 11: the last values landed on a separate line),
so Phase 1 must assign cells by column x-position, not by line.

**Conclusion.** OCR is feasible. Phase 1 will OCR the table pages and assign columns by
position, run the energy sanity check on every row, and spot-check at least 20 rows by hand
against the page images.
