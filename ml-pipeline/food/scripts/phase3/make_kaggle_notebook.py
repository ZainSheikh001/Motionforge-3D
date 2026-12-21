"""Generate notebooks/phase3_kaggle.ipynb: Stage B (and optionally the rest of Stage A) on Kaggle.

    python scripts/phase3/make_kaggle_notebook.py

Decision 2026-11-25: don't wait for the Colab quota. Stage B runs on Kaggle from the Colab Stage A
best checkpoint (epoch 14 of 25, mask mAP50 0.715). Same Ultralytics version, config and seed as the
Colab notebook (make_notebook.py); only the paths change:
  /kaggle/input/<dataset>/   read-only: roboflow_yolo.zip, stageA_best.pt, stageA_last.pt (optional)
  /tmp/p3/                   scratch (unpacked data; NOT saved, so no images end up in the output)
  /kaggle/working/outputs/   everything that is kept (weights, metrics, ONNX, log)
The Kaggle dataset must be PRIVATE (research-only data).
"""
from __future__ import annotations

import json
from pathlib import Path

FOOD = Path(__file__).resolve().parents[2]
NB = FOOD / "notebooks" / "phase3_kaggle.ipynb"
LIB = (Path(__file__).resolve().parent / "phase3_lib.py").read_text(encoding="utf-8")

MD = """# MotionForge 3D: Phase 3 food detector on Kaggle (Stage B; optional rest of Stage A)

**Run:** Settings → Accelerator **GPU T4 x2** (one GPU is used) · Internet **On** →
**Save Version → Save & Run All (Commit)**. Stage B takes about 30 min including evaluation and export.

**Input** (private Kaggle dataset, added with "+ Add Input"): `roboflow_yolo.zip`, `stageA_best.pt`
(Colab Stage A, epoch 14 of 25) and, only for `FINISH_STAGE_A`, `stageA_last.pt`.

**Same as Colab:** Ultralytics 8.3.40, YOLOv8n-seg, Stage B 60 epochs, 640 px, batch 16, seed 20261123.

**Output:** `/kaggle/working/outputs/` → download from the notebook's Output tab.
The desi test set is never trained on and is reported separately.

Licences: Ultralytics YOLOv8 is AGPL-3.0; the Roboflow / UECFoodPix data are research-only, so keep
the dataset and this notebook **private**."""

C_SETUP = r"""# 1. Setup (same versions as the Colab run)
FINISH_STAGE_A = False   # True: also train Stage A epochs 15-25 (about 85 min more + 15 min data), then a second Stage B
import os, sys, json, time, glob, io, shutil, zipfile, hashlib, subprocess
!pip -q install ultralytics==8.3.40 huggingface_hub onnx onnxslim onnxruntime
import numpy as np
if not hasattr(np, 'trapz'):
    # NumPy 2.x removed np.trapz; Ultralytics 8.3.40 calls it in its mAP code. Patch the installed files.
    import importlib.util, pathlib
    for _f in pathlib.Path(importlib.util.find_spec('ultralytics').origin).parent.rglob('*.py'):
        _t = _f.read_text(encoding='utf-8')
        if 'np.trapz(' in _t:
            _f.write_text(_t.replace('np.trapz(', 'np.trapezoid('), encoding='utf-8'); print('patched', _f)
    np.trapz = np.trapezoid
IN = '/kaggle/input'
WORK = '/tmp/p3'; os.makedirs(WORK, exist_ok=True)
OUT = '/kaggle/working/outputs'; os.makedirs(OUT, exist_ok=True)
open(f'{WORK}/phase3_lib.py', 'w').write(PHASE3_LIB)
sys.path.insert(0, WORK)
import phase3_lib as P
import torch, ultralytics
# Kaggle images ship Ray / W&B / MLflow etc.; Ultralytics 8.3.40 auto-attaches their callbacks and its Ray
# callback calls a function newer Ray removed (crash at the end of epoch 1). Turn the integrations off.
from ultralytics import settings as _us
_us.update({k: False for k in ('raytune', 'wandb', 'mlflow', 'comet', 'clearml', 'dvc', 'neptune', 'hub') if k in _us})
assert torch.cuda.is_available(), 'No GPU: Settings -> Accelerator -> GPU T4 x2'
_log = open(f'{OUT}/run_log.txt', 'a')
def log(*a):
    m = ' '.join(str(x) for x in a); print(m); _log.write(time.strftime('%Y-%m-%d %H:%M:%S ') + m + '\n'); _log.flush()
def md5(p): return hashlib.md5(open(p, 'rb').read()).hexdigest()
def find(name):
    hits = sorted(glob.glob(f'{IN}/**/{name}', recursive=True))
    return hits[0] if hits else None
platform = dict(platform='Kaggle', gpu=torch.cuda.get_device_name(0), gpu_count=torch.cuda.device_count(),
                torch=torch.__version__, ultralytics=ultralytics.__version__, numpy=np.__version__,
                python=sys.version.split()[0], started=time.strftime('%Y-%m-%d %H:%M:%S'))
log('== run start', platform)"""

