"""Generate notebooks/phase2_recognition.ipynb (the Colab notebook) from the cells below.

    python scripts/phase2/make_notebook.py
"""
from __future__ import annotations

import json
from pathlib import Path

FOOD = Path(__file__).resolve().parents[2]
NB = FOOD / "notebooks" / "phase2_recognition.ipynb"

MD_INTRO = """# MotionForge 3D: Phase 2 food recognition (Colab, T4 GPU)

Reads `MyDrive/motionforge_food/` and writes everything to `MyDrive/motionforge_food/outputs/`.

**Run:** Runtime → Change runtime type → **T4 GPU**, then **Runtime → Run all**. About 1–1.5 h.
Each step skips work that's already done, so after a disconnect just Run all again.

**What it does:**
1. Setup
2. Unzip our images
3. Add FoodSight-100 (dish-list classes only, duplicates removed)
4. CLIP + SigLIP embeddings for **all** images
5. Linear classifier + nearest-class-mean + few-shot curve
6. EfficientNet-B0 baseline
7. Summary

**Privacy:** no team photos are uploaded or processed here. The E1 test runs locally.

**Validation numbers here are "validation (internet images, optimistic)", not the real test.**"""

C_SETUP = r"""#@title 1. Setup: Drive, GPU, packages, seeds
from google.colab import drive
drive.mount('/content/drive')
import os, sys, json, time, hashlib, zipfile, random
BASE = '/content/drive/MyDrive/motionforge_food'
OUT = f'{BASE}/outputs'; os.makedirs(OUT, exist_ok=True)
WORK = '/content/work'; os.makedirs(WORK, exist_ok=True)
!pip -q install -U kaggle imagehash
sys.path.insert(0, BASE)
import phase2_lib as L
import numpy as np, pandas as pd, torch, transformers, sklearn, torchvision
assert torch.cuda.is_available(), 'No GPU: Runtime -> Change runtime type -> T4 GPU'
random.seed(L.SEED); np.random.seed(L.SEED); torch.manual_seed(L.SEED)
_log = open(f'{OUT}/run_log.txt', 'a')
def log(*a):
    msg = ' '.join(str(x) for x in a); print(msg)
    _log.write(time.strftime('%Y-%m-%d %H:%M:%S ') + msg + '\n'); _log.flush()
log('== run start', dict(torch=torch.__version__, torchvision=torchvision.__version__,
                         transformers=transformers.__version__, sklearn=sklearn.__version__,
                         gpu=torch.cuda.get_device_name(0)))"""

C_UNZIP = r"""#@title 2. Unzip our images to the VM disk (fast) and read the split
if not os.path.exists(f'{WORK}/images'):
    zipfile.ZipFile(f'{BASE}/phase2_dataset.zip').extractall(WORK)
split = pd.read_csv(f'{BASE}/split.csv')
classes_info = json.load(open(f'{BASE}/classes.json', encoding='utf-8'))
log('our images:', len(os.listdir(f'{WORK}/images')), '| split rows:', len(split),
    '| classes:', split['class'].nunique())"""

