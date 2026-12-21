"""External test on UNSEEN SOURCES (replaces the own-photo test E1; decision 2026-11-23).

    python scripts/phase2/external_test.py --holdout izbaiman
    python scripts/phase2/external_test.py --holdout roboflow      # once data/raw/roboflow_pakistan_foods/ exists

Rules:
  * The held-out source is removed from training ENTIRELY (classifier retrained without it,
    from the saved Colab embeddings; web images auto-accepted minus outliers, as in the
    final model).
  * Test images that are exact (SHA-1) or near (pHash <= 4) duplicates of ANY image in our
    other sources (incl. FoodSight) are removed first, and duplicates within the test set
    are reduced to one.
  * Test images go through the DEPLOYED path (Transformers.js ONNX encoder, same
    preprocessing) -> classifier. Roboflow images are cropped to each annotated food's box
    (what the detector will hand the classifier in the app).
  * Reported as "external test (unseen sources)", never as real-world. n, top-1 and top-3
    with Wilson 95 % CIs, per dish (>= 5 images), and the 10 most confident mistakes.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import phase2_lib as L  # noqa: E402
from common import EVIDENCE, FOOD, MANIFEST, PROCESSED, RAW  # noqa: E402
from evaluate import Encoder  # noqa: E402

OUT = PROCESSED / "phase2" / "outputs"
APPROVED = {"palak paneer": "saag", "chana masala": "chana_chaat"}
ROBOFLOW = RAW / "roboflow_pakistan_foods"
RF_DESI = {"biryani": "chicken_biryani", "samosa": "samosa", "roti": "roti", "channey": "chana_chaat",
           "qourma": "qorma", "jalebi": None}           # jalebi: not one of the 40 image classes


def wilson(k: int, n: int, z: float = 1.96) -> list[float]:
    if n == 0:
        return [float("nan")] * 2
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(c - h, 4), round(c + h, 4)]


def norm(s: str) -> str:
    return " ".join(s.replace("_", " ").lower().split())


def izbaiman_items() -> list[dict]:
    cm = pd.read_csv(MANIFEST / "class_mapping.csv", dtype=str).fillna("")
    cm = cm[cm.source == "kaggle_izbaiman"]
    m = {r.source_class: r.dish for r in cm.itertuples()
         if r.match in ("name", "alias", "manual") or (r.match == "candidate" and norm(r.source_class) in APPROVED)}
    h = pd.read_csv(PROCESSED / "image_hashes.csv", dtype=str)
    h = h[(h.ok == "1") & h.path.str.startswith("kaggle_izbaiman/")]
    out = []
    for r in h.itertuples():
        cls = m.get(r.path.split("/")[-2])
        if cls:
            out.append(dict(key=r.path, cls=cls, sha1=r.sha1, phash=r.phash,
                            load=lambda p=r.path: (RAW / p).read_bytes(), box=None))
    return out


def roboflow_items() -> list[dict]:
    import imagehash
    from PIL import Image
    out = []
    for ann in sorted(ROBOFLOW.glob("*/_annotations.coco.json")):
        coco = json.loads(ann.read_text(encoding="utf-8"))
        cats = {c["id"]: norm(c["name"]) for c in coco["categories"]}
        imgs = {i["id"]: i for i in coco["images"]}
        for a in coco["annotations"]:
            name = cats.get(a["category_id"], "")
            if name not in RF_DESI or RF_DESI[name] is None:
                continue
            img = imgs[a["image_id"]]
            p = ann.parent / img["file_name"]
            data = p.read_bytes()
            with Image.open(io.BytesIO(data)) as im:
                ph = str(imagehash.phash(im.convert("RGB")))
            out.append(dict(key=f"{ann.parent.name}/{img['file_name']}#{a['id']}", cls=RF_DESI[name],
                            sha1=hashlib.sha1(data).hexdigest(), phash=ph,
                            load=lambda p=p: p.read_bytes(), box=a["bbox"]))
    return out


def dedup_against_training(items: list[dict], holdout_sources: set[str]) -> tuple[list[dict], dict]:
    h = pd.read_csv(PROCESSED / "image_hashes.csv", dtype=str)
    h = h[(h.ok == "1") & ~h.path.str.split("/").str[0].isin(holdout_sources | {"nutrition5k", "own_photos", "own_weighed"})]
    split = pd.read_csv(OUT / "split_full.csv", dtype=str)
    fs = split[split.source == "foodsight100"]
    ref_sha = list(h.sha1) + list(fs.sha1)
    ref_ph = list(h.phash) + list(fs.phash)
    cid, _ = L.duplicate_clusters(ref_sha + [i["sha1"] for i in items], ref_ph + [i["phash"] for i in items], 4)
    ref_clusters = set(cid[:len(ref_sha)])
    kept, seen, n_ref, n_within = [], set(), 0, 0
    for it, c in zip(items, cid[len(ref_sha):]):
        key = (c, tuple(it["box"]) if it["box"] else None)
        if c in ref_clusters:
            n_ref += 1
        elif key in seen:
            n_within += 1
        else:
            seen.add(key)
            kept.append(it)
    return kept, dict(candidates=len(items), removed_duplicate_of_training_pool=n_ref,
                      removed_duplicate_within_test=n_within, test_images=len(kept))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--holdout", choices=["izbaiman", "roboflow"], required=True)
    ap.add_argument("--encoders", nargs="*", default=["clip", "siglip"])
    ap.add_argument("--variant", default="q4")
    args = ap.parse_args()
    from PIL import Image
    if args.holdout == "roboflow" and not ROBOFLOW.exists():
        raise SystemExit(f"{ROBOFLOW} not found: put the Roboflow COCO export there first")
    items = izbaiman_items() if args.holdout == "izbaiman" else roboflow_items()
    held = {"izbaiman": {"kaggle_izbaiman"}, "roboflow": set()}[args.holdout]
    items, dd = dedup_against_training(items, held)

    split = pd.read_csv(OUT / "split_full.csv")
    emb = {e: tuple(np.load(OUT / f"emb_{e}.npz", allow_pickle=True)[k] for k in ("ids", "X")) for e in ("clip", "siglip")}
    exclude = set(split[split.source.isin(held)].image_id)
    exclude |= set(L.auto_web_outliers(split[~split.image_id.isin(exclude)], *emb["siglip"]))
    rows = L.select_rows(split, {L.AUTO}, exclude=exclude)
    classes = sorted(rows["class"].unique())
    items = [i for i in items if i["cls"] in classes]
    images = []
    for it in items:
        im = Image.open(io.BytesIO(it["load"]())).convert("RGB")
        if it["box"]:
            x, y, w, h = it["box"]
            im = im.crop((int(x), int(y), int(x + w), int(y + h)))
        images.append(im)
    label = f"external test (unseen sources): {args.holdout}" + (" (preliminary, small)" if len(items) < 200 else "")
    report = dict(label=label, holdout=args.holdout, dedup=dd, n=len(items), classes_tested=sorted({i['cls'] for i in items}),
                  classifier_trained_without=sorted(held) or ["(roboflow images were never in training)"],
                  classifier_classes=len(classes), encoders={})
    cidx = {c: i for i, c in enumerate(classes)}
    for enc in args.encoders:
        ids, X = emb[enc]
        pos = {i: k for k, i in enumerate(ids)}
        tr, va = rows[rows.split == "train"], rows[rows.split == "val"]
        Xtr = L.l2n(X[[pos[i] for i in tr.image_id]].astype(np.float32))
        Xva = L.l2n(X[[pos[i] for i in va.image_id]].astype(np.float32))
        model, C = L.train_logreg(Xtr, tr["class"].map(cidx).to_numpy(), Xva, va["class"].map(cidx).to_numpy(), classes)
        E = Encoder(enc, args.variant)
        Z = np.concatenate([E(images[i:i + 32]) for i in range(0, len(images), 32)])
        S = model.decision_function(Z)
        P = np.exp(S - S.max(1, keepdims=True))
        P /= P.sum(1, keepdims=True)
        y = np.array([cidx[i["cls"]] for i in items])
        top = np.argsort(-S, 1)
        ok1 = top[:, 0] == y
        ok3 = (top[:, :3] == y[:, None]).any(1)
        per = {}
        for c in sorted(set(y)):
            m = y == c
            if m.sum() >= 5:
                per[classes[c]] = dict(n=int(m.sum()), top1=round(float(ok1[m].mean()), 3), top3=round(float(ok3[m].mean()), 3))
        wrong = np.flatnonzero(~ok1)
        worst = sorted(wrong, key=lambda i: -P[i, top[i, 0]])[:10]
        info = json.loads((FOOD / "phase2_upload" / "classes.json").read_text(encoding="utf-8"))
        grp = np.array([info.get(c, {}).get("group", c) for c in classes])
        okg = grp[top[:, 0]] == grp[y]
        report["encoders"][enc] = dict(
            model=f"{E.path.split('hub')[-1] if 'hub' in E.path else E.path}", variant=args.variant, best_C=C,
            top1=round(float(ok1.mean()), 4), top1_ci95=wilson(int(ok1.sum()), len(y)),
            top3=round(float(ok3.mean()), 4), top3_ci95=wilson(int(ok3.sum()), len(y)),
            group_top1=round(float(okg.mean()), 4), group_top1_ci95=wilson(int(okg.sum()), len(y)),
            per_dish=per,
            worst_mistakes=[dict(image=items[i]["key"], true=classes[y[i]], predicted=classes[top[i, 0]],
                                 confidence=round(float(P[i, top[i, 0]]), 3),
                                 true_in_top3=bool(ok3[i])) for i in worst])
        r = report["encoders"][enc]
        print(f"{label} | {enc} {args.variant}: n {len(y)} top1 {r['top1']:.3f} {r['top1_ci95']} "
              f"top3 {r['top3']:.3f} {r['top3_ci95']} group {r['group_top1']:.3f} {r['group_top1_ci95']}")
    out = EVIDENCE / f"phase2_external_{args.holdout}.json"
    out.write_text(json.dumps(report, indent=1))
    print(json.dumps(dd), "->", out.name)


if __name__ == "__main__":
    main()
