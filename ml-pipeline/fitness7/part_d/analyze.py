"""
QA Part D — metrics, CSVs and charts from the recorded runs only (no number is typed in).

  python ml-pipeline/fitness7/part_d/analyze.py

Inputs  (docs/testing/results/part-d/): manifest.csv, reference_counts.csv, offline_events.json,
        da/raw/*.json (real app, fake webcam), dc/raw/*.json (latency repeats), db/raw_*.csv
        (virtual camera), dc/latency_harness_current.log, probe outputs
Outputs : da_clips.csv, da_summary.csv, db_summary.csv, dc_latency.csv, dc_fps.csv,
          confusion_*.csv, supported_angles.csv, part_d_summary.json, charts/*.png
Definitions (also in the report):
  reference reps  = independent heavy-model peak count (reference_counts.py), counted only inside
                    the window the app tracked (live: from 'Recording reps' to End)
  rep accuracy    = 1 − Σ|counted − reference| / Σ reference   (good-form clips; counted = valid reps)
  valid/invalid   = per rep attempt: good-form rep counted cleanly = correct, bad-form rep
                    flagged (not counted or a form error recorded) = correct
  form recall     = bad-form rep attempts with ≥ 1 form error (range / mismatch keys excluded)
  false alarms/min= form cues (rising edges, saved error_counts) per active minute, good-form clips
"""
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

RES = Path(__file__).resolve().parents[3] / "docs" / "testing" / "results" / "part-d"
CH = RES / "charts"
CH.mkdir(parents=True, exist_ok=True)
EX_ORDER = ["squat", "dumbbell_bicep_curl", "pushup", "dumbbell_bent_over_row", "dumbbell_side_bend"]
EX_NAME = {"squat": "Squat", "dumbbell_bicep_curl": "Bicep curl", "pushup": "Push-up",
           "dumbbell_bent_over_row": "Bent-over row", "dumbbell_side_bend": "Side bend"}
RANGE = ("range", "partial_range", "travel_", "exercise_mismatch")
is_form = lambda k: bool(k) and not str(k).startswith(RANGE)  # noqa: E731
VIEW_YAW = {"front": 0, "diagonal": 45, "side": 90}


def pct(x, p):
    x = [v for v in x if v is not None and not (isinstance(v, float) and math.isnan(v))]
    return float(np.percentile(x, p)) if x else None


ref = pd.read_csv(RES / "reference_counts.csv")
ref["peaks"] = ref.peak_times.apply(json.loads)
REF = ref.set_index("id")
OFF = json.loads((RES / "offline_events.json").read_text())


# ── D-A: real app, fake webcam ───────────────────────────────────────────────
def load_runs(folder):
    out = []
    for f in sorted((RES / folder / "raw").glob("*.json")):
        out.append(json.loads(f.read_text()))
    return out


