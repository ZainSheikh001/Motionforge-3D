"""Shared Phase 2 code: used by the Colab notebook AND by the local scripts.

Pure numpy / pandas / scikit-learn (+ imagehash for hashing). No paths are hard-coded here.

Rules (decided at Checkpoint 1 / plan approval):
  * Training rows: public images always; web images only for dishes signed off in
    web_images/CHECKED.txt, and (locally) only if the file still exists (the team check
    deletes wrong images).
  * At most TRAIN_CAP training images per class (seeded), plus class-balanced weights.
  * A class takes part only with >= MIN_TRAIN training images.
  * Validation numbers are labelled "validation (internet images, optimistic)". The real
    result is the E1 test on the team's own photos (evaluate.py).
"""
from __future__ import annotations

import json
import random
from collections import Counter

import numpy as np
import pandas as pd

TRAIN_CAP = 800
MIN_TRAIN = 10
SEED = 20261122
C_GRID = [0.1, 0.3, 1, 3, 10, 30]
VAL_LABEL = "validation (internet images, optimistic)"
PAKISTANI_ONLY = ["nihari", "haleem", "chicken_karahi", "chapli_kabab", "halwa_puri", "pulao",
                  "sajji", "paya", "peshawari_kahwa"]


# ── duplicates ────────────────────────────────────────────────────────────────
class UnionFind:
    def __init__(self, n: int) -> None:
        self.p = np.arange(n)

    def find(self, a: int) -> int:
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


def duplicate_clusters(sha1: list[str], phash: list[str], near_dist: int = 4):
    """Cluster ids: exact (same SHA-1) and near (pHash Hamming <= near_dist) duplicates.
    8-byte bucket index: hashes within <= 4 bits share >= 4 identical bytes, so every such
    pair meets in at least one bucket. Returns (cluster id per item, merges per distance)."""
    n = len(sha1)
    uf = UnionFind(n)
    first: dict[str, int] = {}
    for i, h in enumerate(sha1):
        if h in first:
            uf.union(first[h], i)
        else:
            first[h] = i
    ph = np.array([int(h, 16) for h in phash], dtype=np.uint64)
    hist: Counter = Counter()
    for byte in range(8):
        key = (ph >> np.uint64(8 * byte)) & np.uint64(0xFF)
        order = np.argsort(key, kind="stable")
        for grp in np.split(order, np.flatnonzero(np.diff(key[order])) + 1):
            if len(grp) < 2:
                continue
            g = ph[grp]
            for i in range(len(grp) - 1):
                d = np.bitwise_count(g[i] ^ g[i + 1:])
                for h in np.flatnonzero(d <= near_dist):
                    a, b = grp[i], grp[i + 1 + h]
                    if uf.find(a) != uf.find(b):
                        hist[int(d[h])] += 1
                        uf.union(a, b)
    return np.array([uf.find(i) for i in range(n)]), hist


# ── which rows train ─────────────────────────────────────────────────────────
def read_checked(text: str) -> set[str]:
    """CHECKED.txt lines like 'nihari, checked by SH, 2026-11-25' -> {'nihari'}."""
    out = set()
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            out.add(line.split(",")[0].strip().lower())
    return out


AUTO = "__auto__"     # decision 2026-11-23: no team check; web images auto-accepted


def auto_web_outliers(split: pd.DataFrame, ids: np.ndarray, X: np.ndarray, z: float = 3.0) -> dict:
    """Automatic replacement for the human web-image check. Per class, cosine similarity of
    every image to the class centroid (all of the class's images); a WEB image is dropped
    when its similarity is more than z robust SDs (1.4826 * MAD) below the class median.
    Returns {image_id: reason} of the dropped web images."""
    pos = {i: k for k, i in enumerate(ids)}
    out = {}
    for cls, g in split.groupby("class"):
        rows = [pos[i] for i in g.image_id if i in pos]
        if len(rows) < 5:
            continue
        E = l2n(X[rows].astype(np.float32))
        sims = E @ l2n(E.mean(0, keepdims=True))[0]
        med = float(np.median(sims))
        mad = 1.4826 * float(np.median(np.abs(sims - med))) or 1e-6
        for iid, s_, src in zip(g.image_id, sims, g.source):
            if src == "web_images" and (s_ - med) / mad < -z:
                out[iid] = f"{cls}: sim {s_:.3f} < median {med:.3f} - {z} x {mad:.3f}"
    return out


