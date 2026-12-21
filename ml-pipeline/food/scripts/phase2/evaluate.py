"""Evaluate the recognition model on the DEPLOYED path (what the browser runs), locally.

    python scripts/phase2/evaluate.py --set e1                 # the real test: team photos (re-run any time)
    python scripts/phase2/evaluate.py --set val                # validation, quantised path (drift vs Colab fp32)
    python scripts/phase2/evaluate.py --set e1 --variant q4    # a smaller browser model

Deployed path = Transformers.js ONNX vision encoder (Xenova/<model>, onnx/vision_model_<variant>.onnx,
the same file the browser downloads) + the same preprocessing config, run with onnxruntime on
CPU -> L2-normalised embedding -> classifier_<enc>.json (W . x + b, softmax, top-3).
E1 (data/raw/own_photos/test/labels.csv, columns file,items): items are '|'-separated dish /
food ids. A photo can hold several foods, so two scores are reported:
  * main  : the FIRST listed item is the label (strict; per-class F1 + confusion use this);
  * any   : top-1 counts if it is ANY listed item (whole-plate photos; crops come in Phase 3).
Food ids map to their image class via food_items.model_class (e.g. palak_paneer -> saag).
EfficientNet-B0 (outputs/effnet_b0.pt) is scored on the same images if torchvision is installed.
Writes reports/evidence/phase2_<set>_<enc>_<variant>.json (+ _effnet).
"""
from __future__ import annotations

import argparse
import io
import json
import os
import sys
import time
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import phase2_lib as L  # noqa: E402
from common import DATA, EVIDENCE, FOOD, PROCESSED, RAW  # noqa: E402

os.environ.setdefault("HF_HOME", str(DATA / "hf_cache"))      # model downloads stay on D:
OUTPUTS = PROCESSED / "phase2" / "outputs"
REPOS = {"clip": "Xenova/clip-vit-base-patch32", "siglip": "Xenova/siglip-base-patch16-224"}
PROC_REPOS = {"clip": "openai/clip-vit-base-patch32", "siglip": "google/siglip-base-patch16-224"}
E1_DIR = RAW / "own_photos" / "test"


def _norm(v):
    """Comparable form: dict-likes without None values, tuples -> lists, enums -> int."""
    if v is None:
        return None
    if hasattr(v, "keys"):
        return {k: _norm(x) for k, x in dict(v).items() if x is not None}
    if isinstance(v, (list, tuple)):
        return [_norm(x) for x in v]
    if hasattr(v, "value") and not isinstance(v, (int, float, bool, str)):
        return int(v.value)
    return v


