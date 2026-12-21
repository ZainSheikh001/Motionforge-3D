"""Part D section of the Chapter 5 report (replaces 'Deferred'): built only from the CSVs in
docs/testing/results/part-d/ (analyze.py, report_tables.py, probes). Returns markdown lines; the
.docx renders the same lines (tables, images, bullets)."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

RES = Path(__file__).resolve().parents[1] / "results" / "part-d"
EX = ["squat", "dumbbell_bicep_curl", "pushup", "dumbbell_bent_over_row", "dumbbell_side_bend"]
NAME = {"squat": "Squat", "dumbbell_bicep_curl": "Bicep curl", "pushup": "Push-up",
        "dumbbell_bent_over_row": "Bent-over row", "dumbbell_side_bend": "Side bend"}
TITLE = "Module 3 — Real-Time Pose Detection & Form Correction (AI engine): accuracy, camera angles and latency (Part D)"


def v(x, nd=1, suf=""):
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return "—"
    return f"{round(float(x), nd):g}{suf}" if nd else f"{int(round(float(x)))}{suf}"


def read(name):
    p = RES / name
    return pd.read_csv(p) if p.exists() else None


def lines(meta):
    """meta: {'commit', 'proofs': [...], 'prev': {...}} from build_report."""
    L = [f"## {TITLE}", ""]
    L += ["**What was tested.** The five selectable exercises on the latest main (" + meta["commit"] + ") — squat, bicep curl, push-up, "
          "bent-over row, side bend — fully automated, no new recordings, application code untouched. Three parts: **D-A** real dataset "
          "clips through the real Live Workout page (Chrome fake webcam, same code path as a webcam), **D-B** a virtual camera "
          "(recorded 3-D movements re-filmed from other angles, fed to the same engine modules headless), **D-C** latency and frame rate.", ""]
    L += ["**Nothing changed in the app (proofs):**", ""] + [f"- {p}" for p in meta["proofs"]] + [""]
    L += ["**Data and held-out status.** Mendeley Multi-View Fitness dataset (doi:10.17632/kgbb3yn47p.2, CC BY 4.0): every exercise has "
          "front, diagonal and side views, good and bad form, 15 fps phone video. **No dataset subject is fully held out from the shipped "
          "engine:** the movement-spec bands were derived from all subjects' good-form videos (`derive_specs.py`) and the shipped "
          "classifier was trained on all subjects (its held-out figures come from subject-grouped 5-fold cross-validation). D-A therefore "
          "uses the cross-validation fold-0 subjects (003, 008, 020, 022, 023 — 150 clips) and labels those numbers **in-sample**; the only "
          "truly unseen footage is the team's own clips (5 bicep curl, 2 squat), reported separately. Ground truth: the dataset has no rep "
          "labels, so reps are an independent **reference count** (MediaPipe heavy model + peak detection on the key joint angle, no app "
          "code) — 10 clips for checking by eye are in `docs/testing/gt-spotcheck.md`.", ""]
    L += ["**Acceptance criteria:** rep count error ≤ 1 per 10 reps · valid/invalid ≥ 90 % · good-form false rejection ≤ 5 % · form-error "
          "recall ≥ 85 % · false alarms ≤ 1 per minute · feedback latency p95 ≤ 300 ms · rep counter ≤ 200 ms · ≥ 20 fps · false "
          "'different movement' < 2.5 s per session · wrong exercise detected ≤ 5 s · back view / out of frame: no false reps.", ""]

    # ── D-A ──
    da, dc = read("da_summary.csv"), read("dc_latency.csv")
    L += ["### D-A Real dataset clips through the live app", ""]
    if da is not None:
        for ex in EX:
            sub = da[da.exercise == ex]
            if not len(sub):
                continue
            cue = None
            if dc is not None:
                r = dc[(dc.exercise == ex) & (dc.model == "full")]
                cue = r.overlay_cue_p95.iloc[0] if len(r) else None
            L += [f"**{NAME[ex]}** (cue latency p95 from D-C, full model: {v(cue, 0, ' ms')})", "",
                  "| View | Clips (good/bad) | Reps GT | Reps counted | Rep acc % | Valid/invalid acc % | Error recall % | False alarms/min | Rep-counter latency p95 ms | FPS | Result |",
                  "|---|---|---|---|---|---|---|---|---|---|---|"]
            for m in sub.itertuples():
                view = "team clips (held out)" if m.view == "user" else m.view
                L.append(f"| {view} | {int(m.clips)} ({int(m.good_clips)}/{int(m.bad_clips)}) | {int(m.ref_reps_good)} | {int(m.counted_good)} | "
                         f"{v(m.rep_accuracy_pct)} | {v(m.valid_invalid_acc_pct)} | {v(m.form_error_recall_pct)} | {v(m.false_alarms_per_min, 2)} | "
                         f"{v(m.rep_latency_p95, 0)} | {v(m.fps_mean)} | {m.result} |")
            L.append("")
        L += ["Reps GT / counted / rep accuracy: good-form clips only (counted = valid reps). Valid/invalid: every rep attempt, good-form reps "
              "should count cleanly and bad-form reps should be flagged (not counted or a form error recorded). FPS = the page's processing "
              "rate; the clips deliver 15 camera frames per second (dataset limit).", ""]
    sw, ae = read("da_switch.csv"), read("da_autoend.csv")
    if sw is not None:
        det = sw[sw.detected == True]  # noqa: E712
        L += ["**Wrong exercise, live (X-6a):** " + f"{len(sw)} runs (exercise A selected, a clip of exercise B played): no wrong rep counted in "
              f"{int((sw.counted_reps == 0).sum())}/{len(sw)}; a 'different movement' alert in {len(det)}/{len(sw)}, named correctly in "
              f"{int((det.named_as == det.done).sum())}/{len(det)}, after {v(det.detect_s.min())}–{v(det.detect_s.max())} s (median {v(det.detect_s.median())} s; target ≤ 5 s); "
              f"saved outcome 'wrong exercise' in {int((sw.outcome == 'wrong_exercise').sum())}, 'needs work' (attempts rejected) in {int((sw.outcome == 'needs_work').sum())}.", ""]
    if ae is not None:
        L += [f"**Auto-end at the set target (Custom 1 × 5):** {int(ae.auto_ended.sum())}/{len(ae)} sets ended by themselves with "
              f"{', '.join(str(int(x)) for x in ae.counted_reps)} valid reps.", ""]

    # ── D-B ──
    db = read("db_summary.csv")
    L += ["### D-B Virtual camera (engine geometry / rules at each angle)", "",
          "Recorded 3-D movements (MediaPipe full-model world landmarks of the same evaluation clips) turned to face the camera, then "
          "re-filmed: yaw 0–180° in 15° steps (0 = front, 90 = side, 180 = back), camera at waist / floor / high, 1.5 / 2 / 3 m, landmark "
          "dropout 0 / 5 / 15 %, small jitter, projected to 640 × 480 with self-occlusion (limbs behind the torso, far-side limbs side-on, "
          "points out of frame get low visibility). Fed to the same modules the live page uses (landmark stabilizer → angles → movement "
          "session → set tracker). **This tests the engine's geometry and rules; it does not test MediaPipe's detection at that angle** — "
          "a real camera behind a person tracks far worse than these projected landmarks.", ""]
    if db is not None:
        db["yaw_n"] = pd.to_numeric(db.yaw, errors="coerce")
        for ex in EX:
            sub = db[(db.exercise == ex) & db.yaw_n.notna()].copy()
            if not len(sub):
                continue
            sub["setup"] = sub.apply(lambda r: f"{int(r.yaw_n)}°" + ("" if (r.height == "waist" and r.distance == 2 and r.dropout == 0)
                                     else f" · {r.height} · {r.distance:g} m · drop {int(100 * r.dropout)} %"), axis=1)
            sub = sub.sort_values(["dropout", "distance", "height", "yaw_n"])
            L += [f"**{NAME[ex]}**", "", "| Angle (+ camera) | Reps GT | Reps counted | Rep acc % | Valid/invalid acc % | Error recall % | False alarms/min | Latency p95 ms | FPS | Result |",
                  "|---|---|---|---|---|---|---|---|---|---|"]
            for m in sub.itertuples():
                L.append(f"| {m.setup} | {int(m.ref_reps_good)} | {int(m.counted_good)} | {v(m.rep_accuracy_pct)} | {v(m.valid_invalid_acc_pct)} | "
                         f"{v(m.form_error_recall_pct)} | {v(m.false_alarms_per_min, 2)} | n/a (headless) | n/a | {m.result} |")
            L.append("")
    L += ["![Rep accuracy vs camera angle](results/part-d/charts/accuracy_vs_angle.png)", ""]
    sa = read("supported_angles.csv")
    if sa is not None:
        L += ["**Supported camera angles** (Recommended: rep error ≤ 1 per 10 and good-form rejection ≤ 5 % — on real clips too where a real "
              "view exists; Supported: counting within 2 per 10; Not supported: worse, or outside the exercise's views by design):", "",
              "| Exercise | Recommended | Supported | Not supported |", "|---|---|---|---|"]
        for ex in EX:
            s = sa[sa.exercise == ex]
            g = lambda verdict: ", ".join(f"{int(y)}°" for y in s[s.verdict == verdict].yaw) or "—"  # noqa: E731
            L.append(f"| {NAME[ex]} | {g('Recommended')} | {g('Supported')} | {g('Not supported')} |")
        L.append("")

    # ── D-C ──
    L += ["### D-C Latency and frame rate (this laptop)", ""]
    if dc is not None:
        L += ["| Exercise | Model | Runs | Cue latency p50 / p95 ms (crossing → cue) | Tips render p95 ms | Rep-counter latency p95 ms | Processing fps mean (min) | Camera fps | Pose inference mean / p95 ms | Long tasks / min | First pose after Start ms |",
              "|---|---|---|---|---|---|---|---|---|---|---|"]
        for m in dc.itertuples():
            L.append(f"| {NAME.get(m.exercise, m.exercise)} | {m.model}{' (CPU ×6)' if m.model == 'lite' else ''} | {m.runs} | {v(m.overlay_cue_p50, 0)} / {v(m.overlay_cue_p95, 0)} | "
                     f"{v(m.render_lag_p95, 0)} | {v(m.rep_latency_p95, 0)} | {v(m.fps_mean)} ({v(m.fps_min, 0)}) | {v(m.camera_fps)} | {v(m.infer_mean_ms)} / {v(m.infer_p95_ms)} | "
                     f"{v(m.longtasks_per_min)} | {v(m.first_pose_ms_mean, 0)} |")
        L += ["", "Cue latency is the page's own measurement (debug overlay, one clock): from the first frame a check crosses its limit to the cue "
              "being shown, p50/p95 over that run's errors; the tips panel then renders within the 'render' time. Lite rows: the CPU was "
              "throttled ×6 (DevTools emulation) to trigger the app's own low-fps fallback (full → lite after 2 s below 20 fps); unthrottled, "
              "this laptop never left the full model. Fake-webcam timing can differ slightly from a real webcam.", ""]
    ct = read("dc/clear_time.csv")
    if ct is not None:
        L += [f"**Error clearing time** (back in good form → cue gone; synthetic timed faults through the real session): "
              f"{v(ct[ct.fps == 30].cleared_after_ms.min(), 0)}–{v(ct[ct.fps == 30].cleared_after_ms.max(), 0)} ms at 30 fps, "
              f"{v(ct[ct.fps == 15].cleared_after_ms.min(), 0)}–{v(ct[ct.fps == 15].cleared_after_ms.max(), 0)} ms at 15 fps.", ""]
    st = read("stability.csv")
    if st is not None:
        L += [f"**Stability** (full model, evaluation clips): tracking loss {v(st.tracking_loss_pct.mean(), 2)} % of frames on average "
              f"(max {v(st.tracking_loss_pct.max(), 2)} %); landmark jitter in the stillest second {v(st.still_jitter_px640.mean())} px on a 640-px frame "
              f"(max {v(st.still_jitter_px640.max())} px) — an upper bound, the clips are continuous exercise.", ""]
    L += ["![Rep-counter latency](results/part-d/charts/rep_latency_hist.png)", "", "![Frame rate](results/part-d/charts/fps.png)", ""]

    # ── review (17 Oct): real weakness or test artifact ──
    rv = RES / "review" / "review.json"
    if rv.exists():
        r = json.loads(rv.read_text(encoding="utf-8"))
        L += ["### Part D review: real weakness or test artifact", "",
              "Re-analysis of the recorded results only (no clips or browsers re-run, no app or engine file changed; `ml-pipeline/fitness7/part_d/review.py` → `results/part-d/review/`).", "",
              "| Item | Verdict | Evidence |", "|---|---|---|",
              f"| Live feedback latency 1.3–15.5 s (D-15) | **Test artifact**, closed | The live debug metric is the engine's own (same check, same limit), but its clock starts at the first momentary crossing of a borderline value and keeps running while evidence lingers. In {r['live_runs_over_300_cue_with_joint']} of {r['live_runs_over_300']} slow runs the red joint (raw value, 2 frames) arrives together with the cue, so the fault only became sustained seconds later; the rest waited behind a higher-priority cue (one cue at a time). Latency result = the latency harness below. |",
              "| Bad-form recall 6–25 % (D-12) | **Real (narrowed)** | The dataset labels good / bad per video, not per fault, so a per-check recall can't be measured. Curl and squat form checks are all advisory by design (artifact part). Push-up, row and side bend reject on every form check, yet flag only " + ", ".join(f"{NAME[b['exercise']].lower()} {v(b['flagged_by_rejecting_check_pct'])} %" for b in r["bad_form"] if b["rejecting_form_checks"] == "all form checks") + " of bad-form reps. |",
              "| Rep accuracy at all views (D-11, D-13) | **Real** | Supported camera setup only (camera hints): see the table below; squat meets the target, the others do not. |",
              "| Virtual camera, push-up (D-B, part of D-18) | **Method not valid**, closed | Re-filming a body lying on the floor from another angle relies on MediaPipe's depth along the body, which the virtual camera can't trust; the PD-DB push-up rows are closed (no rerun). |", ""]
        L += ["**Rep accuracy at the supported camera setup** (squat, curl, side bend: front; push-up, row: side / 45°; good-form clips, live app):", "",
              "| Exercise | Setup | Clips | Reps GT | Counted | Rep acc % | Rep error /10 | Good rejected % | Result |", "|---|---|---|---|---|---|---|---|---|"]
        for x in r["supported"]:
            ok = x["rep_error_per_10"] is not None and x["rep_error_per_10"] <= 1 and x["good_rejected_pct"] is not None and x["good_rejected_pct"] <= 5
            setup = f"supported ({x['views']})" if x["setup"] == "supported" else "outside supported setup"
            L.append(f"| {NAME[x['exercise']]} | {setup} | {x['clips']} | {x['ref_reps']} | {x['counted']} | {v(x['rep_accuracy_pct'])} | {v(x['rep_error_per_10'], 2)} | {v(x['good_rejected_pct'])} | "
                     + (("Pass" if ok else "Fail") if x["setup"] == "supported" else "—") + " |")
        L += ["", "**Bad-form reps by check type** (bad-form clips, live app; share of rep attempts):", "",
              "| Exercise | Attempts | Advisory checks | Flagged at all % | Not counted: range % | Not counted: form % | Flagged by a rejecting check % |", "|---|---|---|---|---|---|---|"]
        for b in r["bad_form"]:
            L.append(f"| {NAME[b['exercise']]} | {b['bad_attempts']} | {b['advisory_checks']} | {v(b['flagged_any_pct'])} | {v(b['rejected_range_pct'])} | {v(b['rejected_form_pct'])} | {v(b['flagged_by_rejecting_check_pct'])} |")
        L += ["", "**Feedback latency — result (latency harness, real engine, timed faults; p95):**", "",
              "| fps | Fault kind | Red joint ms | Error shown ms | Panel cue ms | ≤ 300 ms |", "|---|---|---|---|---|---|"]
        for hh in r["harness"]:
            L.append(f"| {hh['fps']} | {'movement fault' if hh['kind'] == 'movement' else 'event cue (turnaround / start pose)'} | {v(hh['joint_ms'], 0)} | {v(hh['shown_ms'], 0)} | {v(hh['cue_ms'], 0)} | "
                     + ("Pass" if hh["cue_ms"] <= 300 else "by design (cue waits for the turnaround / a 400 ms start-pose hold)") + " |")
        L.append("")

    # ── previous vs current ──
    L += ["### Previous (validation-results.md) vs current", "", "| Metric | Previous | Current | Source (current) |", "|---|---|---|---|"]
    for row in meta.get("prev", []):
        L.append("| " + " | ".join(row) + " |")
    L += ["", "`docs/validation-results.md` is kept and marked as superseded by this section.", ""]
    return L