def da_row(r):
    s, q = r.get("session") or {}, r.get("qa") or {}
    row = {k: r.get(k) for k in ("id", "run", "exercise", "quality", "view", "source", "subject", "model_mode")}
    row["error"] = r.get("error")
    if r.get("error") or not s or q.get("firstFrame") is None:
        return row
    lead = r.get("lead_ms", 0)
    ff = q["firstFrame"]
    t_rec = (r["recording_ms"] - ff - lead) / 1000          # clip time when tracking started
    t_end = (r["end_click_ms"] - ff - lead) / 1000
    peaks = REF.loc[r["id"], "peaks"] if r["id"] in REF.index else []
    row["ref_total"] = len(peaks)
    row["ref_in_window"] = sum(1 for p in peaks if t_rec <= p <= t_end)
    row["tracked_from_s"] = round(t_rec, 2)
    reps = s.get("reps") or []
    row["attempts"] = len(reps)
    row["valid"] = sum(1 for x in reps if x.get("valid"))
    row["rejected"] = row["attempts"] - row["valid"]
    errs = lambda x: [e.get("key") if isinstance(e, dict) else e for e in (x.get("errors") or x.get("errors_detected") or [])]  # noqa: E731
    row["valid_clean"] = sum(1 for x in reps if x.get("valid") and not any(is_form(k) for k in errs(x)))
    row["flagged"] = row["attempts"] - row["valid_clean"]
    row["with_form_error"] = sum(1 for x in reps if any(is_form(k) for k in errs(x)))
    row["form_cues"] = sum(n for k, n in (s.get("error_counts") or {}).items() if is_form(k))
    row["active_min"] = (s.get("active_seconds") or 0) / 60
    row["mismatch_s"] = sum((e.get("duration_ms") or 0) for e in (s.get("mismatch_episodes") or [])) / 1000
    row["outcome"] = s.get("outcome")
    rej = s.get("rejected_reasons") or {}
    row["rejected_reasons"] = json.dumps(rej)
    row["form_keys"] = json.dumps({k: n for k, n in (s.get("error_counts") or {}).items() if is_form(k)})
    dbg = [d for d in q.get("debug", []) if d.get("realFps")]
    row["fps_mean"] = float(np.mean([d["realFps"] for d in dbg])) if dbg else None
    row["fps_min"] = float(np.min([d["realFps"] for d in dbg])) if dbg else None
    row["model_lite_share"] = (sum(1 for d in dbg if d.get("model") == "lite") / len(dbg)) if dbg else None
    inf = q.get("infer") or []
    row["infer_mean_ms"] = float(np.mean(inf)) if inf else None
    row["infer_p95_ms"] = pct(inf, 95)
    row["longtasks_per_min"] = len(q.get("longtasks") or []) / max(1e-9, (r["end_click_ms"] - r["recording_ms"]) / 60000)
    row["first_pose_ms"] = round(q["firstPose"] - r["start_click_ms"]) if q.get("firstPose") else None
    # ── latency vs the engine's own offline event times ──
    off = OFF.get(r["id"], {})
    base = ff + lead
    ui_reps = [t for (t, txt), (t0, txt0) in zip(q.get("reps", [])[1:], q.get("reps", [])[:-1]) if rep_num(txt) > rep_num(txt0)]
    off_valid = [base + x["end_t"] for x in off.get("reps", []) if x["valid"]]
    row["rep_latency_ms"] = json.dumps(match(ui_reps, off_valid, r["recording_ms"]))
    ui_cues = [(t, txt or "") for t, txt in q.get("cues", [])]
    lat = []
    for c in off.get("cues", []):
        if not c["form"] or not c.get("text"):
            continue
        tw = base + c["t"]
        if tw < r["recording_ms"]:
            continue
        hit = next((t for t, txt in ui_cues if t >= tw - 300 and t <= tw + 1500 and c["text"] in txt), None)
        if hit is not None:
            lat.append(round(hit - tw))
    row["cue_latency_ms"] = json.dumps(lat)    # cross-engine matching: diagnostic only (not reported)
    # the page's own live latency (debug overlay, one clock): last sample = stats over the run's errors
    lats = [d["lat"] for d in q.get("debug", []) if d.get("lat")]
    if lats:
        n, j50, j95, s50, s95, c50, c95 = lats[-1]
        row.update(overlay_errors=n, overlay_joint_p95=j95, overlay_cue_p50=c50, overlay_cue_p95=c95)
    rl = [d["renderLag"] for d in q.get("debug", []) if d.get("renderLag") == d.get("renderLag") and d.get("renderLag") is not None]
    row["render_lag_p95"] = pct(rl, 95)
    row["camera_fps"] = round(q.get("frames", 0) / max(1e-9, (r["end_click_ms"] - q["firstFrame"]) / 1000), 1)
    return row


def rep_num(txt):
    import re
    m = re.search(r"·\s*(\d+)\s*/", txt or "")
    return int(m.group(1)) if m else -1


def match(ui, off, t_min, window=1500):
    """Each UI increment ↔ the latest offline valid-rep end before it (within `window` ms)."""
    lat, used = [], set()
    for t in ui:
        cand = [(t - o, i) for i, o in enumerate(off) if i not in used and o >= t_min - 200 and -300 <= t - o <= window]
        if cand:
            d, i = min(cand)
            used.add(i)
            lat.append(round(d))
    return lat