def _same(a, b) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_same(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        return abs(a - b) < 1e-6
    return a == b


class Encoder:
    def __init__(self, enc: str, variant: str) -> None:
        import onnxruntime as ort
        from huggingface_hub import hf_hub_download
        from transformers import AutoImageProcessor
        repo = REPOS[enc]
        self.path = hf_hub_download(repo, f"onnx/vision_model_{variant}.onnx")
        self.size_mb = os.path.getsize(self.path) / 1e6
        # transformers >= 5 no longer reads the Xenova config's old type name, so the processor
        # comes from the original repo; assert it matches the browser's (Xenova) config exactly
        self.proc = AutoImageProcessor.from_pretrained(PROC_REPOS[enc])
        with open(hf_hub_download(repo, "preprocessor_config.json")) as fh:
            xc = json.load(fh)
        for k in ("size", "crop_size", "resample", "image_mean", "image_std", "do_center_crop", "do_normalize", "rescale_factor"):
            if xc.get(k) is not None:
                mine, theirs = _norm(getattr(self.proc, k, None)), _norm(xc[k])
                assert _same(mine, theirs), f"preprocessing mismatch {enc}.{k}: {mine} vs browser {theirs}"
        self.sess = ort.InferenceSession(self.path, providers=["CPUExecutionProvider"])
        outs = [o.name for o in self.sess.get_outputs()]
        self.out = next((o for o in outs if "image_embeds" in o), next((o for o in outs if "pooler" in o), outs[0]))

    def __call__(self, images) -> np.ndarray:
        px = self.proc(images=images, return_tensors="np")["pixel_values"].astype(np.float32)
        return L.l2n(self.sess.run([self.out], {"pixel_values": px})[0])


def load_classifier(enc: str) -> dict:
    c = json.loads((OUTPUTS / f"classifier_{enc}.json").read_text(encoding="utf-8"))
    c["W"], c["b"] = np.array(c["W"], np.float32), np.array(c["b"], np.float32)
    return c


def val_images():
    split = pd.read_csv(OUTPUTS / "split_full.csv")
    zips = [zipfile.ZipFile(FOOD / "phase2_upload" / "phase2_dataset.zip")]
    if (OUTPUTS / "foodsight_images.zip").exists():
        zips.append(zipfile.ZipFile(OUTPUTS / "foodsight_images.zip"))
    names = {n: z for z in zips for n in z.namelist()}
    ck = RAW / "web_images" / "CHECKED.txt"
    checked = L.read_checked(ck.read_text(encoding="utf-8")) if ck.exists() else set()
    rows = L.select_rows(split, checked, web_exists=lambda p: (RAW / p).exists())
    va = rows[rows.split == "val"]
    for image_id, cls in zip(va.image_id, va["class"]):
        n = f"images/{image_id}.jpg"
        if n in names:
            yield image_id, [cls], lambda n=n: names[n].read(n)


def e1_images():
    lab = E1_DIR / "labels.csv"
    if not lab.exists():
        return
    fi = pd.read_csv(FOOD / "nutrition" / "food_items.csv")
    to_class = {r.id: r.model_class for r in fi.itertuples() if isinstance(r.model_class, str)}
    for r in pd.read_csv(lab).itertuples():
        items = [to_class.get(i.strip(), i.strip()) for i in str(r.items).split("|") if i.strip()]
        p = E1_DIR / r.file
        if p.exists() and items:
            yield r.file, items, lambda p=p: p.read_bytes()


def score(labels, S, classes, groups) -> dict:
    cidx = {c: i for i, c in enumerate(classes)}
    keep = [i for i, it in enumerate(labels) if it[0] in cidx]
    y = np.array([cidx[labels[i][0]] for i in keep])
    m = L.metrics(y, S[keep], classes, groups) if keep else {}
    top1 = S.argmax(1)
    m["any_item_top1"] = float(np.mean([classes[top1[i]] in labels[i] for i in range(len(labels))]))
    m["n_total"] = len(labels)
    m["n_main_label_not_a_model_class"] = len(labels) - len(keep)
    return m


def main() -> None:
    global OUTPUTS
    ap = argparse.ArgumentParser()
    ap.add_argument("--set", choices=["e1", "val"], default="e1")
    ap.add_argument("--encoders", nargs="*", default=["clip", "siglip"])
    ap.add_argument("--variant", default="quantized", help="quantized (8-bit, Transformers.js default), q4, q4f16, fp16")
    ap.add_argument("--outputs", default=str(OUTPUTS), help="folder with the downloaded Colab outputs")
    ap.add_argument("--limit", type=int, default=0, help="only the first N images (quick checks)")
    args = ap.parse_args()
    OUTPUTS = Path(args.outputs)
    from PIL import Image
    items = list(e1_images() if args.set == "e1" else val_images())
    if args.limit:
        items = items[:args.limit]
    if not items:
        print("No E1 photos yet (data/raw/own_photos/test/labels.csv): nothing to test. Re-run when they're added.")
        return
    label = ("E1 test: our own meal photos (the real result)" if args.set == "e1" else L.VAL_LABEL + ", deployed quantised path")
    imgs = [(k, lab, Image.open(io.BytesIO(get())).convert("RGB")) for k, lab, get in items]
    print(f"{label}: {len(imgs)} images")
    for enc in args.encoders:
        clf = load_classifier(enc)
        classes, groups = clf["classes"], dict(zip(clf["classes"], clf["groups"]))
        E = Encoder(enc, args.variant)
        feats, t = [], []
        for i in range(0, len(imgs), 32):
            t0 = time.perf_counter()
            feats.append(E([im for _, _, im in imgs[i:i + 32]]))
            t.append((time.perf_counter() - t0) / len(imgs[i:i + 32]))
        X = np.concatenate(feats)
        S = X @ clf["W"].T + clf["b"]
        m = score([lab for _, lab, _ in imgs], S, classes, groups)
        m.update(label=label, encoder=REPOS[enc], variant=args.variant, onnx_mb=round(E.size_mb, 1),
                 cpu_ms_per_image=round(1000 * float(np.median(t)), 1), classifier_classes=len(classes),
                 classifier_checked_dishes=clf.get("checked_dishes"),
                 predictions={k: [classes[j] for j in np.argsort(-s)[:3]] for (k, _, _), s in zip(imgs, S)})
        out = EVIDENCE / f"phase2_{args.set}_{enc}_{args.variant}.json"
        out.write_text(json.dumps(m, indent=1))
        print(f"  {enc:7s} {args.variant}: top1 {m.get('top1', float('nan')):.3f} top3 {m.get('top3', float('nan')):.3f} "
              f"macroF1 {m.get('macro_f1', float('nan')):.3f} any-item {m['any_item_top1']:.3f} | "
              f"{E.size_mb:.1f} MB, {m['cpu_ms_per_image']} ms/img (laptop CPU, onnxruntime) -> {out.name}")
    try:
        import torch
        import torchvision
        from torchvision import transforms as T
        ck = torch.load(OUTPUTS / "effnet_b0.pt", map_location="cpu")
        net = torchvision.models.efficientnet_b0()
        net.classifier[1] = torch.nn.Linear(net.classifier[1].in_features, len(ck["classes"]))
        net.load_state_dict(ck["state_dict"])
        net.eval()
        tf = T.Compose([T.Resize(256), T.CenterCrop(224), T.ToTensor(),
                        T.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])])
        with torch.no_grad():
            S = torch.cat([net(torch.stack([tf(im) for _, _, im in imgs[i:i + 32]]))
                           for i in range(0, len(imgs), 32)]).numpy()
        m = score([lab for _, lab, _ in imgs], S, ck["classes"], None)
        m.update(label=label, model="EfficientNet-B0 (fine-tuned, PyTorch fp32)")
        (EVIDENCE / f"phase2_{args.set}_effnet.json").write_text(json.dumps(m, indent=1))
        print(f"  effnet : top1 {m.get('top1', float('nan')):.3f} top3 {m.get('top3', float('nan')):.3f} "
              f"macroF1 {m.get('macro_f1', float('nan')):.3f} any-item {m['any_item_top1']:.3f}")
    except (ImportError, FileNotFoundError) as e:
        print(f"  effnet : skipped ({type(e).__name__}: {e})")


if __name__ == "__main__":
    main()
