"""One markdown table per exercise from regression_probe.mjs outputs (any number of engines).

  python regression_table.py "label=path.json" "label=path.json" ... [> out.md]

Rows (synthetic = 6 full + 3 partial reps, every view / arm mode; real = dataset clips):
  synthetic: valid (of 6) · partial rejected (of 3) · partial counted valid · partial dropped
             (not logged at all) · form flags on full reps · different movement · mismatch s ·
             error still shown at start after a rep (ms)
  real good: valid / GT reps · false form flags on valid reps (%) · false-mismatch s · carry-over
             at start (ms/min) · GT-partial reps counted valid
  real bad:  valid share · partial_range rejections
  extra:     push-up plank hold → row named · curl selected + squats → detected
"""
import json
import sys

runs = []
for a in sys.argv[1:]:
    label, path = a.split("=", 1)
    runs.append((label, json.load(open(path, encoding="utf8"))))

EXS = ["squat", "dumbbell_bicep_curl", "pushup", "dumbbell_bent_over_row", "dumbbell_side_bend"]


def synth_rows(d, ex):
    s = [v for k, v in d["synth"].items() if k.startswith(ex + "|") and v.get("test") == "full_partial"]
    n = len(s)
    if not n:
        return {}
    tot = lambda f: sum(x[f] for x in s)
    return {
        "synthetic cases (views × arm modes)": n,
        "full reps valid (of 6 each)": f"{tot('fullValid')}/{6 * n}",
        "partial rejected as partial_range (of 3 each)": f"{tot('partialRejected')}/{3 * n}",
        "partial counted VALID": tot("partialValid"),
        "partial dropped (not logged)": 3 * n - tot("partialLogged"),
        "form flags on full reps": tot("fullFlagged"),
        "different movement (synthetic)": tot("diffMovement"),
        "mismatch s (synthetic)": round(sum(x["mismatchS"] for x in s), 1),
        "error shown at start after a rep, ms (avg)": round(tot("carryMs") / n),
    }


def real_rows(d, ex):
    out = {}
    for q in ("good", "bad"):
        r = [v for k, v in d["real"].items() if k.startswith(ex + "|") and k.endswith("|" + q) and "|user|" not in k]
        if not r:
            continue
        tot = lambda f: sum(x[f] for x in r)
        if q == "good":
            out["real good: valid / GT reps"] = f"{tot('valid')}/{tot('gtReps')}"
            out["real good: partial_range rejections"] = tot("partial")
            out["real good: valid reps with a form flag"] = f"{tot('flaggedValid')} ({100 * tot('flaggedValid') / max(1, tot('valid')):.1f}%)"
            out["real good: false-mismatch s"] = round(tot("mismatchS"), 1)
            mins = tot("minutes")
            out["real good: error carried to start, ms/min"] = round(sum(x["carryPerMin"] * x["minutes"] for x in r) / max(mins, 1e-6))
            out["real good: GT-partial reps counted valid"] = f"{tot('gtPartialValid')}/{tot('gtPartial')}"
        else:
            out["real bad: valid / attempts"] = f"{tot('valid')}/{tot('attempts')}"
            out["real bad: partial_range rejections"] = tot("partial")
            out["real bad: GT-partial reps counted valid"] = f"{tot('gtPartialValid')}/{tot('gtPartial')}"
            out["real bad: mismatch s"] = round(tot("mismatchS"), 1)
    u = [v for k, v in d["real"].items() if k.startswith(ex + "|user|")]
    if u:
        out["user clips: valid reps with a form flag"] = f"{sum(x['flaggedValid'] for x in u)}/{sum(x['valid'] for x in u)}"
    return out


def extra_rows(d, ex):
    out = {}
    if ex == "pushup":
        p = [v for k, v in d["synth"].items() if k.endswith("|plank_hold")]
        if p:
            out["plank hold: row named (cases)"] = sum(1 for x in p if x["rowNamed"])
            out["plank hold: mismatch s"] = round(sum(x["mismatchS"] for x in p), 1)
    if ex == "dumbbell_bicep_curl":
        c = [v for k, v in d["synth"].items() if k.endswith("|curl_squats")]
        if c:
            out["curl selected, doing squats: detected (cases)"] = f"{sum(1 for x in c if x['detected'])}/{len(c)}"
    return out


for ex in EXS:
    rows = {}
    for label, d in runs:
        for f in (synth_rows, real_rows, extra_rows):
            for k, v in f(d, ex).items():
                rows.setdefault(k, {})[label] = v
    if not rows:
        continue
    print(f"\n### {ex}\n")
    print("| metric | " + " | ".join(l for l, _ in runs) + " |")
    print("|---|" + "---|" * len(runs))
    for k, vals in rows.items():
        print(f"| {k} | " + " | ".join(str(vals.get(l, "—")) for l, _ in runs) + " |")