def select_rows(split: pd.DataFrame, checked: set[str], web_exists=None, exclude=frozenset()) -> pd.DataFrame:
    """Public rows always; web rows only for checked dishes (or every dish when checked
    contains AUTO), and, if web_exists is given, only if the file still exists. Rows in
    `exclude` (held-out sources, auto-rejected web outliers) are dropped. Then cap the train
    split per class."""
    split = split[~split.image_id.isin(exclude)]
    web = split.source == "web_images"
    ok = ~web | (split["class"].isin(checked) if AUTO not in checked else True)
    if web_exists is not None:
        ok &= ~web | split.orig_path.map(web_exists)
    rows = split[ok].copy()
    rng = random.Random(SEED)
    keep = []
    for cls, g in rows.groupby("class"):
        tr = sorted(g[g.split == "train"].image_id)
        rng.shuffle(tr)
        keep += tr[:TRAIN_CAP] + list(g[g.split == "val"].image_id)
    rows = rows[rows.image_id.isin(set(keep))]
    n_train = rows[rows.split == "train"]["class"].value_counts()
    classes = sorted(c for c, n in n_train.items() if n >= MIN_TRAIN)
    return rows[rows["class"].isin(classes)].reset_index(drop=True)


# ── models ───────────────────────────────────────────────────────────────────
def l2n(x: np.ndarray) -> np.ndarray:
    return x / np.linalg.norm(x, axis=1, keepdims=True).clip(1e-12)


def train_logreg(Xtr, ytr, Xva, yva, classes):
    from sklearn.linear_model import LogisticRegression
    best = None
    for C in C_GRID:
        m = LogisticRegression(C=C, max_iter=3000, class_weight="balanced")
        m.fit(Xtr, ytr)
        s = m.decision_function(Xva)
        f1 = metrics(yva, s, classes)["macro_f1"]
        if best is None or f1 > best[0]:
            best = (f1, C, m)
    return best[2], best[1]


def ncm_scores(Xtr, ytr, X, n_classes):
    means = np.stack([Xtr[ytr == k].mean(0) for k in range(n_classes)])
    return l2n(X) @ l2n(means).T


def metrics(y, scores, classes, groups: dict | None = None) -> dict:
    from sklearn.metrics import confusion_matrix, f1_score
    top = np.argsort(-scores, axis=1)
    pred = top[:, 0]
    out = dict(n=int(len(y)), top1=float((pred == y).mean()),
               top3=float((top[:, :3] == y[:, None]).any(1).mean()),
               macro_f1=float(f1_score(y, pred, average="macro", labels=range(len(classes)), zero_division=0)))
    f1s = f1_score(y, pred, average=None, labels=range(len(classes)), zero_division=0)
    out["per_class_f1"] = {c: round(float(f), 4) for c, f in zip(classes, f1s)}
    out["per_class_n"] = {c: int((y == k).sum()) for k, c in enumerate(classes)}
    out["confusion"] = confusion_matrix(y, pred, labels=range(len(classes))).tolist()
    if groups:
        g = np.array([groups.get(c, c) for c in classes])
        out["group_top1"] = float((g[pred] == g[y]).mean())
    return out