def group_metrics(df):
    g = df[df.quality == "good"]
    b = df[df.quality == "bad"]
    ref_sum = g.ref_in_window.sum()
    err = (g.valid - g.ref_in_window).abs().sum()
    out = {
        "clips": len(df), "good_clips": len(g), "bad_clips": len(b),
        "ref_reps_good": int(ref_sum), "counted_good": int(g.valid.sum()), "attempts_good": int(g.attempts.sum()),
        "rep_abs_error_good": int(err),
        "rep_accuracy_pct": round(100 * (1 - err / ref_sum), 1) if ref_sum else None,
        "rep_error_per_10": round(10 * err / ref_sum, 2) if ref_sum else None,
        "attempt_accuracy_pct": round(100 * (1 - (g.attempts - g.ref_in_window).abs().sum() / ref_sum), 1) if ref_sum else None,
    }
    tp_good = g.valid_clean.sum()                     # good-form reps counted cleanly
    fn_good = g.attempts.sum() - tp_good              # good-form reps flagged (false rejection / false error)
    tp_bad = b.flagged.sum()                          # bad-form reps flagged
    fn_bad = b.attempts.sum() - tp_bad                # bad-form reps passed as clean
    tot = g.attempts.sum() + b.attempts.sum()
    out.update({
        "valid_invalid_acc_pct": round(100 * (tp_good + tp_bad) / tot, 1) if tot else None,
        "good_false_rejection_pct": round(100 * g.rejected.sum() / g.attempts.sum(), 1) if g.attempts.sum() else None,
        "good_flagged_pct": round(100 * fn_good / g.attempts.sum(), 1) if g.attempts.sum() else None,
        "flag_precision_pct": round(100 * tp_bad / (tp_bad + fn_good), 1) if (tp_bad + fn_good) else None,
        "flag_recall_pct": round(100 * tp_bad / (tp_bad + fn_bad), 1) if (tp_bad + fn_bad) else None,
        "form_error_recall_pct": round(100 * b.with_form_error.sum() / b.attempts.sum(), 1) if b.attempts.sum() else None,
        "false_alarms_per_min": round(g.form_cues.sum() / g.active_min.sum(), 2) if g.active_min.sum() else None,
        "mismatch_s_per_session_good": round(g.mismatch_s.mean(), 2) if len(g) else None,
        "mismatch_s_max_good": round(g.mismatch_s.max(), 2) if len(g) else None,
        "cm": dict(good_clean=int(tp_good), good_flagged=int(fn_good), bad_flagged=int(tp_bad), bad_clean=int(fn_bad)),
    })
    p, rc = out["flag_precision_pct"], out["flag_recall_pct"]
    out["flag_f1_pct"] = round(2 * p * rc / (p + rc), 1) if p and rc else None
    lat_r = [x for v in df.rep_latency_ms.dropna() for x in json.loads(v)]
    lat_c = [x for v in df.cue_latency_ms.dropna() for x in json.loads(v)]
    out.update({"rep_latency_p50": pct(lat_r, 50), "rep_latency_p95": pct(lat_r, 95), "rep_latency_n": len(lat_r),
                "fps_mean": round(df.fps_mean.mean(), 1) if df.fps_mean.notna().any() else None,
                "fps_min": float(df.fps_min.min()) if df.fps_min.notna().any() else None})
    return out


def criteria(m):
    """Acceptance per row: rep error ≤ 1/10, valid/invalid ≥ 90 %, good false rejection ≤ 5 %,
    form recall ≥ 85 %, false alarms ≤ 1/min, false 'different movement' < 2.5 s (mean)."""
    checks = {
        "rep_error_le_1_per_10": m.get("rep_error_per_10") is not None and m["rep_error_per_10"] <= 1,
        "valid_invalid_ge_90": m.get("valid_invalid_acc_pct") is not None and m["valid_invalid_acc_pct"] >= 90,
        "good_false_rejection_le_5": m.get("good_false_rejection_pct") is not None and m["good_false_rejection_pct"] <= 5,
        "form_recall_ge_85": m.get("form_error_recall_pct") is not None and m["form_error_recall_pct"] >= 85,
        "false_alarms_le_1_min": m.get("false_alarms_per_min") is not None and m["false_alarms_per_min"] <= 1,
        "mismatch_lt_2_5_s": m.get("mismatch_s_per_session_good") is not None and m["mismatch_s_per_session_good"] < 2.5,
    }
    return checks