C_FOODSIGHT = r"""#@title 3. FoodSight-100 (CC BY 4.0): dish-list classes only, duplicates removed
# Kaggle token from Colab Secrets: KAGGLE_API_TOKEN, or KAGGLE_USERNAME + KAGGLE_KEY.
from google.colab import userdata
from PIL import Image
import imagehash
def _secret(k):
    try: return userdata.get(k)
    except Exception: return None
if _secret('KAGGLE_API_TOKEN'):
    os.environ['KAGGLE_API_TOKEN'] = _secret('KAGGLE_API_TOKEN')
else:
    os.environ['KAGGLE_USERNAME'] = _secret('KAGGLE_USERNAME') or ''
    os.environ['KAGGLE_KEY'] = _secret('KAGGLE_KEY') or ''

FS_MAP = {  # FoodSight folder -> our class (approved merges: palak paneer -> saag, chana masala -> chana_chaat)
    'Aloo Gobi': 'aloo_gobi', 'Aloo Paratha': 'paratha', 'Biryani': 'chicken_biryani', 'Burger': 'burger',
    'Butter Naan': 'naan', 'Garlic Naan': 'naan', 'Chaas': 'lassi', 'Chai': 'tea', 'Chapati': 'roti',
    'Chana Masala': 'chana_chaat', 'Gulab Jamun': 'gulab_jamun', 'Kheer': 'kheer', 'Phirni': 'kheer',
    'Pakora': 'pakora', 'Palak Paneer': 'saag', 'Pizza': 'pizza', 'Samosa': 'samosa',
    'Seekh Kebab': 'seekh_kabab', 'Grilled Sandwich': 'sandwich'}
FS = f'{WORK}/foodsight'
FULL = f'{OUT}/split_full.csv'
if os.path.exists(FULL):
    split_full = pd.read_csv(FULL)
    if not os.path.exists(f'{WORK}/fs_unzipped'):
        zipfile.ZipFile(f'{OUT}/foodsight_images.zip').extractall(WORK); open(f'{WORK}/fs_unzipped', 'w').write('ok')
    log('FoodSight already done:', int((split_full.source == 'foodsight100').sum()), 'images')
else:
    if not os.path.exists(f'{FS}/.done'):
        !kaggle datasets download -d maestros231/foodsight-100-dataset -p {FS} --unzip -q
        open(f'{FS}/.done', 'w').write('ok')
    rows = []
    for root, _, files in os.walk(FS):
        cls = FS_MAP.get(os.path.basename(root))
        if not cls: continue
        for f in files:
            p = os.path.join(root, f)
            try:
                data = open(p, 'rb').read()
                with Image.open(p) as im:
                    ph = str(imagehash.phash(im.convert('RGB')))
                rows.append(dict(path=p, cls=cls, source_class=os.path.basename(root),
                                 sha1=hashlib.sha1(data).hexdigest(), phash=ph))
            except Exception:
                pass
    fs = pd.DataFrame(rows)
    ours = pd.read_csv(f'{BASE}/public_hashes.csv', dtype=str)
    sha = list(ours.sha1) + list(fs.sha1); phs = list(ours.phash) + list(fs.phash)
    cid, hist = L.duplicate_clusters(sha, phs, near_dist=4)
    ours_clusters = set(cid[:len(ours)])
    fs['cluster'] = cid[len(ours):]
    n0 = len(fs)
    fs = fs[~fs.cluster.isin(ours_clusters)]                 # duplicate of one of OUR images
    n_dup_ours = n0 - len(fs)
    fs = fs.sort_values('path').drop_duplicates('cluster')   # duplicates within FoodSight
    n_dup_fs = n0 - n_dup_ours - len(fs)
    # add per class only until public images reach the cap (941 = 800 train + 141 val)
    have = split[split.source != 'web_images']['class'].value_counts()
    rng = random.Random(L.SEED); add = []
    for cls, g in fs.groupby('cls'):
        need = max(0, 941 - int(have.get(cls, 0)))
        idx = sorted(g.index); rng.shuffle(idx); add += idx[:need]
    fs = fs.loc[add].copy()
    fs['image_id'] = fs.sha1.str[:16]
    fs['split'] = 'train'
    for cls, g in fs.groupby('cls'):
        idx = sorted(g.index, key=lambda i: fs.at[i, 'image_id']); rng.shuffle(idx)
        fs.loc[idx[:int(round(len(idx) * 0.15))], 'split'] = 'val'
    zf = zipfile.ZipFile(f'{OUT}/foodsight_images.zip', 'w', zipfile.ZIP_STORED)
    for r in fs.itertuples():
        with Image.open(r.path) as im:
            im = im.convert('RGB'); im.thumbnail((384, 384))
            dst = f'{WORK}/images/{r.image_id}.jpg'; im.save(dst, 'JPEG', quality=90)
        zf.write(dst, f'images/{r.image_id}.jpg')
    zf.close()
    fs_rows = pd.DataFrame({'image_id': fs.image_id, 'class': fs.cls, 'split': fs.split, 'source': 'foodsight100',
                            'source_class': fs.source_class, 'orig_path': 'foodsight100/' + fs.source_class,
                            'sha1': fs.sha1, 'phash': fs.phash})
    split_full = pd.concat([split, fs_rows], ignore_index=True)
    split_full.to_csv(FULL, index=False)
    stats = dict(foodsight_mapped=n0, removed_duplicate_of_ours=n_dup_ours, removed_duplicate_within=n_dup_fs,
                 added=len(fs), added_per_class=fs.cls.value_counts().to_dict(),
                 attribution='Contains images from "FoodSight-100-Dataset" by maestros231 (Kaggle), CC BY 4.0')
    json.dump(stats, open(f'{OUT}/foodsight_stats.json', 'w'), indent=1)
    log('FoodSight:', {k: v for k, v in stats.items() if k != 'added_per_class'})
log('total images:', len(split_full))"""