def fewshot_curve(Xtr, ytr, Xva, yva, classes, targets=PAKISTANI_ONLY, shots=(5, 10, 20, 50), reps=5, C=1.0):
    """Top-1 on the val images of the target classes when each target class has only k
    training images (other classes keep all theirs)."""
    from sklearn.linear_model import LogisticRegression
    tidx = [classes.index(t) for t in targets if t in classes]
    if not tidx:
        return dict(note="no Pakistani-only class has training images yet (web images unchecked)")
    res = {}
    rng = np.random.default_rng(SEED)
    vmask = np.isin(yva, tidx)
    for k in shots:
        accs = []
        for _ in range(reps):
            keep = np.ones(len(ytr), bool)
            for t in tidx:
                idx = np.flatnonzero(ytr == t)
                if len(idx) > k:
                    drop = rng.choice(idx, len(idx) - k, replace=False)
                    keep[drop] = False
            m = LogisticRegression(C=C, max_iter=3000, class_weight="balanced").fit(Xtr[keep], ytr[keep])
            pred = m.decision_function(Xva[vmask]).argmax(1)
            accs.append(float((pred == yva[vmask]).mean()))
        res[str(k)] = dict(mean=float(np.mean(accs)), std=float(np.std(accs)))
    return dict(targets=[classes[i] for i in tidx], val_images=int(vmask.sum()), top1_by_shots=res)


def export_classifier(model, classes, classes_info, encoder, path, extra=None):
    """Browser classifier: scores = W . embedding + b, then softmax, then top-3."""
    W = np.asarray(model.coef_, dtype=np.float32)
    b = np.asarray(model.intercept_, dtype=np.float32)
    doc = dict(format="mf-food-linear-v1", encoder=encoder, embedding="L2-normalised image embedding",
               classes=classes, groups=[classes_info.get(c, {}).get("group", "") for c in classes],
               foods=[classes_info.get(c, {}).get("foods", []) for c in classes],
               W=[[round(float(v), 6) for v in row] for row in W], b=[round(float(v), 6) for v in b],
               **(extra or {}))
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False)


def run_linear(emb: dict, split: pd.DataFrame, checked: set, classes_info: dict, web_exists=None,
               out_dir=None, tag="", exclude=frozenset()) -> dict:
    """The quick retrain: saved embeddings + split + CHECKED.txt -> classifiers + val metrics.
    emb = {encoder_name: (ids array, X array)}."""
    rows = select_rows(split, checked, web_exists, exclude)
    classes = sorted(rows["class"].unique())
    cidx = {c: i for i, c in enumerate(classes)}
    groups = {c: classes_info.get(c, {}).get("group", c) for c in classes}
    report = dict(label=VAL_LABEL, checked_dishes=sorted(checked), excluded_rows=len(exclude), classes=classes,
                  n_train=int((rows.split == "train").sum()), n_val=int((rows.split == "val").sum()),
                  classes_missing=sorted(set(classes_info) - set(classes)), encoders={})
    for enc, (ids, X) in emb.items():
        pos = {i: k for k, i in enumerate(ids)}
        tr = rows[rows.split == "train"]
        va = rows[rows.split == "val"]
        Xtr = l2n(X[[pos[i] for i in tr.image_id]].astype(np.float32))
        Xva = l2n(X[[pos[i] for i in va.image_id]].astype(np.float32))
        ytr = tr["class"].map(cidx).to_numpy()
        yva = va["class"].map(cidx).to_numpy()
        model, C = train_logreg(Xtr, ytr, Xva, yva, classes)
        r = dict(best_C=C, logreg=metrics(yva, model.decision_function(Xva), classes, groups),
                 nearest_class_mean=metrics(yva, ncm_scores(Xtr, ytr, Xva, len(classes)), classes, groups),
                 fewshot=fewshot_curve(Xtr, ytr, Xva, yva, classes, C=C))
        report["encoders"][enc] = r
        if out_dir:
            export_classifier(model, classes, classes_info, enc, f"{out_dir}/classifier_{enc}{tag}.json",
                              extra=dict(val_label=VAL_LABEL, val_top1=r["logreg"]["top1"],
                                         checked_dishes=sorted(checked)))
    if out_dir:
        with open(f"{out_dir}/metrics_val_linear{tag}.json", "w") as fh:
            json.dump(report, fh, indent=1)
    return report
