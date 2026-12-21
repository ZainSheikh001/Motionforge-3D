"""Extract IFCT 2017 proximates for CROSS-CHECKING ONLY (local file, never committed).

    python scripts/ifct_crosscheck.py

Licence decision (licences/ifct_2017.md): IFCT values are never stored in the app, in
food_items or in any committed file. This writes nutrition_sources/ifct_2017/
ifct_crosscheck_local.csv (gitignored), which build_food_items.py reads only to compute a
difference % against the value we chose.

Table 1 rows: code, name, n, moisture, protein, ash, fat, fibre total / insoluble / soluble,
available carbohydrate, energy (kJ) -> kcal = kJ / 4.184. "mean±SD" keeps the mean.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import NUTRITION, write_csv  # noqa: E402

PDF = NUTRITION / "ifct_2017" / "IFCT2017.pdf"
OUT = NUTRITION / "ifct_2017" / "ifct_crosscheck_local.csv"
V = r"(\d+(?:\.\d+)?)(?:±\d+(?:\.\d+)?)?"
ROW = re.compile(rf"^([A-Z]\d{{3}})\s+(.+?)\s+(\d+)\s+{V}\s+{V}\s+{V}\s+{V}\s+{V}\s+{V}\s+{V}\s+{V}\s+(\d+)(?:±\d+)?\s*$")


def main() -> None:
    import pdfplumber
    rows = []
    with pdfplumber.open(PDF) as pdf:
        for i, page in enumerate(pdf.pages[:120], start=1):
            text = page.extract_text() or ""
            if "Proximate" not in text and "WATER PROTCNT" not in text:
                continue
            for line in text.splitlines():
                m = ROW.match(line.strip())
                if not m:
                    continue
                g = m.groups()
                rows.append(dict(code=g[0], name=g[1], page=i, moisture=g[3], protein=g[4],
                                 fat=g[6], fibre=g[7], carbs=g[10],
                                 kcal=round(int(g[11]) / 4.184, 1)))
    write_csv(OUT, rows, ["code", "name", "page", "kcal", "moisture", "protein", "fat", "carbs", "fibre"])
    print(f"{len(rows)} IFCT foods -> {OUT.name} (local cross-check only)")


if __name__ == "__main__":
    main()