C_EMB = r"""#@title 4. Embeddings for ALL images: CLIP ViT-B/32 and SigLIP base (L2-normalised)
from transformers import AutoModel, AutoImageProcessor
ENCODERS = {'clip': 'openai/clip-vit-base-patch32', 'siglip': 'google/siglip-base-patch16-224'}
ids_all = split_full.image_id.tolist()
emb = {}
for name, repo in ENCODERS.items():
    path = f'{OUT}/emb_{name}.npz'
    if os.path.exists(path):
        z = np.load(path, allow_pickle=True)
        if set(z['ids']) >= set(ids_all):
            emb[name] = (z['ids'], z['X']); log(name, 'embeddings loaded', z['X'].shape); continue
    t0 = time.time()
    proc = AutoImageProcessor.from_pretrained(repo)
    model = AutoModel.from_pretrained(repo).half().cuda().eval()
    feats = []
    for i in range(0, len(ids_all), 128):
        ims = [Image.open(f'{WORK}/images/{x}.jpg').convert('RGB') for x in ids_all[i:i + 128]]
        with torch.no_grad():
            px = proc(images=ims, return_tensors='pt')['pixel_values'].cuda().half()
            f = model.get_image_features(pixel_values=px)
            f = f if torch.is_tensor(f) else f.pooler_output       # transformers >= 5
            feats.append(torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy())
    X = np.concatenate(feats).astype(np.float16)
    np.savez_compressed(path, ids=np.array(ids_all), X=X, repo=repo)
    emb[name] = (np.array(ids_all), X)
    log(name, 'embeddings', X.shape, f'{time.time() - t0:.0f} s')
    del model; torch.cuda.empty_cache()"""

C_LINEAR = r"""#@title 5. Linear classifier (logistic regression, C tuned) + nearest-class-mean + few-shot curve
# Web images count only for dishes in CHECKED.txt (upload a copy to motionforge_food/ if the team has one).
ck = f'{BASE}/CHECKED.txt'
checked = L.read_checked(open(ck, encoding='utf-8').read()) if os.path.exists(ck) else set()
log('checked web dishes:', sorted(checked) or 'none yet (web images not used)')
t0 = time.time()
rep = L.run_linear(emb, split_full, checked, classes_info, out_dir=OUT)
log(f'linear done in {time.time() - t0:.0f} s | classes {len(rep["classes"])} | train {rep["n_train"]} | val {rep["n_val"]}')
for enc, r in rep['encoders'].items():
    lg, nc = r['logreg'], r['nearest_class_mean']
    log(f'{enc:7s} {L.VAL_LABEL}: logreg top1 {lg["top1"]:.3f} top3 {lg["top3"]:.3f} macroF1 {lg["macro_f1"]:.3f} (C={r["best_C"]}) '
        f'| NCM top1 {nc["top1"]:.3f}')"""

