"""Generate notebooks/phase3_detector.ipynb (Colab, T4).

    python scripts/phase3/make_notebook.py
"""
from __future__ import annotations

import json
from pathlib import Path

FOOD = Path(__file__).resolve().parents[2]
NB = FOOD / "notebooks" / "phase3_detector.ipynb"

MD = """# MotionForge 3D: Phase 3 food detector (YOLOv8n-seg, Colab T4)

Reads `MyDrive/motionforge_food/phase3/` and writes everything to `.../phase3/outputs/`.

**Run:** Runtime → Change runtime type → **T4 GPU** → **Runtime → Run all**. About 2–2.5 h.
Every step skips finished work, and training resumes from its last epoch after a disconnect:
just Run all again.

**Classes:** 0 = food (class-agnostic), 1 = reference (coin).

**Stages:**
- **A:** pre-train "food" on FoodSeg103 + UECFoodPix (downloaded on this VM).
- **B:** fine-tune food + coin on our Roboflow "Pakistan Foods".

The **desi test set is never trained on**; it is reported separately.

**Licences:** YOLOv8 / Ultralytics is **AGPL-3.0** (academic use). FoodSeg103 is Apache-2.0,
UECFoodPix is non-commercial research."""

C_SETUP = r"""#@title 1. Setup
from google.colab import drive
drive.mount('/content/drive')
import os, sys, json, time, glob, io, shutil, zipfile
BASE = '/content/drive/MyDrive/motionforge_food/phase3'
OUT = f'{BASE}/outputs'; os.makedirs(OUT, exist_ok=True)
WORK = '/content/p3'; os.makedirs(WORK, exist_ok=True)
!pip -q install ultralytics==8.3.40 huggingface_hub
# NumPy 2.x removed np.trapz; Ultralytics 8.3.40 calls it in its mAP code. Patch the installed
# files (before ultralytics is imported) so it holds in every kernel, not only this one.
import importlib.util, pathlib
for _f in pathlib.Path(importlib.util.find_spec('ultralytics').origin).parent.rglob('*.py'):
    _t = _f.read_text()
    if 'np.trapz(' in _t:
        _f.write_text(_t.replace('np.trapz(', 'np.trapezoid(')); print('patched', _f.name)
sys.path.insert(0, BASE)
import phase3_lib as P
import numpy as np, torch
if not hasattr(np, 'trapz'):   # NumPy 2.x removed trapz; Ultralytics 8.3.40 still calls it in its mAP code
    np.trapz = np.trapezoid
assert torch.cuda.is_available(), 'No GPU: Runtime -> Change runtime type -> T4 GPU'
import ultralytics
_log = open(f'{OUT}/run_log.txt', 'a')
def log(*a):
    m = ' '.join(str(x) for x in a); print(m); _log.write(time.strftime('%Y-%m-%d %H:%M:%S ') + m + '\n'); _log.flush()
log('== run start', dict(torch=torch.__version__, ultralytics=ultralytics.__version__, gpu=torch.cuda.get_device_name(0)))"""

C_ROBOFLOW = r"""#@title 2. Roboflow "Pakistan Foods" (YOLO-seg: food + reference; desi_test held out)
RF = f'{WORK}/roboflow'
if not os.path.exists(f'{RF}/data.yaml'):
    zipfile.ZipFile(f'{BASE}/roboflow_yolo.zip').extractall(RF)
RF_YAML = f'{WORK}/roboflow_abs.yaml'
open(RF_YAML, 'w').write(f"path: {RF}\ntrain: images/train\nval: images/val\ntest: images/desi_test\nnames:\n  0: food\n  1: reference\n")
for s in ('train', 'val', 'desi_test'):
    log('roboflow', s, len(os.listdir(f'{RF}/images/{s}')), 'images')"""