summary = {}
da_runs = load_runs("da")
if da_runs:
    da = pd.DataFrame([da_row(r) for r in da_runs])
    da.to_csv(RES / "da_clips.csv", index=False)
    ok = da[da.error.isna() & da.attempts.notna()]
    rows = []
    for ex in EX_ORDER:
        for view in ["front", "diagonal", "side", "user", "all"]:
            sub = ok[(ok.exercise == ex) & ((ok.view == view) if view != "all" else (ok.source == "dataset"))]
            if not len(sub):
                continue
            m = group_metrics(sub)
            c = criteria(m)
            rows.append({"exercise": ex, "view": view, **{k: v for k, v in m.items() if k != "cm"}, **c,
                         "cm": json.dumps(m["cm"]), "result": "Pass" if all(c.values()) else "Fail"})
    pd.DataFrame(rows).to_csv(RES / "da_summary.csv", index=False)
    summary["da"] = {"runs": len(da_runs), "ok": int(len(ok)), "errors": da.error.dropna().tolist()}

# ── D-B: virtual camera ──────────────────────────────────────────────────────
dbf = sorted((RES / "db").glob("raw_*.csv"))
if dbf:
    db = pd.concat([pd.read_csv(f) for f in dbf])
    db["ref"] = db.id.map(lambda i: len(REF.loc[i, "peaks"]) if i in REF.index else np.nan)
    db["cm_valid_clean"] = np.nan
    rows = []
    for ex in EX_ORDER:
        for (yaw, height, dist, drop), sub in db[db.exercise == ex].groupby(["yaw", "height", "distance", "dropout"], dropna=False):
            g, b = sub[sub.quality == "good"], sub[sub.quality == "bad"]
            ref_sum = g.ref.sum()
            err = (g.valid - g.ref).abs().sum()
            tot = g.attempts.sum() + b.attempts.sum()
            flagged_b = b.rejected.sum() + np.minimum(b.reps_with_form_error, b.valid).sum()
            clean_g = g.valid.sum() - np.minimum(g.reps_with_form_error, g.valid).sum()
            m = {"exercise": ex, "yaw": yaw, "height": height if isinstance(height, str) else "", "distance": dist, "dropout": drop,
                 "clips": len(sub), "ref_reps_good": int(ref_sum), "counted_good": int(g.valid.sum()),
                 "rep_accuracy_pct": round(100 * (1 - err / ref_sum), 1) if ref_sum else None,
                 "rep_error_per_10": round(10 * err / ref_sum, 2) if ref_sum else None,
                 "valid_invalid_acc_pct": round(100 * (clean_g + flagged_b) / tot, 1) if tot else None,
                 "good_false_rejection_pct": round(100 * g.rejected.sum() / g.attempts.sum(), 1) if g.attempts.sum() else None,
                 "form_error_recall_pct": round(100 * b.reps_with_form_error.sum() / b.attempts.sum(), 1) if b.attempts.sum() else None,
                 "false_alarms_per_min": round(g.form_cues.sum() / g.minutes.sum(), 2) if g.minutes.sum() else None,
                 "mismatch_s_per_session_good": round(g.mismatch_s.mean(), 2), "tracking_loss_pct": round(sub.tracking_loss_pct.mean(), 2)}
            c = criteria(m)
            rows.append({**m, **c, "result": "Pass" if all(c.values()) else "Fail"})
    dbs = pd.DataFrame(rows)
    dbs.to_csv(RES / "db_summary.csv", index=False)
    summary["db"] = {"rows": int(len(db)), "clips": int(db.id.nunique())}

