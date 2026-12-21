"""
QA Part D — FYP-format tables (Module 3), charts and the supported-angles table, built only from
the CSVs analyze.py wrote.   python ml-pipeline/fitness7/part_d/report_tables.py

Writes docs/testing/results/raw/part-d/part_d.json (tables in the same row format as every other
QA table, so build_report.py includes them), results/part-d/supported_angles.csv, charts/*.png.
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

REPO = Path(__file__).resolve().parents[3]
RES = REPO / "docs" / "testing" / "results" / "part-d"
RAW = REPO / "docs" / "testing" / "results" / "raw" / "part-d"
CH = RES / "charts"
RAW.mkdir(parents=True, exist_ok=True)
CH.mkdir(parents=True, exist_ok=True)
EX = ["squat", "dumbbell_bicep_curl", "pushup", "dumbbell_bent_over_row", "dumbbell_side_bend"]
NAME = {"squat": "Squat", "dumbbell_bicep_curl": "Bicep curl", "pushup": "Push-up",
        "dumbbell_bent_over_row": "Bent-over row", "dumbbell_side_bend": "Side bend"}
VIEW_YAW = {"front": 0, "diagonal": 45, "side": 90}
SPEC_VIEWS = {"dumbbell_side_bend": {"front"}}            # movementSpecs views (side bend: front only)
CRIT = ("rep error ≤ 1 per 10 · valid/invalid ≥ 90 % · good-form rejected ≤ 5 % · form-error recall ≥ 85 % · "
        "false alarms ≤ 1/min · false 'different movement' < 2.5 s")
MODULE = "Module 3 — Real-Time Pose Detection & Form Correction (AI engine)"


def f(x, nd=1, suf=""):
    return "—" if x is None or (isinstance(x, float) and np.isnan(x)) else f"{round(float(x), nd)}{suf}"


def actual(m):
    return (f"rep acc {f(m.get('rep_accuracy_pct'), 1, ' %')} ({f(m.get('rep_error_per_10'), 2)}/10) · valid/invalid {f(m.get('valid_invalid_acc_pct'), 1, ' %')} · "
            f"good rejected {f(m.get('good_false_rejection_pct'), 1, ' %')} · form recall {f(m.get('form_error_recall_pct'), 1, ' %')} · "
            f"false alarms {f(m.get('false_alarms_per_min'), 2)}/min · diff. movement {f(m.get('mismatch_s_per_session_good'), 2)} s")


def failed(m):
    keys = ["rep_error_le_1_per_10", "valid_invalid_ge_90", "good_false_rejection_le_5", "form_recall_ge_85", "false_alarms_le_1_min", "mismatch_lt_2_5_s"]
    lab = ["rep error", "valid/invalid", "good rejected", "form recall", "false alarms", "diff. movement"]
    return [l for k, l in zip(keys, lab) if str(m.get(k)) == "False"]


tables = []


def table(key, level, title, objective, rows, number=None):
    tables.append({"key": key, "layer": "part-d", "level": level, "module": MODULE, "title": title, "objective": objective,
                   "rows": [{"no": i + 1, **r} for i, r in enumerate(rows)], **({"number": number} if number else {})})


# ── D-A: real clips through the real live page ───────────────────────────────
da = pd.read_csv(RES / "da_summary.csv")
for ex in EX:
    rows = []
    for _, m in da[da.exercise == ex].iterrows():
        m = m.to_dict()
        v = m["view"]
        if v == "user":
            continue
        note = " (outside the exercise's camera views by design)" if ex in SPEC_VIEWS and v not in SPEC_VIEWS[ex] and v != "all" else ""
        fl = failed(m)
        rows.append({"name": f"{NAME[ex]} — {v} view, real clips{note}" if v != "all" else f"{NAME[ex]} — all views",
                     "attr": f"{int(m['clips'])} clips ({int(m['good_clips'])} good / {int(m['bad_clips'])} bad form), {int(m['ref_reps_good'])} reference reps (good form)",
                     "expected": CRIT, "actual": actual(m) + (f" — misses: {', '.join(fl)}" if fl else ""),
                     "result": "Pass" if not fl else "Fail"})
    table(f"PD-DA-{ex}", "functional", f"{NAME[ex]}: dataset clips through the live Workout page (fake webcam)",
          f"To verify that the live app counts, accepts / rejects and cues {NAME[ex].lower()} reps on real recorded footage "
          f"(evaluation subjects 003, 008, 020, 022, 023; front / diagonal / side) against the acceptance criteria. In-sample: "
          f"the spec bands and the shipped classifier were built from all dataset subjects.", rows)

team = da[da.view == "user"]
if len(team):
    rows = [{"name": f"{NAME[m.exercise]} — team clips (never used to build the engine)",
             "attr": f"{int(m.clips)} clips, {int(m.ref_reps_good)} reference reps",
             "expected": "rep error ≤ 1 per 10 · good-form rejected ≤ 5 %",
             "actual": actual(m._asdict()) + (lambda ms: f" — misses: {', '.join(ms)}" if ms else "")(
                 [l for l, bad in (("rep error", m.rep_error_per_10 > 1), ("good rejected", m.good_false_rejection_pct > 5)) if bad]),
             "result": "Pass" if (m.rep_error_per_10 <= 1 and m.good_false_rejection_pct <= 5) else "Fail"} for m in team.itertuples()]
    table("PD-DA-team", "functional", "Held-out team clips through the live Workout page",
          "To verify rep counting and good-form acceptance on the only footage the engine has never seen (team recordings).", rows)

# ── D-B: virtual camera ──────────────────────────────────────────────────────
db = pd.read_csv(RES / "db_summary.csv")
db["yaw_n"] = pd.to_numeric(db.yaw, errors="coerce")
for ex in EX:
    rows = []
    sub = db[db.exercise == ex]
    sweep = sub[(sub.height == "waist") & (sub.distance == 2) & (sub.dropout == 0)].sort_values("yaw_n")
    others = sub[~sub.index.isin(sweep.index) & sub.yaw_n.notna()].sort_values(["yaw_n", "height", "distance", "dropout"])
    for _, m in pd.concat([sweep, others]).iterrows():
        m = m.to_dict()
        fl = failed(m)
        rows.append({"name": f"yaw {int(m['yaw_n'])}° · camera {m['height']} · {m['distance']} m · dropout {int(100 * m['dropout'])} %",
                     "attr": f"{int(m['clips'])} clips re-filmed, {int(m['ref_reps_good'])} reference reps (good form)",
                     "expected": CRIT, "actual": actual(m) + (f" — misses: {', '.join(fl)}" if fl else ""), "result": "Pass" if not fl else "Fail"})
    table(f"PD-DB-{ex}", "unit", f"createMovementSession('{ex}') {NAME[ex]} viewpoint robustness (virtual camera)",
          f"To verify the engine's geometry and rules for the {NAME[ex].lower()} at camera angles 0–180° (15° steps), camera height "
          f"waist / floor / high, 1.5 / 2 / 3 m and 0 / 5 / 15 % landmark dropout, by re-filming recorded 3-D movements. Tests engine "
          f"geometry / rules; does not test MediaPipe detection at that angle.", rows)

# ── D-C: latency + fps ───────────────────────────────────────────────────────
rows = []
dcl = RES / "dc_latency.csv"
if dcl.exists():
    for m in pd.read_csv(dcl).itertuples():
        cue, rep = m.overlay_cue_p95, m.rep_latency_p95
        has = lambda x: x is not None and not (isinstance(x, float) and np.isnan(x))  # noqa: E731
        lat_txt = (f"cue p95 {f(cue, 0, ' ms')} (p50 {f(m.overlay_cue_p50, 0, ' ms')}, {int(m.overlay_errors)} errors; render {f(m.render_lag_p95, 0, ' ms')}) · "
                   f"rep counter p95 {f(rep, 0, ' ms')} · processing {f(m.fps_mean)} fps (min {f(m.fps_min, 0)}) · camera {f(m.camera_fps)} fps · "
                   f"inference {f(m.infer_mean_ms)} / p95 {f(m.infer_p95_ms)} ms · long tasks {f(m.longtasks_per_min)}/min · first pose {f(m.first_pose_ms_mean, 0, ' ms')}")
        if m.model == "lite":
            ok = m.lite_share >= 0.5
            rows.append({"name": f"{NAME.get(m.exercise, m.exercise)} — stress: CPU ×6 slower, bad-form clip ×{m.runs}",
                         "attr": "live page, fake webcam (15 fps clip), DevTools CPU throttling ×6",
                         "expected": "the app falls back to the lite model (≥ 2 s below 20 fps) and keeps tracking (stress test; the 20 fps target applies to the full model)",
                         "actual": f"lite model {f(100 * m.lite_share, 0, ' %')} of the time · " + lat_txt, "result": "Pass" if ok else "Fail"})
            continue
        miss = []
        if has(cue) and cue > 300:
            miss.append("feedback latency")
        if has(rep) and rep > 200:
            miss.append("rep counter")
        if m.fps_min < 20:
            miss.append("fps")
        rows.append({"name": f"{NAME.get(m.exercise, m.exercise)} — full model, bad-form clip ×{m.runs}",
                     "attr": "live page, fake webcam (15 fps clip), this laptop",
                     "expected": "feedback (crossing → cue) p95 ≤ 300 ms · rep counter ≤ 200 ms (p95) · processing ≥ 20 fps",
                     "actual": lat_txt + (f" — misses: {', '.join(miss)}" if miss else "") + ("" if has(cue) else " (no form error to time)"),
                     "result": "Fail" if miss else "Pass"})
ct = RES / "dc" / "clear_time.csv"
if ct.exists():
    c = pd.read_csv(ct)
    for fps in (30, 15):
        x = c[c.fps == fps]
        rows.append({"name": f"Error clearing time at {fps} fps (synthetic timed faults, real session)", "attr": f"{len(x)} faults, 5 exercises",
                     "expected": "cue removed soon after the person is back in good form (no target set; measured)",
                     "actual": f"{int(x.cleared_after_ms.min())}–{int(x.cleared_after_ms.max())} ms (median {int(x.cleared_after_ms.median())} ms)", "result": "Pass"})
table("PD-DC", "functional", "Live feedback latency, rep-counter latency, frame rate and error clearing",
      "To verify the live page shows a form cue within 300 ms of the fault (p95), updates the rep counter within 200 ms and keeps ≥ 20 fps "
      "with the full model, falls back to the lite model on a slow CPU, and clears cues once form is good again.", rows)

# ── wrong exercise (live + offline) and auto-end ─────────────────────────────
rows = []
sw = RES / "da_switch.csv"
if sw.exists():
    for m in pd.read_csv(sw).itertuples():
        ok_det = m.detected and m.detect_s == m.detect_s and m.detect_s <= 5
        miss = [] if ok_det else ["wrong exercise ≤ 5 s"]
        if m.counted_reps:
            miss.append("no wrong reps")
        rows.append({"name": f"{NAME[m.selected]} selected, {NAME[m.done].lower()} done ({m.view} view)", "attr": m.run.split("__")[0],
                     "expected": "alert ≤ 5 s naming the real exercise; no rep counted; outcome 'wrong exercise'",
                     "actual": (f"alert after {f(m.detect_s)} s as {m.named_as}" if m.detected else "no alert during the session") +
                               f" · counted {int(m.counted_reps)} · outcome {m.outcome}" + (f" — misses: {', '.join(miss)}" if miss else ""),
                     "result": "Fail" if miss else "Pass"})
log = RES / "probes" / "validate_switch.log"
if log.exists():
    import re
    t = log.read_text(encoding="utf-8", errors="ignore")
    m = re.search(r"real-footage switches: (\d+) \| flagged ≤4 s (\d+) \(([\d.]+)%\) \| flagged at all (\d+) \(([\d.]+)%\) \| named correctly (\d+) \(([\d.]+)%\)", t)
    if m:
        rows.append({"name": "Mid-set switches on real footage (offline, all subjects)", "attr": f"{m.group(1)} switches: two clips of the same person and view joined",
                     "expected": "flagged within 4 s in ≥ 90 % (validation-results target)",
                     "actual": f"≤ 4 s {m.group(3)} % · flagged at all {m.group(5)} % · named correctly {m.group(7)} % — misses: wrong exercise ≤ 5 s",
                     "result": "Pass" if float(m.group(3)) >= 90 else "Fail"})
table("PD-SW", "functional", "Wrong exercise detected (live app and real-footage switches)",
      "To verify that doing a different exercise from the one selected is flagged within 5 s, named, and never counted.", rows)
ae = RES / "da_autoend.csv"
if ae.exists():
    rows = [{"name": f"{NAME[m.done]}: Custom 1 × 5, set ends by itself", "attr": m.run.split("__")[0], "expected": "'Set 1 complete' → summary opens by itself; 5 valid reps",
             "actual": f"auto-ended {bool(m.auto_ended)} · {int(m.counted_reps)} valid · outcome {m.outcome}",
             "result": "Pass" if (m.auto_ended and m.counted_reps == 5) else "Fail"} for m in pd.read_csv(ae).itertuples()]
    table("PD-AUTO", "functional", "Set auto-end at the target on real clips (live app)",
          "To verify the live session ends by itself when the set's rep target is reached.", rows)

(RAW / "part_d.json").write_text(json.dumps({"file": "part_d", "layer": "part-d", "generated": datetime.now(timezone.utc).isoformat(),
                                             "tables": tables}, indent=1, ensure_ascii=False), encoding="utf-8")

# ── supported angles ─────────────────────────────────────────────────────────
# Real views (0° front, 45° diagonal, 90° side) are judged on the REAL clips (D-A):
#   Recommended  rep error ≤ 1 per 10 and good-form rejection ≤ 5 %
#   Supported    rep error ≤ 2 per 10
#   Not supported otherwise, or outside the exercise's camera views by design
# Other angles (virtual camera only) inherit the verdict of the nearest real view when their virtual
# rep accuracy is within 5 points of the virtual accuracy at that view (the re-projection itself
# costs accuracy, so virtual values are compared with virtual values), else one level lower.
LEVELS = ["Not supported", "Supported", "Recommended"]
rows = []
sweep = db[(db.height == "waist") & (db.distance == 2) & (db.dropout == 0) & db.yaw_n.notna()]
for ex in EX:
    sv = sweep[sweep.exercise == ex].set_index("yaw_n")
    real = {}
    for view, yaw in VIEW_YAW.items():
        r = da[(da.exercise == ex) & (da.view == view)]
        if not len(r):
            continue
        r = r.iloc[0]
        if ex in SPEC_VIEWS and view not in SPEC_VIEWS[ex]:
            lv, why = 0, "outside the exercise's camera views by design (front only)"
        elif r.rep_error_per_10 <= 1 and r.good_false_rejection_pct <= 5:
            lv, why = 2, "real clips: rep error ≤ 1/10 and good-form rejection ≤ 5 %"
        elif r.rep_error_per_10 <= 2:
            lv, why = 1, f"real clips: rep error {r.rep_error_per_10:g}/10, good-form rejection {r.good_false_rejection_pct:g} %"
        else:
            lv, why = 0, f"real clips: rep error {r.rep_error_per_10:g}/10"
        real[yaw] = (lv, why, r)
    for yaw in sorted(sv.index):
        m = sv.loc[yaw]
        if int(yaw) in real:
            lv, why, r = real[int(yaw)]
        else:
            near = min(real, key=lambda y: abs(y - yaw))
            lv0, _, r = real[near]
            ref_acc = sv.loc[near].rep_accuracy_pct
            drop = (ref_acc - m.rep_accuracy_pct) if (ref_acc == ref_acc and m.rep_accuracy_pct == m.rep_accuracy_pct) else 99
            lv = lv0 if drop <= 5 else max(0, lv0 - 1)
            why = f"virtual camera vs {near}°: {m.rep_accuracy_pct:g} % vs {ref_acc:g} % ({'within' if drop <= 5 else 'more than'} 5 points)"
            if yaw > 90:
                lv, why = 0, (f"behind the person: no real footage and MediaPipe detection untested there — the virtual camera "
                              f"only shows the engine's geometry would still count ({m.rep_accuracy_pct:g} %)")
            elif ex in SPEC_VIEWS and int(yaw) > 15:
                lv, why = 0, "outside the exercise's camera views by design (front only)"
            r = None
        rows.append({"exercise": ex, "yaw": int(yaw), "verdict": LEVELS[lv], "why": why,
                     "virtual_rep_acc_pct": m.rep_accuracy_pct, "virtual_good_rejected_pct": m.good_false_rejection_pct,
                     "real_rep_err_per_10": None if r is None else r.rep_error_per_10,
                     "real_good_rejected_pct": None if r is None else r.good_false_rejection_pct})
pd.DataFrame(rows).to_csv(RES / "supported_angles.csv", index=False)

# ── charts ───────────────────────────────────────────────────────────────────
fig, axes = plt.subplots(1, 5, figsize=(18, 3.6), sharey=True)
for ax, ex in zip(axes, EX):
    s = sweep[sweep.exercise == ex].sort_values("yaw_n")
    ax.plot(s.yaw_n, s.rep_accuracy_pct, "-o", color="#8BC34A", ms=3, label="virtual camera (D-B)")
    for view, yaw in VIEW_YAW.items():
        r = da[(da.exercise == ex) & (da.view == view)]
        if len(r):
            ax.plot(yaw, r.iloc[0].rep_accuracy_pct, "s", color="#E53935", ms=7, label="real clips, live app (D-A)" if view == "front" else None)
    ax.axhline(90, ls="--", color="#9E9E9E", lw=1)
    ax.set_title(NAME[ex]); ax.set_xlabel("camera angle (°, 0 = front)"); ax.set_xticks([0, 45, 90, 135, 180])
axes[0].set_ylabel("rep accuracy %"); axes[0].set_ylim(0, 105); axes[0].legend(fontsize=7, loc="lower left")
fig.suptitle("Rep accuracy vs camera angle (dashed: 90 % = 1 error per 10 reps)")
fig.tight_layout(); fig.savefig(CH / "accuracy_vs_angle.png", dpi=140); plt.close(fig)

clips = pd.read_csv(RES / "da_clips.csv")
lat = [(r.exercise, x) for r in clips.itertuples() if isinstance(r.rep_latency_ms, str) for x in json.loads(r.rep_latency_ms)]
if lat:
    fig, ax = plt.subplots(figsize=(7, 3.6))
    for ex in EX:
        xs = [x for e, x in lat if e == ex]
        if xs:
            ax.hist(xs, bins=np.arange(-400, 1200, 50), alpha=0.55, label=f"{NAME[ex]} (n={len(xs)})")
    ax.axvline(200, ls="--", color="#E53935", lw=1)
    ax.set_xlabel("rep completion → counter on screen (ms)"); ax.set_ylabel("reps"); ax.legend(fontsize=7)
    ax.set_title("Rep-counter latency, live app on real clips (dashed: 200 ms target)")
    fig.tight_layout(); fig.savefig(CH / "rep_latency_hist.png", dpi=140); plt.close(fig)

if dcl.exists():
    d = pd.read_csv(dcl)
    fig, ax = plt.subplots(figsize=(7, 3.4))
    lab = [f"{NAME[e]}\n{m}" for e, m in zip(d.exercise, d.model)]
    ax.bar(lab, d.fps_mean, color=["#8BC34A" if m == "full" else "#78909C" for m in d.model])
    ax.scatter(lab, d.fps_min, color="#E53935", zorder=3, label="min")
    ax.axhline(20, ls="--", color="#9E9E9E", lw=1); ax.set_ylabel("processing fps"); ax.legend(fontsize=7)
    ax.set_title("Live processing frame rate (bars: mean, dots: min; dashed: 20 fps)")
    plt.xticks(fontsize=7); fig.tight_layout(); fig.savefig(CH / "fps.png", dpi=140); plt.close(fig)
print(f"{len(tables)} tables, {sum(len(t['rows']) for t in tables)} rows → {RAW / 'part_d.json'}")