C_FOODSEG = r"""#@title 3. FoodSeg103 -> YOLO-seg "food" (each ingredient region = one instance)
from PIL import Image
from huggingface_hub import hf_hub_download, list_repo_files
import pyarrow.parquet as pq
A = f'{WORK}/stageA'
def put(split, stem, img_bytes, mask_arr):
    im = Image.open(io.BytesIO(img_bytes)).convert('RGB')
    w, h = im.size
    polys = P.mask_to_polygons(mask_arr)
    if not polys: return 0
    os.makedirs(f'{A}/images/{split}', exist_ok=True); os.makedirs(f'{A}/labels/{split}', exist_ok=True)
    im.save(f'{A}/images/{split}/{stem}.jpg', quality=92)
    open(f'{A}/labels/{split}/{stem}.txt', 'w').write('\n'.join(P.yolo_seg_lines(polys, w, h)) + '\n')
    return len(polys)
if not os.path.exists(f'{A}/.foodseg_done'):
    n_img = n_inst = 0
    for f in [f for f in list_repo_files('EduardoPacheco/FoodSeg103', repo_type='dataset') if f.endswith('.parquet')]:
        split = 'train' if '/train-' in f else 'val'
        t = pq.read_table(hf_hub_download('EduardoPacheco/FoodSeg103', f, repo_type='dataset'))
        for img, lab, i in zip(t.column('image').to_pylist(), t.column('label').to_pylist(), t.column('id').to_pylist()):
            k = put(split, f'foodseg_{i}', img['bytes'], np.array(Image.open(io.BytesIO(lab['bytes']))))
            n_img += k > 0; n_inst += k
    open(f'{A}/.foodseg_done', 'w').write(f'{n_img} {n_inst}')
    log('FoodSeg103 converted:', n_img, 'images,', n_inst, 'food instances')"""

C_UEC = r"""#@title 4. UECFoodPix Complete -> YOLO-seg "food" (class id is in the mask's R channel)
if not os.path.exists(f'{A}/.uec_done'):
    if not glob.glob(f'{WORK}/uec/**/mask', recursive=True):
        !wget -q -O {WORK}/uec.tar https://mm.cs.uec.ac.jp/uecfoodpix/UECFOODPIXCOMPLETE.tar
        os.makedirs(f'{WORK}/uec', exist_ok=True)
        !tar -xf {WORK}/uec.tar -C {WORK}/uec && rm {WORK}/uec.tar
    n_img = n_inst = 0
    for mask_dir in glob.glob(f'{WORK}/uec/**/mask', recursive=True):
        split = 'val' if '/test/' in mask_dir else 'train'
        img_dir = os.path.join(os.path.dirname(mask_dir), 'img')
        for mp in sorted(glob.glob(f'{mask_dir}/*.png')):
            stem = os.path.splitext(os.path.basename(mp))[0]
            ip = f'{img_dir}/{stem}.jpg'
            if not os.path.exists(ip): continue
            r = np.array(Image.open(mp).convert('RGB'))[:, :, 0]
            k = put(split, f'uec_{split}_{stem}', open(ip, 'rb').read(), r)
            n_img += k > 0; n_inst += k
    open(f'{A}/.uec_done', 'w').write(f'{n_img} {n_inst}')
    log('UECFoodPix converted:', n_img, 'images,', n_inst, 'food instances')
A_YAML = f'{WORK}/stageA.yaml'
open(A_YAML, 'w').write(f"path: {A}\ntrain: images/train\nval: images/val\nnames:\n  0: food\n")
log('stage A images: train', len(os.listdir(f'{A}/images/train')), '| val', len(os.listdir(f'{A}/images/val')))"""

C_STAGE_A = r"""#@title 5. Stage A: pre-train "food" (YOLOv8n-seg, 25 epochs, 640 px); resumes after a disconnect
from ultralytics import YOLO
run_a = f'{OUT}/stageA/run'
last_a, best_a = f'{run_a}/weights/last.pt', f'{run_a}/weights/best.pt'
if os.path.exists(f'{run_a}/.done'):
    log('stage A already done')
elif os.path.exists(last_a):
    YOLO(last_a).train(resume=True)
else:
    YOLO('yolov8n-seg.pt').train(data=A_YAML, epochs=25, imgsz=640, batch=32, workers=2, seed=20261123,
                                 project=f'{OUT}/stageA', name='run', exist_ok=True, plots=True)
if os.path.exists(best_a) and not os.path.exists(f'{run_a}/.done'):
    open(f'{run_a}/.done', 'w').write('ok'); log('stage A done:', best_a)"""

