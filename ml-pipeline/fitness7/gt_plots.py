"""Plots the primary signal of sampled videos (no app output shown) for hand-counting
ground-truth reps. Usage: python gt_plots.py <exercise> <quality> <out.png> <seed> [views]"""
import sys, numpy as np, matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
from features import load_frames
ex, q, out, seed = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
views = sys.argv[5].split(",") if len(sys.argv) > 5 else ["front", "side", "diagonal"]
df = load_frames([ex]); df = df[(df.quality == q) & df.view.isin(views)]
ids = sorted(df.id.unique()); rng = np.random.default_rng(seed); pick = sorted(rng.choice(ids, size=min(12, len(ids)), replace=False))
cols = {"push_up": ["avgElbowAngle"], "back": ["avgElbowAngle", "avgHipAngle", "trunkInclineDeg"], "abs": ["trunkSideBendSignedDeg"]}[ex]
fig, axs = plt.subplots(len(pick), 1, figsize=(15, 2.1 * len(pick)))
for ax, vid in zip(axs, pick):
    g = df[df.id == vid].sort_values("frame")
    for c in cols: ax.plot(g.frame / 15, g[c], lw=1, label=c)
    ax.set_xticks(np.arange(0, g.frame.max() / 15 + 1, 1)); ax.grid(alpha=.3); ax.set_title(vid, fontsize=9); ax.tick_params(labelsize=7)
axs[0].legend(fontsize=7)
plt.tight_layout(); plt.savefig(out, dpi=60); print("\n".join(pick))