# ── D-C: latency runs + fps ──────────────────────────────────────────────────
dc_runs = load_runs("dc")
if dc_runs:
    dc = pd.DataFrame([da_row(r) for r in dc_runs])
    dc.to_csv(RES / "dc_runs.csv", index=False)
    rows = []
    for (ex, mode), sub in dc[dc.error.isna()].groupby(["exercise", "model_mode"]):
        lr = [x for v in sub.rep_latency_ms.dropna() for x in json.loads(v)]
        lc = [x for v in sub.cue_latency_ms.dropna() for x in json.loads(v)]
        rows.append({"exercise": ex, "model": mode, "runs": len(sub),
                     "rep_latency_mean": round(float(np.mean(lr)), 1) if lr else None, "rep_latency_p95": pct(lr, 95), "rep_n": len(lr),
                     "cue_latency_mean": round(float(np.mean(lc)), 1) if lc else None, "cue_latency_p95": pct(lc, 95), "cue_n": len(lc),
                     "overlay_cue_p50": round(sub.overlay_cue_p50.mean(), 0) if "overlay_cue_p50" in sub else None,
                     "overlay_cue_p95": float(sub.overlay_cue_p95.max()) if "overlay_cue_p95" in sub else None,
                     "overlay_joint_p95": float(sub.overlay_joint_p95.max()) if "overlay_joint_p95" in sub else None,
                     "overlay_errors": int(sub.overlay_errors.sum()) if "overlay_errors" in sub else 0,
                     "render_lag_p95": float(sub.render_lag_p95.max()) if sub.render_lag_p95.notna().any() else None,
                     "camera_fps": round(sub.camera_fps.mean(), 1),
                     "fps_mean": round(sub.fps_mean.mean(), 1), "fps_min": float(sub.fps_min.min()),
                     "lite_share": round(sub.model_lite_share.mean(), 2),
                     "infer_mean_ms": round(sub.infer_mean_ms.mean(), 1), "infer_p95_ms": round(sub.infer_p95_ms.max(), 1),
                     "longtasks_per_min": round(sub.longtasks_per_min.mean(), 1),
                     "first_pose_ms_mean": round(sub.first_pose_ms.mean())})
    pd.DataFrame(rows).to_csv(RES / "dc_latency.csv", index=False)
    summary["dc"] = {"runs": len(dc_runs)}

(RES / "part_d_summary.json").write_text(json.dumps(summary, indent=1, default=str))
print(json.dumps(summary, indent=1, default=str)[:1500])


# ── live wrong exercise (X-6a) + auto-end ────────────────────────────────────
def live_extra(folder):
    rows = []
    for f in sorted((RES / "da" / folder).glob("*.json")):
        r = json.loads(f.read_text())
        s, q = r.get("session") or {}, r.get("qa") or {}
        if not s or q.get("firstFrame") is None:
            rows.append({"run": r["run"], "error": r.get("error") or "no session"})
            continue
        # the movement starts when the lead-in ends: session-clock time of that moment
        move_start_s = (r.get("lead_ms", 0) - (r["recording_ms"] - q["firstFrame"])) / 1000
        eps = s.get("mismatch_episodes") or []
        first = min((e.get("start_ms") for e in eps if e.get("start_ms") is not None), default=None)
        rows.append({"run": r["run"], "selected": r.get("selected"), "done": r["exercise"], "view": r["view"],
                     "outcome": s.get("outcome"), "counted_reps": s.get("reps_valid"), "rejected": s.get("reps_rejected"),
                     "detected": bool(eps), "detect_s": round(first / 1000 - move_start_s, 1) if first is not None else None,
                     "named_as": eps[0].get("detected_as") if eps else None,
                     "mismatch_total_s": round(sum((e.get("duration_ms") or 0) for e in eps) / 1000, 1),
                     "auto_ended": r.get("auto_ended"), "target": 5 if "target5" in r["run"] else None})
    return pd.DataFrame(rows)


sw = live_extra("switch")
if len(sw):
    sw.to_csv(RES / "da_switch.csv", index=False)
    summary["switch_live"] = {"runs": len(sw), "detected": int(sw.detected.sum()), "no_wrong_rep_counted": int((sw.counted_reps == 0).sum()),
                              "detect_s_median": float(sw.detect_s.median()) if sw.detect_s.notna().any() else None,
                              "within_5s": int((sw.detect_s <= 5).sum())}
ae = live_extra("autoend")
if len(ae):
    ae.to_csv(RES / "da_autoend.csv", index=False)
    summary["autoend"] = {"runs": len(ae), "auto_ended": int(ae.auto_ended.sum()), "counted": ae.counted_reps.tolist()}
(RES / "part_d_summary.json").write_text(json.dumps(summary, indent=1, default=str))