C_DATA = r"""# 2. Inputs: Roboflow data (copied to /tmp, never to the output) + Stage A checkpoint
RF = f'{WORK}/roboflow'
if not os.path.exists(f'{RF}/data.yaml'):
    z = find('roboflow_yolo.zip')
    if z:
        zipfile.ZipFile(z).extractall(RF)
    else:   # Kaggle unpacks uploaded zips: find the folder that holds data.yaml + images/
        y = [p for p in glob.glob(f'{IN}/**/data.yaml', recursive=True) if os.path.isdir(os.path.join(os.path.dirname(p), 'images'))]
        assert y, 'roboflow_yolo data not found in the Kaggle input (data.yaml + images/)'
        shutil.copytree(os.path.dirname(y[0]), RF)
RF_YAML = f'{WORK}/roboflow_abs.yaml'
open(RF_YAML, 'w').write(f"path: {RF}\ntrain: images/train\nval: images/val\ntest: images/desi_test\nnames:\n  0: food\n  1: reference\n")
for s in ('train', 'val', 'desi_test'):
    log('roboflow', s, len(os.listdir(f'{RF}/images/{s}')), 'images')
best_a = find('stageA_best.pt') or find('best.pt')
assert best_a, 'stageA_best.pt not found in the Kaggle input'
platform['stageA_checkpoint'] = dict(path=best_a, md5=md5(best_a))
log('stage A checkpoint:', best_a, md5(best_a))"""

C_STAGE_B = r"""# 3. Stage B: fine-tune food + reference on Roboflow, from the Colab Stage A best (epoch 14)
from ultralytics import YOLO
def stage_b(start_weights, name):
    run = f'{OUT}/{name}/run'
    last, best = f'{run}/weights/last.pt', f'{run}/weights/best.pt'
    if os.path.exists(f'{run}/.done'):
        log(name, 'already done')
    elif os.path.exists(last):
        YOLO(last).train(resume=True)
    else:
        YOLO(start_weights).train(data=RF_YAML, epochs=60, imgsz=640, batch=16, workers=2, seed=20261123,
                                  project=f'{OUT}/{name}', name='run', exist_ok=True, plots=True, device=0)
    open(f'{run}/.done', 'w').write('ok'); log(name, 'done:', best)
    return best
t0 = time.time()
best_b = stage_b(best_a, 'stageB')
platform['stageB_minutes'] = round((time.time() - t0) / 60, 1)
log('stage B minutes:', platform['stageB_minutes'])"""

C_EVAL = r"""# 4. Evaluate: Roboflow val + DESI TEST separately (mask / box mAP, food-count accuracy)
def evaluate(weights, tag):
    m = YOLO(weights)
    res = {}
    for split, key in (('val', 'roboflow_val'), ('test', 'desi_test')):
        r = m.val(data=RF_YAML, split=split, imgsz=640, batch=16, plots=True, project=f'{OUT}/eval_{tag}', name=key, exist_ok=True)
        res[key] = dict(mask_map50=float(r.seg.map50), mask_map50_95=float(r.seg.map),
                        box_map50=float(r.box.map50), box_map50_95=float(r.box.map),
                        per_class_mask_map50_95={m.names[i]: float(v) for i, v in zip(r.seg.ap_class_index, r.seg.maps[r.seg.ap_class_index])})
        d = {'val': 'val', 'test': 'desi_test'}[split]
        pairs = []
        for ip in sorted(glob.glob(f'{RF}/images/{d}/*')):
            stem = os.path.splitext(os.path.basename(ip))[0]
            true = P.count_from_label(open(f'{RF}/labels/{d}/{stem}.txt').read(), 0)
            pr = m.predict(ip, conf=0.25, imgsz=640, verbose=False)[0]
            pred = int((pr.boxes.cls == 0).sum()) if pr.boxes is not None else 0
            pairs.append((true, pred))
        res[key]['food_count'] = P.count_scores(pairs)
        log(tag, key, json.dumps({k: (round(v, 4) if isinstance(v, float) else v) for k, v in res[key].items() if k != 'per_class_mask_map50_95'}))
    return res
metrics = {'stageB_from_stageA_epoch14': evaluate(best_b, 'stageB')}
json.dump(dict(metrics=metrics, platform=platform), open(f'{OUT}/metrics_phase3.json', 'w'), indent=1)"""

