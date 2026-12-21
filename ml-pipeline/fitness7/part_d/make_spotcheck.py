"""QA Part D — docs/testing/gt-spotcheck.md: 10 random clips (fixed seed) for checking the
reference counts by eye.   python ml-pipeline/fitness7/part_d/make_spotcheck.py"""
import json
import random
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[3]
RES = REPO / "docs" / "testing" / "results" / "part-d"
r = pd.read_csv(RES / "reference_counts.csv")
m = pd.read_csv(RES / "manifest.csv").set_index("id")
random.seed(20261017)
ids = random.sample(list(r.id), 10)
L = ["# Reference-count spot check (Part D)", "",
     "The dataset has no rep labels, so Part D compares the app with an independent **reference count**",
     "(MediaPipe heavy model + peak detection on the key joint angle, `ml-pipeline/fitness7/part_d/reference_counts.py`).",
     "Please watch these 10 randomly chosen clips (seed 20261017) and count the reps yourself. A rep = one full",
     "movement (side bend: each bend to either side counts). Fill in **Your count**, then tell me: the agreement % goes into the report.", "",
     "| # | Clip (file) | Exercise / form / view | Reference count | Reference rep times (s, bottom / peak of each rep) | Your count | Notes |",
     "|---|---|---|---|---|---|---|"]
for k, i in enumerate(ids, 1):
    x = r[r.id == i].iloc[0]
    p = Path(m.loc[i, "path"])
    short = "/".join(p.parts[-3:]) if "Quality-wise" in str(p) else f"Downloads/{p.name}"
    times = ", ".join(str(t) for t in json.loads(x["peak_times"]))
    L.append(f"| {k} | `{short}` | {x['exercise']} / {x['quality']} / {x['view']} | {x['ref_count']} | {times} | | |")
L += ["", "Dataset clips are under `A Multi-View Raw Video Dataset of Seven Fitness Ex/Dataset Exercise Quality-wise/` in the repo",
      "folder (not in git). Team clips are in your Downloads folder."]
(REPO / "docs" / "testing" / "gt-spotcheck.md").write_text("\n".join(L) + "\n", encoding="utf-8")
print("\n".join(L[7:]))
