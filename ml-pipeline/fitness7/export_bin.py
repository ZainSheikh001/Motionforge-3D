"""
Flatten landmarks/*.npz into raw float32 files Node can read without a zip/npy parser.

bin/<id>.bin : N x 33 x 8 float32 — image (x, y, z, vis) then world (x, y, z, vis); NaN = no pose
bin/index.json : [{id, exercise, quality, view, subject, frames, fps, width, height}]
"""
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "landmarks"
OUT = ROOT / "bin"


def main():
    OUT.mkdir(exist_ok=True)
    index = []
    for f in sorted(SRC.glob("*/*/*.npz")):
        try:
            d = np.load(f)
            d["world"]
        except Exception:
            continue  # still being written
        # subject_001_push_up_bad_side -> exercise names can contain "_", so parse from the ends
        parts = f.stem.split("_")
        subject, quality, view = parts[1], parts[-2], parts[-1]
        exercise = "_".join(parts[2:-2])
        arr = np.concatenate([d["image"], d["world"]], axis=2).astype(np.float32)
        arr.tofile(OUT / f"{f.stem}.bin")
        index.append(dict(id=f.stem, exercise=exercise, quality=quality, view=view,
                          subject=subject, frames=int(arr.shape[0]), fps=float(d["fps"]),
                          width=int(d["width"]), height=int(d["height"])))
    (OUT / "index.json").write_text(json.dumps(index, indent=1))
    print(f"{len(index)} videos -> {OUT}")


if __name__ == "__main__":
    main()