C_STAGE_A = r"""# 5. OPTIONAL (FINISH_STAGE_A = True): Stage A epochs 15-25, then a second Stage B from it
# Needs Internet On (FoodSeg103 from Hugging Face, UECFoodPix from the official site). Data in /tmp only.
if FINISH_STAGE_A:
    last_a_in = find('stageA_last.pt')
    assert last_a_in, 'FINISH_STAGE_A needs stageA_last.pt in the Kaggle input'
    from PIL import Image
    from huggingface_hub import hf_hub_download, list_repo_files
    import pyarrow.parquet as pq
    A = f'{WORK}/stageA'
    def put(split, stem, img_bytes, mask_arr):
        im = Image.open(io.BytesIO(img_bytes)).convert('RGB'); w, h = im.size
        polys = P.mask_to_polygons(mask_arr)
        if not polys: return 0
        os.makedirs(f'{A}/images/{split}', exist_ok=True); os.makedirs(f'{A}/labels/{split}', exist_ok=True)
        im.save(f'{A}/images/{split}/{stem}.jpg', quality=92)
        open(f'{A}/labels/{split}/{stem}.txt', 'w').write('\n'.join(P.yolo_seg_lines(polys, w, h)) + '\n')
        return len(polys)
    if not os.path.exists(f'{A}/.foodseg_done'):
        for f in [f for f in list_repo_files('EduardoPacheco/FoodSeg103', repo_type='dataset') if f.endswith('.parquet')]:
            split = 'train' if '/train-' in f else 'val'
            t = pq.read_table(hf_hub_download('EduardoPacheco/FoodSeg103', f, repo_type='dataset'))
            for img, lab, i in zip(t.column('image').to_pylist(), t.column('label').to_pylist(), t.column('id').to_pylist()):
                put(split, f'foodseg_{i}', img['bytes'], np.array(Image.open(io.BytesIO(lab['bytes']))))
        open(f'{A}/.foodseg_done', 'w').write('ok')
    if not os.path.exists(f'{A}/.uec_done'):
        subprocess.run(f'wget -q -O {WORK}/uec.tar https://mm.cs.uec.ac.jp/uecfoodpix/UECFOODPIXCOMPLETE.tar && mkdir -p {WORK}/uec && tar -xf {WORK}/uec.tar -C {WORK}/uec && rm {WORK}/uec.tar', shell=True, check=True)
        for mask_dir in glob.glob(f'{WORK}/uec/**/mask', recursive=True):
            split = 'val' if '/test/' in mask_dir else 'train'
            img_dir = os.path.join(os.path.dirname(mask_dir), 'img')
            for mp in sorted(glob.glob(f'{mask_dir}/*.png')):
                stem = os.path.splitext(os.path.basename(mp))[0]; ip = f'{img_dir}/{stem}.jpg'
                if os.path.exists(ip):
                    put(split, f'uec_{split}_{stem}', open(ip, 'rb').read(), np.array(Image.open(mp).convert('RGB'))[:, :, 0])
        open(f'{A}/.uec_done', 'w').write('ok')
    A_YAML = f'{WORK}/stageA.yaml'
    open(A_YAML, 'w').write(f"path: {A}\ntrain: images/train\nval: images/val\nnames:\n  0: food\n")
    log('stage A images: train', len(os.listdir(f'{A}/images/train')), '| val', len(os.listdir(f'{A}/images/val')))
    # Resume the Colab run: same epochs / schedule / seed; only the data and output paths are rewritten.
    run_a = f'{OUT}/stageA/run'; os.makedirs(f'{run_a}/weights', exist_ok=True)
    last_a = f'{run_a}/weights/last.pt'
    if not os.path.exists(f'{run_a}/.done'):
        if not os.path.exists(last_a):
            ck = torch.load(last_a_in, map_location='cpu', weights_only=False)
            for args in (ck.get('train_args', {}), getattr(ck['model'], 'args', {})):
                if isinstance(args, dict):
                    args.update(data=A_YAML, project=f'{OUT}/stageA', name='run', save_dir=run_a)
            torch.save(ck, last_a)
            log('stage A resume from', last_a_in, md5(last_a_in))
        YOLO(last_a).train(resume=True)
        open(f'{run_a}/.done', 'w').write('ok')
    best_a25 = f'{run_a}/weights/best.pt'
    ra = YOLO(best_a25).val(data=A_YAML, split='val', imgsz=640, batch=32, plots=False, project=f'{OUT}/eval_stageA', name='val', exist_ok=True)
    metrics['stageA_25_foodseg_uec_val'] = dict(mask_map50=float(ra.seg.map50), mask_map50_95=float(ra.seg.map))
    best_b2 = stage_b(best_a25, 'stageB_fromA25')
    metrics['stageB_from_stageA_epoch25'] = evaluate(best_b2, 'stageB_fromA25')
    json.dump(dict(metrics=metrics, platform=platform), open(f'{OUT}/metrics_phase3.json', 'w'), indent=1)
else:
    log('FINISH_STAGE_A is False: Stage A stays at the Colab epoch-14 checkpoint')"""

