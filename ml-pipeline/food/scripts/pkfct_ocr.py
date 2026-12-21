"""OCR the scanned Food Composition Table for Pakistan (2001) and rebuild its tables.

    python scripts/pkfct_ocr.py ocr       # render + OCR every page -> data/processed/pkfct_ocr/page_NN.json (cached)
    python scripts/pkfct_ocr.py parse     # boxes -> nutrition_sources/pakistan_fct_2001/extracted_pakistan_fct.csv
    python scripts/pkfct_ocr.py crop N SR # PNG of page N around row "SR." (for the manual spot-check)

The PDF has no text layer (scanned; evidence/pakistan_fct_ocr_test.md). Each table row is
rebuilt from OCR boxes:
  * the header row ("Sr. No. | English | Urdu | Scientific | Energy | Moisture | Protein |
    Lipid | Carbohydrate | Fibre | Ash") gives each column's x-position on that page;
  * a row starts at a box like "12." in the Sr. column; every box until the next row start
    is assigned to the column whose header x is nearest (wrapped names join);
  * numbers are parsed only from the numeric columns; anything unparseable is left empty
    and flagged (never guessed).
Output columns: page, section, sr, name_en, name_urdu, scientific, kcal, moisture, protein,
fat, carbs, fibre, ash, parse_flags. Values are per 100 g edible portion.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import NUTRITION, PROCESSED, write_csv  # noqa: E402

PDF = NUTRITION / "pakistan_fct_2001" / "pakistan_fct_2001.pdf"
OCR_DIR = PROCESSED / "pkfct_ocr"
OUT = NUTRITION / "pakistan_fct_2001" / "extracted_pakistan_fct.csv"
DPI = 200
NUM_COLS = ["kcal", "moisture", "protein", "fat", "carbs", "fibre", "ash"]
TEXT_COLS = ["name_en", "name_urdu", "scientific"]
FIELDS = ["page", "section", "sr", *TEXT_COLS, *NUM_COLS, "parse_flags"]


def ocr_pages() -> None:
    import numpy as np
    import pdfplumber
    from rapidocr_onnxruntime import RapidOCR
    ocr = RapidOCR()
    OCR_DIR.mkdir(parents=True, exist_ok=True)
    with pdfplumber.open(PDF) as pdf:
        for i, page in enumerate(pdf.pages, start=1):
            out = OCR_DIR / f"page_{i:02d}.json"
            if out.exists():
                continue
            img = page.to_image(resolution=DPI).original
            res, _ = ocr(np.array(img))
            boxes = [dict(x0=min(p[0] for p in b), x1=max(p[0] for p in b),
                          y0=min(p[1] for p in b), y1=max(p[1] for p in b), text=t, conf=float(c))
                     for b, t, c in (res or [])]
            out.write_text(json.dumps(dict(page=i, width=img.width, height=img.height, boxes=boxes)))
            print(f"page {i}: {len(boxes)} boxes", flush=True)


HEAD_KEYS = {  # header word -> column
    "english": "name_en", "urdu": "name_urdu", "scientific": "scientific",
    "energy": "kcal", "moisture": "moisture", "protein": "protein", "lipid": "fat",
    "carbohy": "carbs", "fibre": "fibre", "fiber": "fibre", "ash": "ash",
}
SR_RE = re.compile(r"^(\d{1,3})\s*[.,:]?$")
NUM_RE = re.compile(r"^-?\d+(?:[.,]\d+)?$")


def header_columns(boxes: list[dict]) -> dict[str, float] | None:
    cols: dict[str, float] = {}
    for b in boxes:
        t = b["text"].lower().replace(" ", "")
        for key, col in HEAD_KEYS.items():
            if t.startswith(key) or (key in t and len(t) < len(key) + 8):
                cx = (b["x0"] + b["x1"]) / 2
                # "MoistureProtein" can come as one box: split it at its middle
                if key == "moisture" and "protein" in t:
                    cols.setdefault("moisture", b["x0"] + (b["x1"] - b["x0"]) * 0.25)
                    cols.setdefault("protein", b["x0"] + (b["x1"] - b["x0"]) * 0.75)
                    continue
                cols.setdefault(col, cx)
    need = {"name_en", "kcal", "protein", "carbs"}
    return cols if need <= cols.keys() else None


def clean_number(s: str) -> float | None:
    """Second try for OCR punctuation noise: '·3.5', '::8.3', "2'0" (apostrophe as decimal),
    "0.8'\"", '.0.2', '.886', '4、'. Returns None if still not a number."""
    t = s.strip().replace("'", ".", 1) if re.match(r"^\d+'\d+$", s.strip()) else s.strip()
    t = re.sub(r"^[^\d]+", "", t)               # leading junk ('·', '::', '.')
    t = re.sub(r"[^\d]+$", "", t)               # trailing junk ("'\"", '、', ':')
    return parse_number(t) if t else None


def parse_number(s: str) -> float | None:
    s = s.strip().rstrip(".").replace(",", ".").replace(" ", "")
    s = s.replace("O", "0").replace("o", "0").replace("l", "1").replace("I", "1")
    return float(s) if NUM_RE.match(s) else None


def parse_page(data: dict, section: str) -> tuple[list[dict], str]:
    """Rows are anchored on the Energy (kcal) column: every row has exactly one kcal value
    on its first line. A row's band runs from its kcal box to the next one; every box in the
    band goes to the column whose header x is nearest. A leading "12." (alone or merged
    into the name, e.g. "13. Sorghum") is the Sr. number."""
    boxes = sorted(data["boxes"], key=lambda b: (b["y0"], b["x0"]))
    cols = header_columns(boxes)
    if not cols:
        return [], section
    head_y = max(b["y1"] for b in boxes if any(k in b["text"].lower() for k in ("energy", "protein", "fibre")))
    body = [b for b in boxes if b["y0"] > head_y + 5]
    # Deskew: the scans are slightly rotated, so one row's y drifts across the page.
    # slope = median dy/dx between each kcal number and the nearest number in the
    # right-most numeric column; every box then uses y' = y0 - slope * (cx - x_kcal).
    right = max((c for c in ("ash", "fibre", "carbs") if c in cols), key=lambda c: cols[c])
    kc = [b for b in body if abs((b["x0"] + b["x1"]) / 2 - cols["kcal"]) < 40 and parse_number(b["text"]) is not None]
    rc = [b for b in body if abs((b["x0"] + b["x1"]) / 2 - cols[right]) < 40 and parse_number(b["text"]) is not None]
    slopes = []
    for k in kc:
        near = min(rc, key=lambda r: abs(r["y0"] - k["y0"]), default=None)
        if near and abs(near["y0"] - k["y0"]) < 30:
            dx = (near["x0"] + near["x1"]) / 2 - (k["x0"] + k["x1"]) / 2
            if dx > 100:
                slopes.append((near["y0"] - k["y0"]) / dx)
    slope = sorted(slopes)[len(slopes) // 2] if slopes else 0.0
    # Better reference when present: the printed column-index line "0 1 2 ... 10" right under
    # the header is one straight line across the table -> least-squares slope of its digits.
    idx = [b for b in boxes if b["text"].strip() in {str(i) for i in range(4, 11)}
           and head_y - 10 < b["y0"] < head_y + 90]
    if len(idx) >= 4:
        xs = [(b["x0"] + b["x1"]) / 2 for b in idx]
        ys = [b["y0"] for b in idx]
        mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
        den = sum((x - mx) ** 2 for x in xs)
        if den:
            slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den
    for b in body:
        b["y0"] = b["y0"] - slope * ((b["x0"] + b["x1"]) / 2 - cols["kcal"])
    centers = sorted(cols.items(), key=lambda kv: kv[1])
    order = [c for c, _ in centers]
    k_i = order.index("kcal")
    lo = (cols["kcal"] + cols[order[k_i - 1]]) / 2
    hi = (cols["kcal"] + cols[order[k_i + 1]]) / 2 if k_i + 1 < len(order) else cols["kcal"] + 80
    # Row lines = clusters of the numeric-area boxes by y (a new line when the gap > 18 px at
    # 200 dpi; one text line is ~40 px). Robust to one unread value in a row.
    nums = sorted((b for b in body if (b["x0"] + b["x1"]) / 2 > lo), key=lambda b: b["y0"])
    anchors: list[float] = []
    for b in nums:
        if not anchors or b["y0"] - anchors[-1] > 18:
            anchors.append(b["y0"])
    sections = [(b["y0"], b["text"].strip()) for b in body
                if re.match(r"^[A-Z]\)\s*\S", b["text"].strip())
                or (b["text"].strip().isupper() and len(b["text"].strip()) > 12
                    and (b["x0"] + b["x1"]) / 2 < cols["kcal"])]
    out = []
    for i, y in enumerate(anchors):
        top = y - 12
        bottom = anchors[i + 1] - 12 if i + 1 < len(anchors) else 1e9
        sec = [t for sy, t in sections if sy < top]
        if sec:
            section = sec[-1]
        cells = {c: [] for c in ["sr", *TEXT_COLS, *NUM_COLS]}
        for b in body:
            if not (top <= b["y0"] < bottom) or any(b["text"].strip() == t for _, t in sections):
                continue
            t = b["text"].strip()
            cx = (b["x0"] + b["x1"]) / 2
            if cx < cols["name_en"] and re.match(r"^\d{1,3}\s*[.,:]?$", t):
                cells["sr"].append(t)                     # a pure row number
                continue
            if cx < cols["name_en"]:
                cells["name_en"].append((b["y0"], b["x0"], t))
                continue
            col = min(centers, key=lambda kv: abs(kv[1] - cx))[0]
            cells[col].append((b["y0"], b["x0"], t))
        rec = dict(page=data["page"], section=section, sr="")
        flags = []
        name = " ".join(t for _, _, t in sorted(cells["name_en"])).strip()
        m = re.match(r"^(\d{1,3})\s*[.,]\s*(.*)$", name)
        if m:
            rec["sr"], name = int(m.group(1)), m.group(2)
        for t in cells["sr"]:
            m2 = re.match(r"^(\d{1,3})", t)
            if m2:
                rec["sr"] = int(m2.group(1))
        m3 = re.match(r"^(.*?)\s+(\d{1,3})\s*[.,]\s*\S?$", name)   # "Fish(Surmai) 160." (number after name)
        if rec["sr"] == "" and m3:
            name, rec["sr"] = m3.group(1), int(m3.group(2))
        rec["name_en"] = re.sub(r"^[\s:;.,'\-]+", "", name)
        for c in TEXT_COLS[1:]:
            rec[c] = " ".join(t for _, _, t in sorted(cells[c])).strip()
        for c in NUM_COLS:
            parts = [t for _, _, t in sorted(cells[c])]
            good = [v for v in (parse_number(x) for x in parts) if v is not None]
            if not good and len(parts) == 1 and clean_number(parts[0]) is not None:
                good = [clean_number(parts[0])]
                flags.append(f"cleaned:{c}={parts[0]}")   # must be in the manual spot-check
            if len(good) == 1:
                rec[c] = good[0]
            else:
                rec[c] = ""
                flags.append(f"{c}:{'|'.join(parts) or 'missing'}")
        rec["parse_flags"] = "; ".join(flags)
        if [rec.get(c) for c in ("kcal", "moisture", "protein")] == [4.0, 5.0, 6.0]:
            continue                                   # the "0 1 2 ... 10" column-index line
        if rec["sr"] == "" and sum(rec.get(c) != "" for c in NUM_COLS) < 3:
            continue                                   # a section heading line, not a food
        out.append(rec)
    return out, section


CORRECTIONS = Path(__file__).resolve().parents[1] / "nutrition" / "pkfct_manual_corrections.csv"


def apply_corrections(rows: list[dict]) -> None:
    """Hand-verified values (spot-check, evidence/pkfct_spotcheck.md) override OCR. An
    auto-cleaned cell that was NOT hand-verified is blanked: the spot-check found 2 of 8
    cleaned cells wrong, so cleaning alone is not trusted."""
    import csv
    fixes = {}
    if CORRECTIONS.exists():
        with open(CORRECTIONS, encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                fixes[(int(r["page"]), int(r["sr"]), r["column"])] = float(r["value"])
    for r in rows:
        flags = [f for f in r["parse_flags"].split("; ") if f]
        keep = []
        for f in flags:
            if f.startswith("cleaned:"):
                col = f.split(":", 1)[1].split("=", 1)[0]
                key = (r["page"], r["sr"] if r["sr"] != "" else -1, col)
                if key in fixes:
                    r[col] = fixes.pop(key)
                    keep.append(f"verified:{col}")
                else:
                    r[col] = ""
                    keep.append(f"unverified_blanked:{col}")
            else:
                keep.append(f)
        r["parse_flags"] = "; ".join(keep)
    for (page, sr, col), v in fixes.items():          # corrections for cells OCR read "cleanly"
        for r in rows:
            if r["page"] == page and r["sr"] == sr:
                r[col] = v
                r["parse_flags"] = "; ".join(filter(None, [r["parse_flags"], f"corrected:{col}"]))


def parse_all() -> None:
    rows, section = [], ""
    for f in sorted(OCR_DIR.glob("page_*.json")):
        data = json.loads(f.read_text())
        page_rows, section = parse_page(data, section)
        rows += page_rows
    apply_corrections(rows)
    write_csv(OUT, rows, FIELDS)
    flagged = sum(1 for r in rows if r["parse_flags"])
    pages = sorted({r["page"] for r in rows})
    print(f"{len(rows)} rows from {len(pages)} table pages ({pages[0]}–{pages[-1]}); "
          f"{flagged} rows with at least one unparsed value -> {OUT.name}")


def crop(page: int, sr: int) -> Path:
    """Save a PNG of the page band around row `sr` (for the manual spot-check)."""
    import pdfplumber
    data = json.loads((OCR_DIR / f"page_{page:02d}.json").read_text())
    ys = [b["y0"] for b in data["boxes"] if SR_RE.match(b["text"].strip()) and
          int(SR_RE.match(b["text"].strip()).group(1)) == sr]
    with pdfplumber.open(PDF) as pdf:
        img = pdf.pages[page - 1].to_image(resolution=DPI).original
    y = ys[0] if ys else 0
    out = PROCESSED / "pkfct_spotcheck" / f"p{page:02d}_sr{sr}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    img.crop((0, max(0, y - 30), img.width, min(img.height, y + 110))).save(out)
    return out


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "parse"
    if cmd == "ocr":
        ocr_pages()
    elif cmd == "parse":
        parse_all()
    elif cmd == "crop":
        print(crop(int(sys.argv[2]), int(sys.argv[3])))

# The 17 analysed traditional dishes (PDF pages 54–58) are NOT parsed here: OCR of those
# two-column blocks was unreliable (a value read as a title, two dishes missing). They were
# transcribed by hand from the page images into nutrition/pkfct_traditional_dishes.csv.
