"""Part D review (no new runs): re-reads the recorded D-A / D-C results and answers
  1. feedback latency: live metric vs the latency harness (timed faults, same engine)
  2. bad-form recall split by whether the check can reject a rep (advisory vs rejecting)
  3. rep accuracy at the supported camera setup only (the app's camera hints)
Writes docs/testing/results/part-d/review/*.csv and review.json."""
import collections
import glob
import json
import re
from pathlib import Path

import pandas as pd

RES = Path(__file__).resolve().parents[3] / "docs" / "testing" / "results" / "part-d"
OUT = RES / "review"
OUT.mkdir(exist_ok=True)

# camera hints (utils/exerciseCatalog.js cameraHint, read-only): squat / curl / side bend face
# the camera, push-up / row side-on or 45°
SUPPORTED = {"squat": ["front"], "dumbbell_bicep_curl": ["front"], "dumbbell_side_bend": ["front"],
             "pushup": ["side", "diagonal"], "dumbbell_bent_over_row": ["side", "diagonal"]}
NAME = {"squat": "Squat", "dumbbell_bicep_curl": "Bicep curl", "pushup": "Push-up",
        "dumbbell_bent_over_row": "Bent-over row", "dumbbell_side_bend": "Side bend"}

# ── 3. rep accuracy at the supported setup (same formula as analyze.group_metrics) ──
clips = pd.read_csv(RES / "da_clips.csv")
rows = []
for ex, views in SUPPORTED.items():
    for part, sel in (("supported", clips.view.isin(views)), ("outside supported setup", ~clips.view.isin(views + ["user"]))):
        g = clips[(clips.exercise == ex) & sel & (clips.quality == "good")]
        ref = g.ref_in_window.sum()
        err = (g.valid - g.ref_in_window).abs().sum()
        att = g.attempts.sum()
        rows.append({"exercise": ex, "setup": part, "views": "/".join(views) if part == "supported" else "other",
                     "clips": len(g), "ref_reps": int(ref), "counted": int(g.valid.sum()),
                     "rep_accuracy_pct": round(100 * (1 - err / ref), 1) if ref else None,
                     "rep_error_per_10": round(10 * err / ref, 2) if ref else None,
                     "good_rejected_pct": round(100 * (att - g.valid.sum()) / att, 1) if att else None})
sup = pd.DataFrame(rows)
sup["meets_rep_error"] = sup.rep_error_per_10 <= 1
sup["meets_good_rejected"] = sup.good_rejected_pct <= 5
sup.to_csv(OUT / "rep_accuracy_supported.csv", index=False)

# ── 2. bad-form reps: flagged by a rejecting check vs advisory-only checks ──
adv = collections.defaultdict(set)
for line in (RES / "probes" / "form_check_audit.md").read_text(encoding="utf-8").splitlines():
    c = [x.strip() for x in line.strip().strip("|").split("|")]
    if len(c) > 4 and "(advisory)" in c[3]:
        adv[c[0]].add(c[1])
NON_FORM = {"partial_range", "different_movement", "too_fast", "too_slow"}
st = collections.defaultdict(collections.Counter)
for f in glob.glob(str(RES / "da" / "raw" / "*_bad_*.json")):
    s = json.loads(Path(f).read_text(encoding="utf-8"))["session"]
    if not s:
        continue
    ex = s["exercise_type"]
    for r in s["reps"]:
        st[ex]["attempts"] += 1
        keys = {re.sub(r"_(left|right)$", "", e["key"]) for e in r["errors"]}
        form = {k for k in keys if not k.startswith(("range", "travel"))}
        rr = r["rejected_reason"]
        rej_form = (not r["valid"]) and rr and rr not in NON_FORM and not rr.startswith("travel")
        rej_range = (not r["valid"]) and not rej_form
        st[ex]["flagged_any"] += (not r["valid"]) or bool(form)
        st[ex]["rejected_range"] += rej_range
        st[ex]["rejected_form"] += bool(rej_form)
        st[ex]["form_error_any"] += bool(form)
        st[ex]["flagged_rejecting_check"] += bool(rej_form) or any(k not in adv[ex] for k in form)
rec = []
for ex in SUPPORTED:
    c = st[ex]
    a = c["attempts"]
    pct = lambda k: round(100 * c[k] / a, 1) if a else None  # noqa: E731
    rec.append({"exercise": ex, "bad_attempts": a, "advisory_checks": ", ".join(sorted(adv[ex])) or "none",
                "rejecting_form_checks": "none (range / severe tier only)" if ex in ("squat", "dumbbell_bicep_curl") else "all form checks",
                "flagged_any_pct": pct("flagged_any"), "rejected_range_pct": pct("rejected_range"),
                "rejected_form_pct": pct("rejected_form"), "form_error_recorded_pct": pct("form_error_any"),
                "flagged_by_rejecting_check_pct": pct("flagged_rejecting_check")})
pd.DataFrame(rec).to_csv(OUT / "bad_form_by_check_type.csv", index=False)

# ── 1. latency: live metric definition vs harness ──
lat = []
for f in sorted(glob.glob(str(RES / "dc" / "raw" / "*__full__*.json"))):
    d = json.loads(Path(f).read_text(encoding="utf-8"))
    dbg = d["qa"].get("debug") or []
    last = [x["lat"] for x in dbg if isinstance(x, dict) and x.get("lat")]
    if last:
        n, j50, j95, s50, s95, c50, c95 = last[-1]
        lat.append({"run": Path(f).stem, "exercise": d.get("exercise"), "errors": n, "joint_p50": j50, "joint_p95": j95,
                    "shown_p50": s50, "shown_p95": s95, "cue_p50": c50, "cue_p95": c95,
                    "cue_with_joint": abs(c95 - j95) <= 300})
lat = pd.DataFrame(lat)
lat.to_csv(OUT / "live_latency_runs.csv", index=False)
h = []
for line in (RES / "dc" / "latency_harness_current.md").read_text(encoding="utf-8").splitlines():
    m = re.match(r"\| (30|15) \| (.+?) \| (movement|event) \| (\d+) ms \| (\d+) ms \| (\d+) ms \|", line)
    if m:
        h.append({"fps": int(m.group(1)), "case": m.group(2), "kind": m.group(3), "joint_ms": int(m.group(4)),
                  "shown_ms": int(m.group(5)), "cue_ms": int(m.group(6))})
h = pd.DataFrame(h)
hs = (h.groupby(["fps", "kind"])[["joint_ms", "shown_ms", "cue_ms"]].quantile(0.95).round(0).reset_index())
hs.to_csv(OUT / "harness_latency_p95.csv", index=False)
long = lat[lat.cue_p95 > 300]
summary = {
    "supported": sup.to_dict("records"),
    "bad_form": rec,
    "live_runs_over_300": int(len(long)),
    "live_runs_over_300_cue_with_joint": int(long.cue_with_joint.sum()),
    "harness": hs.to_dict("records"),
}
(OUT / "review.json").write_text(json.dumps(summary, indent=1, default=str), encoding="utf-8")
print(sup.to_string()); print(pd.DataFrame(rec).to_string()); print(hs.to_string())
print("live runs cue p95 > 300:", len(long), "of which the red joint arrives with the cue:", int(long.cue_with_joint.sum()))