C_EFFNET = r"""#@title 6. EfficientNet-B0 baseline (fine-tuned, same rows, weighted loss)
import torch.nn as nn
from torchvision import transforms as T
from torch.utils.data import Dataset, DataLoader
ckpt = f'{OUT}/effnet_b0.pt'
rows = L.select_rows(split_full, checked)
classes = sorted(rows['class'].unique()); cidx = {c: i for i, c in enumerate(classes)}
class DS(Dataset):
    def __init__(s, df, tf): s.ids, s.y, s.tf = df.image_id.tolist(), df['class'].map(cidx).tolist(), tf
    def __len__(s): return len(s.ids)
    def __getitem__(s, i): return s.tf(Image.open(f'{WORK}/images/{s.ids[i]}.jpg').convert('RGB')), s.y[i]
norm = T.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
tf_tr = T.Compose([T.RandomResizedCrop(224, scale=(0.6, 1)), T.RandomHorizontalFlip(), T.ColorJitter(0.2, 0.2, 0.2), T.ToTensor(), norm])
tf_va = T.Compose([T.Resize(256), T.CenterCrop(224), T.ToTensor(), norm])
tr, va = rows[rows.split == 'train'], rows[rows.split == 'val']
dl_tr = DataLoader(DS(tr, tf_tr), batch_size=64, shuffle=True, num_workers=2)
dl_va = DataLoader(DS(va, tf_va), batch_size=128, num_workers=2)
if os.path.exists(ckpt) and torch.load(ckpt, map_location='cpu').get('classes') == classes:
    log('EfficientNet checkpoint exists for these classes: skipping training')
else:
    m = torchvision.models.efficientnet_b0(weights='IMAGENET1K_V1')
    m.classifier[1] = nn.Linear(m.classifier[1].in_features, len(classes)); m = m.cuda()
    cnt = np.bincount(tr['class'].map(cidx), minlength=len(classes))
    w = torch.tensor(len(tr) / (len(classes) * np.maximum(cnt, 1)), dtype=torch.float32).cuda()
    lossf = nn.CrossEntropyLoss(weight=w)
    EPOCHS = 12
    opt = torch.optim.AdamW(m.parameters(), lr=3e-4, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=1e-3, total_steps=EPOCHS * len(dl_tr))
    scaler = torch.amp.GradScaler()
    best = -1
    for ep in range(EPOCHS):
        t0 = time.time(); m.train()
        for x, y in dl_tr:
            x, y = x.cuda(), y.cuda(); opt.zero_grad()
            with torch.autocast('cuda', dtype=torch.float16): loss = lossf(m(x), y)
            scaler.scale(loss).backward(); scaler.step(opt); scaler.update(); sched.step()
        m.eval(); S, Y = [], []
        with torch.no_grad(), torch.autocast('cuda', dtype=torch.float16):
            for x, y in dl_va: S.append(m(x.cuda()).float().cpu().numpy()); Y.append(y.numpy())
        met = L.metrics(np.concatenate(Y), np.concatenate(S), classes)
        log(f'effnet epoch {ep + 1}/{EPOCHS} val top1 {met["top1"]:.3f} macroF1 {met["macro_f1"]:.3f} ({time.time() - t0:.0f} s)')
        if met['macro_f1'] > best:
            best = met['macro_f1']
            torch.save(dict(state_dict=m.state_dict(), classes=classes, epoch=ep + 1), ckpt)
            groups = {c: classes_info.get(c, {}).get('group', c) for c in classes}
            met = L.metrics(np.concatenate(Y), np.concatenate(S), classes, groups)
            json.dump(dict(label=L.VAL_LABEL, epoch=ep + 1, classes=classes, metrics=met),
                      open(f'{OUT}/metrics_val_effnet.json', 'w'), indent=1)
    log('EfficientNet best val macroF1', round(best, 4))"""

C_SUMMARY = r"""#@title 7. Summary + files written (download the whole outputs/ folder afterwards)
eff = json.load(open(f'{OUT}/metrics_val_effnet.json'))['metrics']
print(L.VAL_LABEL.upper())
print(f'{"model":28s} {"top1":>6s} {"top3":>6s} {"macroF1":>8s}')
for enc, r in rep['encoders'].items():
    for kind in ('logreg', 'nearest_class_mean'):
        x = r[kind]; print(f'{enc + " " + kind:28s} {x["top1"]:6.3f} {x["top3"]:6.3f} {x["macro_f1"]:8.3f}')
print(f'{"efficientnet_b0":28s} {eff["top1"]:6.3f} {eff["top3"]:6.3f} {eff["macro_f1"]:8.3f}')
for f in sorted(os.listdir(OUT)):
    print(f'{os.path.getsize(f"{OUT}/{f}") / 1e6:8.1f} MB  {f}')
log('== run end')"""


def cell(src: str, kind: str = "code") -> dict:
    base = dict(cell_type=kind, metadata={}, source=src.splitlines(keepends=True))
    if kind == "code":
        base.update(execution_count=None, outputs=[])
    return base


def main() -> None:
    nb = dict(nbformat=4, nbformat_minor=5,
              metadata=dict(accelerator="GPU", colab=dict(provenance=[], gpuType="T4"),
                            kernelspec=dict(name="python3", display_name="Python 3"),
                            language_info=dict(name="python")),
              cells=[cell(MD_INTRO, "markdown"), cell(C_SETUP), cell(C_UNZIP), cell(C_FOODSIGHT),
                     cell(C_EMB), cell(C_LINEAR), cell(C_EFFNET), cell(C_SUMMARY)])
    NB.parent.mkdir(parents=True, exist_ok=True)
    NB.write_text(json.dumps(nb, indent=1), encoding="utf-8")
    print(NB)


if __name__ == "__main__":
    main()
