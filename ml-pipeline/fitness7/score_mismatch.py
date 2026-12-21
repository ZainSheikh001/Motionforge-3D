"""Own-selection false alerts vs cross-selection detection, with/without the extended
classifier. Held-out subjects (classifier test split) reported separately."""
import json, pandas as pd, numpy as np
def load(f):
    d = pd.DataFrame(json.load(open(f)))
    return d[~((d.exercise == "abs") & (d.view != "front"))]
subs = sorted(load("val_own_.json").subject.unique()); held = set(subs[::4])
print("OWN exercise selected — videos with any false alert (all / held-out subjects)")
for tag, f in [("with classifier", "val_own_.json"), ("no classifier  ", "val_own_1.json")]:
    d = load(f)
    for ex, g in d.groupby("exercise"):
        h = g[g.subject.isin(held)]
        print(f"  {tag} {ex:8s} all={np.mean(g.mismatchFraction > 0):5.1%}  held-out={np.mean(h.mismatchFraction > 0):5.1%}  frames={g.mismatchFraction.mean():5.1%}")
print("\nWRONG exercise selected — videos where the mismatch is caught, median seconds to catch")
for sel in ["pushup", "dumbbell_side_bend", "dumbbell_bent_over_row"]:
    for tag, suf in [("with clf", ""), ("no clf  ", "1")]:
        d = load(f"val_x_{sel}_{suf}.json")
        out = []
        for ex, g in d.groupby("exercise"):
            caught = g.mismatchFraction > 0
            t = (g.firstMismatchFrame[caught] / 15).median()
            out.append(f"{ex}={caught.mean():4.0%}({t:4.1f}s)")
        print(f"  selected {sel:24s} {tag}: " + "  ".join(out))