C_STAGE_B = r"""#@title 6. Stage B: fine-tune food + reference on Roboflow (60 epochs); resumes after a disconnect
run_b = f'{OUT}/stageB/run'
last_b, best_b = f'{run_b}/weights/last.pt', f'{run_b}/weights/best.pt'
if os.path.exists(f'{run_b}/.done'):
    log('stage B already done')
elif os.path.exists(last_b):
    YOLO(last_b).train(resume=True)
else:
    YOLO(best_a).train(data=RF_YAML, epochs=60, imgsz=640, batch=16, workers=2, seed=20261123,
                       project=f'{OUT}/stageB', name='run', exist_ok=True, plots=True)
if os.path.exists(best_b) and not os.path.exists(f'{run_b}/.done'):
    open(f'{run_b}/.done', 'w').write('ok'); log('stage B done:', best_b)"""

C_EVAL = r"""#@title 7. Evaluate: Roboflow val + DESI TEST separately (mask / box mAP, food-count accuracy)
m = YOLO(best_b)
res = {}
def mets(r):
    return dict(mask_map50=float(r.seg.map50), mask_map50_95=float(r.seg.map),
                box_map50=float(r.box.map50), box_map50_95=float(r.box.map),
                per_class_mask_map50_95={m.names[i]: float(v) for i, v in zip(r.seg.ap_class_index, r.seg.maps[r.seg.ap_class_index])})
for split, key in (('val', 'roboflow_val'), ('test', 'desi_test')):
    r = m.val(data=RF_YAML, split=split, imgsz=640, batch=16, plots=True, project=f'{OUT}/eval', name=key, exist_ok=True)
    res[key] = mets(r)
    d = {'val': 'val', 'test': 'desi_test'}[split]
    pairs = []
    for ip in sorted(glob.glob(f'{RF}/images/{d}/*')):
        stem = os.path.splitext(os.path.basename(ip))[0]
        true = P.count_from_label(open(f'{RF}/labels/{d}/{stem}.txt').read(), 0)
        pr = m.predict(ip, conf=0.25, imgsz=640, verbose=False)[0]
        pred = int((pr.boxes.cls == 0).sum()) if pr.boxes is not None else 0
        pairs.append((true, pred))
    res[key]['food_count'] = P.count_scores(pairs)
    log(key, json.dumps({k: (round(v, 4) if isinstance(v, float) else v) for k, v in res[key].items() if k != 'per_class_mask_map50_95'}))
ra = YOLO(best_a).val(data=A_YAML, split='val', imgsz=640, batch=32, plots=False, project=f'{OUT}/eval', name='stageA_val', exist_ok=True)
res['stageA_foodseg_uec_val'] = dict(mask_map50=float(ra.seg.map50), mask_map50_95=float(ra.seg.map))
json.dump(res, open(f'{OUT}/metrics_phase3.json', 'w'), indent=1)
log('stage A val (FoodSeg103 + UECFoodPix):', res['stageA_foodseg_uec_val'])"""

C_EXPORT = r"""#@title 8. Export ONNX for the browser + summary
onnx = YOLO(best_b).export(format='onnx', imgsz=640, opset=12, simplify=True)
shutil.copy(onnx, f'{OUT}/food_detector_yolov8n_seg.onnx')
shutil.copy(best_b, f'{OUT}/food_detector_yolov8n_seg.pt')
for f in sorted(os.listdir(OUT)):
    p = f'{OUT}/{f}'
    if os.path.isfile(p): print(f'{os.path.getsize(p) / 1e6:8.1f} MB  {f}')
log('== run end')"""


def cell(src: str, kind: str = "code") -> dict:
    c = dict(cell_type=kind, metadata={}, source=src.splitlines(keepends=True))
    if kind == "code":
        c.update(execution_count=None, outputs=[])
    return c


def main() -> None:
    nb = dict(nbformat=4, nbformat_minor=5,
              metadata=dict(accelerator="GPU", colab=dict(provenance=[], gpuType="T4"),
                            kernelspec=dict(name="python3", display_name="Python 3"), language_info=dict(name="python")),
              cells=[cell(MD, "markdown"), cell(C_SETUP), cell(C_ROBOFLOW), cell(C_FOODSEG), cell(C_UEC),
                     cell(C_STAGE_A), cell(C_STAGE_B), cell(C_EVAL), cell(C_EXPORT)])
    NB.parent.mkdir(parents=True, exist_ok=True)
    NB.write_text(json.dumps(nb, indent=1), encoding="utf-8")
    print(NB)


if __name__ == "__main__":
    main()
