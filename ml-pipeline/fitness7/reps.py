"""
Rep segmentation + per-rep feature extraction on the primary movement signal.

A rep is found as a prominent extremum of the (median-smoothed) primary signal —
an elbow-angle minimum for push-ups/rows, a lateral-bend maximum for side bends.
This is independent of the app's RepCounter on purpose: it's the reference count the
app's counter is later validated against (validate_app.mjs), so it must not share
the app's thresholds.
"""
import numpy as np
import pandas as pd
from scipy.ndimage import median_filter
from scipy.signal import find_peaks

# primary signal, 'min' or 'max' at the working end of the rep, minimum prominence (deg)
PRIMARY = {
    "push_up": ("avgElbowAngle", "min", 25),
    "back": ("avgElbowAngle", "min", 25),
    # Alternating left/right bends: every swing away from the video's own baseline is a
    # rep, so segment on |signed bend − median| (handles a per-view constant offset).
    "abs": ("trunkSideBendSignedDeg", "absdev", 8),
    # squat: knee valley (hip angle is the reference count's second signal)
    "squat": ("avgKneeAngle", "min", 25),
    # curls alternate arms in this dataset (front view: 45/50 videos anti-correlated L/R):
    # the working arm (minElbowAngle) makes each arm's cycle one rep
    "bicep_curl": ("minElbowAngle", "min", 25),
    # dumbbell shoulder press (added 2026-12-05): arms press together or alternate, so the working arm is the
    # MORE extended elbow; the rep's working end is the extension at the top
    "shoulder": ("maxElbowAngle", "max", 30),
}


def _fill(x):
    s = pd.Series(x).interpolate(limit_direction="both")
    return s.to_numpy()


def segment(video_df: pd.DataFrame, exercise: str, fps: float):
    """Returns list of (start, bottom, end) frame indices."""
    col, kind, prom = PRIMARY[exercise]
    if col == "maxElbowAngle" and col not in video_df:
        video_df = video_df.assign(maxElbowAngle=video_df[["leftElbowAngle", "rightElbowAngle"]].max(axis=1))
    x = _fill(video_df[col].to_numpy(dtype=float))
    if np.isnan(x).all():
        return []
    x = median_filter(x, size=5, mode="nearest")
    sig = -x if kind == "min" else (np.abs(x - np.median(x)) if kind == "absdev" else x)
    peaks, _ = find_peaks(sig, prominence=prom, distance=max(1, int(0.6 * fps)))
    troughs, _ = find_peaks(-sig, distance=max(1, int(0.3 * fps)))
    reps = []
    for p in peaks:
        before = troughs[troughs < p]
        after = troughs[troughs > p]
        s = before[-1] if len(before) else 0
        e = after[0] if len(after) else len(x) - 1
        reps.append((int(s), int(p), int(e)))
    return reps


REF_SIGNALS = {
    "push_up": ["avgElbowAngle"],
    "squat": ["avgKneeAngle", "avgHipAngle"],
    # curls may be alternating: each arm's cycle is a rep, so the working arm (min) is used
    "bicep_curl": ["minElbowAngle", "avgElbowAngle"],
    # Front-on, elbow flexion is foreshortened (often only 130→160°) while hip angle and
    # trunk incline swing clearly, so rows take whichever signal is most periodic.
    "back": ["avgElbowAngle", "avgHipAngle", "trunkInclineDeg"],
    "abs": ["trunkSideBendSignedDeg"],
    "shoulder": ["maxElbowAngle", "avgElbowAngle"],
}


def reference_count(video_df: pd.DataFrame, exercise: str, fps: float) -> int:
    """Amplitude-adaptive reference rep count, independent of the app's thresholds:
    pick the most periodic candidate signal (autocorrelation peak), then count extrema
    with prominence scaled to that signal's own range and spacing scaled to its period."""
    best = None
    if exercise == "shoulder" and "maxElbowAngle" not in video_df:
        video_df = video_df.assign(maxElbowAngle=video_df[["leftElbowAngle", "rightElbowAngle"]].max(axis=1))
    for col in REF_SIGNALS[exercise]:
        x = _fill(video_df[col].to_numpy(dtype=float))
        if np.isnan(x).all():
            continue
        x = median_filter(x, size=5, mode="nearest")
        z = x - x.mean()
        if z.std() < 1e-6:
            continue
        ac = np.correlate(z, z, "full")[len(z) - 1:] / (z.var() * len(z))
        lo, hi = int(0.6 * fps), min(len(ac) - 1, int(6 * fps))
        if hi <= lo:
            continue
        lag = lo + int(np.argmax(ac[lo:hi]))
        if best is None or ac[lag] > best[0]:
            best = (ac[lag], col, x, lag)
    if best is None:
        return 0
    _, col, x, period = best
    if exercise == "abs":
        sig, period = np.abs(x - np.median(x)), period / 2   # two bends per L-R cycle
    else:
        sig = x if exercise == "shoulder" else -x if col in ("avgElbowAngle", "minElbowAngle", "avgKneeAngle") or (col == "avgHipAngle" and exercise in ("push_up", "squat")) else x
        if col == "avgHipAngle":
            sig = -x          # hips flex most at the extended-arm bottom of the hinge
    rng = np.percentile(sig, 95) - np.percentile(sig, 5)
    peaks, _ = find_peaks(sig, prominence=max(0.35 * rng, 4), distance=max(1, int(0.6 * period)))
    return int(len(peaks))


def rep_table(frames: pd.DataFrame, exercise: str, cols: list[str]) -> pd.DataFrame:
    """One row per detected rep: value of each col at the bottom (median of ±2 frames),
    plus its min/max over the rep window."""
    rows = []
    for vid, g in frames.groupby("id", sort=False):
        g = g.sort_values("frame").reset_index(drop=True)
        fps = float(g.fps.iloc[0])
        for k, (s, b, e) in enumerate(segment(g, exercise, fps)):
            r = {"id": vid, "rep": k, "start": s, "bottom": b, "end": e,
                 "quality": g.quality.iloc[0], "view": g.view.iloc[0], "subject": g.subject.iloc[0],
                 "dur_s": (e - s) / fps}
            win = g.iloc[s:e + 1]
            bot = g.iloc[max(0, b - 2):b + 3]
            st = g.iloc[s:min(s + 3, e + 1)]
            for c in cols:
                r[f"{c}@bot"] = bot[c].median()
                r[f"{c}@d"] = r[f"{c}@bot"] - st[c].median()   # change from rep start
                r[f"{c}@min"] = win[c].min()
                r[f"{c}@max"] = win[c].max()
            rows.append(r)
    return pd.DataFrame(rows)