C_EXPORT = r"""# 6. Choose by ROBOFLOW VAL only (never by the desi test), export ONNX for the browser, summary
cands = {'stageB_from_stageA_epoch14': best_b}
if FINISH_STAGE_A: cands['stageB_from_stageA_epoch25'] = best_b2
chosen = max(cands, key=lambda k: metrics[k]['roboflow_val']['mask_map50_95'])
log('chosen by Roboflow val mask mAP50-95:', chosen)
shutil.copy(cands[chosen], f'{OUT}/food_detector_yolov8n_seg.pt')      # weights first: a failed export never loses them
import inspect, functools, torch.onnx
if 'dynamo' in inspect.signature(torch.onnx.export).parameters:
    # newer PyTorch defaults to the dynamo exporter (needs onnxscript, opset >= 18): use the classic one, opset 12
    torch.onnx.export = functools.partial(torch.onnx.export, dynamo=False)
try:
    onnx = YOLO(cands[chosen]).export(format='onnx', imgsz=640, opset=12, simplify=True)
    shutil.copy(onnx, f'{OUT}/food_detector_yolov8n_seg.onnx')
except Exception as e:
    log('ONNX export FAILED (weights are saved; export can be redone locally):', repr(e))
platform.update(chosen=chosen, finished=time.strftime('%Y-%m-%d %H:%M:%S'))
json.dump(dict(metrics=metrics, platform=platform), open(f'{OUT}/metrics_phase3.json', 'w'), indent=1)
for root, _, files in os.walk(OUT):
    for f in sorted(files):
        p = os.path.join(root, f)
        if f.endswith(('.pt', '.onnx', '.json', '.txt', '.csv')): print(f'{os.path.getsize(p) / 1e6:8.1f} MB  {os.path.relpath(p, OUT)}')
log('== run end')"""


def cell(src: str, kind: str = "code") -> dict:
    c = dict(cell_type=kind, metadata={}, source=src.splitlines(keepends=True))
    if kind == "code":
        c.update(execution_count=None, outputs=[])
    return c


def main() -> None:
    lib_cell = "# 0. Helper library (same as phase3_lib.py used on Colab)\nPHASE3_LIB = " + repr(LIB)
    nb = dict(nbformat=4, nbformat_minor=5,
              metadata=dict(kernelspec=dict(name="python3", display_name="Python 3", language="python"),
                            language_info=dict(name="python"),
                            kaggle=dict(accelerator="nvidiaTeslaT4", isInternetEnabled=True, isGpuEnabled=True)),
              cells=[cell(MD, "markdown"), cell(lib_cell), cell(C_SETUP), cell(C_DATA), cell(C_STAGE_B),
                     cell(C_EVAL), cell(C_STAGE_A), cell(C_EXPORT)])
    for c in nb["cells"]:
        if c["cell_type"] == "code":
            compile("".join(l for l in c["source"] if not l.lstrip().startswith("!")), "cell", "exec")
    NB.parent.mkdir(parents=True, exist_ok=True)
    NB.write_text(json.dumps(nb, indent=1), encoding="utf-8")
    print(NB)


if __name__ == "__main__":
    main()
