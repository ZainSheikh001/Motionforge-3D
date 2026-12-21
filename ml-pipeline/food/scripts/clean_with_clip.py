"""C5: clean crawled web images with CLIP and remove duplicates.

    python scripts/clean_with_clip.py                  # every dish in data/crawl_incoming
    python scripts/clean_with_clip.py --dishes nihari --threshold 0.6

For each image in data/crawl_incoming/<dish>/:
  1. too small (< 128 px short side) or undecodable  -> rejected (reason small / corrupt)
  2. duplicate of an image in C1–C4 (khana, food101, kaggle_*) or of another web image,
     by SHA-1 of the bytes or equal pHash                 -> rejected (reason duplicate)
  3. CLIP zero-shot over: this dish's prompts, JUNK_PROMPTS (text, logo, person, raw
     meat, menu, collage, drawing...) and one prompt per dish of the OTHER groups.
     Kept only if the top prompt is this dish AND P(this dish) >= threshold (0.6).
     Dishes of the SAME group (e.g. nihari vs qorma) are deliberately not competitors:
     CLIP is not trusted to tell them apart; the team's 10-minute check is.
Kept -> data/raw/web_images/<dish>/, rejected -> data/raw/web_images_rejected/<dish>/.
Every decision is logged in reports/evidence/web_clean_log.csv; the per-dish summary in
reports/evidence/web_clean_summary.csv.
"""
from __future__ import annotations

import argparse
import hashlib
import shutil
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (DATA, EVIDENCE, PROCESSED, RAW, iter_images, load_dishes,  # noqa: E402
                    read_csv, write_csv)
from dish_config import JUNK_PROMPTS, description  # noqa: E402

INCOMING = DATA / "crawl_incoming"
KEPT, REJ = RAW / "web_images", RAW / "web_images_rejected"
PUBLIC = ("khana", "food101", "kaggle_indian_food", "kaggle_izbaiman")
MODEL = "openai/clip-vit-base-patch32"
LOG_FIELDS = ["dish", "file", "decision", "reason", "p_dish", "p_junk", "top_prompt", "sha1", "phash"]


def known_hashes() -> tuple[set[str], set[str]]:
    """SHA-1 + pHash of C1–C4 (from verify_data's cache) and of already-kept web images."""
    sha, ph = set(), set()
    for r in read_csv(PROCESSED / "image_hashes.csv"):
        if r["path"].split("/")[0] in PUBLIC + ("web_images",) and r["ok"] == "1":
            sha.add(r["sha1"])
            ph.add(r["phash"])
    return sha, ph


def load_clip():
    import torch
    from transformers import CLIPModel, CLIPProcessor
    model = CLIPModel.from_pretrained(MODEL).eval()
    proc = CLIPProcessor.from_pretrained(MODEL)
    return torch, model, proc


def _emb(out):
    """transformers >= 5 returns a ModelOutput; the projected embedding is pooler_output."""
    return out if hasattr(out, "norm") else out.pooler_output


def text_features(torch, model, proc, prompts: list[str]):
    with torch.no_grad():
        t = proc(text=prompts, return_tensors="pt", padding=True)
        f = _emb(model.get_text_features(**t))
    return f / f.norm(dim=-1, keepdim=True)


def prompts_for(dish: str, rows: dict[str, dict]) -> tuple[list[str], int]:
    """(all prompts, number of leading prompts that belong to this dish)."""
    desc = description(dish, rows.get(dish))
    own = [f"a photo of {desc}, on a plate", f"a photo of {desc}",
           f"a close-up photo of {dish.replace('_', ' ')}"]
    group = rows.get(dish, {}).get("group")
    others = [f"a photo of {description(d, r)}" for d, r in rows.items()
              if d != dish and r.get("group") != group]
    return own + JUNK_PROMPTS + others, len(own)


