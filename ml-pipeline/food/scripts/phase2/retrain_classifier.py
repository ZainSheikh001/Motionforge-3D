"""Quick retrain of the linear classifiers from SAVED embeddings (no GPU, about a minute).

    python scripts/phase2/retrain_classifier.py
    python scripts/phase2/retrain_classifier.py --outputs D:/path/to/downloaded/outputs

Re-run whenever the team signs off more web-image dishes in
data/raw/web_images/CHECKED.txt, or deletes wrong web images. Web images count only for
checked dishes AND only if the file still exists. The embeddings (computed on Colab for
ALL images, checked or not) never need recomputing.

Reads : <outputs>/emb_clip.npz, emb_siglip.npz, split_full.csv (from Colab)
Writes: <outputs>/classifier_<enc>.json, metrics_val_linear.json (local copies)
        reports/evidence/phase2_val_linear.json (summary, labelled validation)
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import phase2_lib as L  # noqa: E402
from common import EVIDENCE, FOOD, PROCESSED, RAW  # noqa: E402

DEFAULT_OUT = PROCESSED / "phase2" / "outputs"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--outputs", default=str(DEFAULT_OUT))
    ap.add_argument("--web", choices=["auto", "checked"], default="auto",
                    help="auto (default since 2026-11-23): every web dish, minus automatic outliers; "
                         "checked: only dishes listed in web_images/CHECKED.txt")
    ap.add_argument("--exclude-sources", nargs="*", default=[], help="hold out whole sources (external test)")
    ap.add_argument("--tag", default="", help="suffix for the output files")
    args = ap.parse_args()
    out = Path(args.outputs)
    split = pd.read_csv(out / "split_full.csv")
    emb = {}
    for enc in ("clip", "siglip"):
        z = np.load(out / f"emb_{enc}.npz", allow_pickle=True)
        emb[enc] = (z["ids"], z["X"])
    classes_info = json.loads((FOOD / "phase2_upload" / "classes.json").read_text(encoding="utf-8"))
    exclude = set(split[split.source.isin(args.exclude_sources)].image_id)
    if args.web == "auto":
        checked = {L.AUTO}
        outl = L.auto_web_outliers(split[~split.image_id.isin(exclude)], *emb["siglip"])
        exclude |= set(outl)
        (EVIDENCE / "phase2_auto_web_outliers.json").write_text(json.dumps(
            dict(rule="web image dropped if its SigLIP similarity to its class centroid is > 3 robust SD "
                      "(1.4826 x MAD) below the class median", n=len(outl), dropped=outl), indent=1))
        print(f"auto web check: {len(outl)} outlier web images dropped (evidence/phase2_auto_web_outliers.json)")
    else:
        ck = RAW / "web_images" / "CHECKED.txt"
        checked = L.read_checked(ck.read_text(encoding="utf-8")) if ck.exists() else set()
    rep = L.run_linear(emb, split, checked, classes_info, web_exists=lambda p: (RAW / p).exists(),
                       out_dir=str(out), tag=args.tag, exclude=exclude)
    summary = dict(label=rep["label"], checked_dishes=rep["checked_dishes"], n_classes=len(rep["classes"]),
                   classes_missing=rep["classes_missing"], n_train=rep["n_train"], n_val=rep["n_val"],
                   encoders={e: dict(best_C=r["best_C"],
                                     logreg={k: r["logreg"][k] for k in ("top1", "top3", "macro_f1", "group_top1")},
                                     nearest_class_mean={k: r["nearest_class_mean"][k] for k in ("top1", "top3", "macro_f1")},
                                     weak_classes={c: f for c, f in r["logreg"]["per_class_f1"].items() if f < 0.6},
                                     fewshot=r["fewshot"])
                             for e, r in rep["encoders"].items()})
    (EVIDENCE / f"phase2_val_linear{args.tag}.json").write_text(json.dumps(summary, indent=1))
    print(rep["label"].upper())
    print(f"classes {len(rep['classes'])} (missing: {rep['classes_missing']}) | train {rep['n_train']} | val {rep['n_val']}")
    for e, r in summary["encoders"].items():
        lg = r["logreg"]
        print(f"  {e:7s} logreg top1 {lg['top1']:.3f} top3 {lg['top3']:.3f} macroF1 {lg['macro_f1']:.3f} "
              f"group {lg['group_top1']:.3f} (C={r['best_C']}) | NCM top1 {r['nearest_class_mean']['top1']:.3f} "
              f"| classes F1<0.6: {len(r['weak_classes'])}")


if __name__ == "__main__":
    main()