def clean_dish(dish, rows, clip, threshold, sha_seen, ph_seen, log, dry=False):
    import imagehash
    from PIL import Image
    torch, model, proc = clip
    prompts, n_own = prompts_for(dish, rows)
    tf = text_features(torch, model, proc, prompts)
    scale = model.logit_scale.exp().item()
    files = sorted(iter_images(INCOMING / dish))
    counts = Counter()
    for p in files:
        rec = dict(dish=dish, file=p.name, p_dish="", p_junk="", top_prompt="", sha1="", phash="")
        try:
            data = p.read_bytes()
            rec["sha1"] = hashlib.sha1(data).hexdigest()
            with Image.open(p) as im:
                im = im.convert("RGB")
            rec["phash"] = str(imagehash.phash(im))
        except Exception:  # noqa: BLE001
            decision, reason = "rejected", "corrupt"
        else:
            if min(im.size) < 128:
                decision, reason = "rejected", "small"
            elif rec["sha1"] in sha_seen or rec["phash"] in ph_seen:
                decision, reason = "rejected", "duplicate"
            else:
                with torch.no_grad():
                    f = _emb(model.get_image_features(**proc(images=im, return_tensors="pt")))
                f = f / f.norm(dim=-1, keepdim=True)
                probs = (scale * f @ tf.T).softmax(dim=-1)[0]
                top = int(probs.argmax())
                p_dish = float(probs[:n_own].sum())
                rec["p_dish"] = f"{p_dish:.3f}"
                rec["p_junk"] = f"{float(probs[n_own:n_own + len(JUNK_PROMPTS)].sum()):.3f}"
                rec["top_prompt"] = prompts[top]
                if top < n_own and p_dish >= threshold:
                    decision, reason = "kept", "clip"
                elif top < n_own:
                    decision, reason = "rejected", "clip_low_confidence"
                elif prompts[top] in JUNK_PROMPTS:
                    decision, reason = "rejected", "clip_junk"
                else:
                    decision, reason = "rejected", "clip_other_dish"
        if not dry:
            dest = (KEPT if decision == "kept" else REJ) / dish / p.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(p), dest)
        if rec["sha1"]:
            sha_seen.add(rec["sha1"])
        if rec["phash"]:
            ph_seen.add(rec["phash"])
        counts[reason if decision == "rejected" else "kept"] += 1
        log.append({**rec, "decision": decision, "reason": reason})
    urls = INCOMING / dish / "_urls.csv"
    if urls.exists() and not dry:                                   # keep the attribution log with the images
        shutil.copy(urls, KEPT / dish / "_urls.csv") if (KEPT / dish).exists() else None
        shutil.copy(urls, REJ / dish / "_urls.csv") if (REJ / dish).exists() else None
    return dict(dish=dish, crawled=len(files), kept=counts["kept"],
                rejected=len(files) - counts["kept"],
                **{k: counts[k] for k in ("clip_junk", "clip_other_dish", "clip_low_confidence",
                                          "duplicate", "small", "corrupt")})


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dishes", nargs="*")
    ap.add_argument("--threshold", type=float, default=0.6)
    ap.add_argument("--dry-run", action="store_true",
                    help="score and log only (…_dryrun.csv); move nothing")
    args = ap.parse_args()
    suffix = "_dryrun" if args.dry_run else ""
    rows = {r["dish"]: r for r in load_dishes()}
    dishes = args.dishes or sorted(d.name for d in INCOMING.iterdir() if d.is_dir())
    clip = load_clip()
    sha_seen, ph_seen = known_hashes()
    log_path = EVIDENCE / f"web_clean_log{suffix}.csv"
    log = [r for r in read_csv(log_path) if r["dish"] not in dishes]
    summary = {r["dish"]: r for r in read_csv(EVIDENCE / f"web_clean_summary{suffix}.csv")}
    for dish in dishes:
        s = clean_dish(dish, rows, clip, args.threshold, sha_seen, ph_seen, log, args.dry_run)
        if s["crawled"] == 0 and dish in summary:
            continue                                     # nothing new; keep the earlier result
        s["kept_total"] = sum(1 for _ in iter_images(KEPT / dish))
        summary[dish] = s
        print(f"{dish:20} crawled {s['crawled']:4}  kept {s['kept']:4}  rejected {s['rejected']:4}"
              f"  (junk {s['clip_junk']}, other dish {s['clip_other_dish']}, low {s['clip_low_confidence']},"
              f" dup {s['duplicate']}, small {s['small']}, corrupt {s['corrupt']})", flush=True)
    write_csv(log_path, log, LOG_FIELDS)
    write_csv(EVIDENCE / f"web_clean_summary{suffix}.csv", list(summary.values()),
              ["dish", "crawled", "kept", "rejected", "kept_total", "clip_junk", "clip_other_dish",
               "clip_low_confidence", "duplicate", "small", "corrupt"])


if __name__ == "__main__":
    main()
