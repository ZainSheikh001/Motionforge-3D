"""
Selectively extract only the needed exercise classes from the Kaggle Gym Exercise
Dataset zip, skipping every other class. Avoids PowerShell 5.1's old .NET Framework
zip reader, which has known ZIP64 bugs on archives this large (69k+ entries, 18GB).
"""
import zipfile
import os

ZIP_PATH = r"D:\MotionForge-3D\ml-pipeline\data\archive.zip"
DEST_ROOT = r"D:\MotionForge-3D\ml-pipeline\data\extracted"

WANTED_CLASSES = {
    "squat", "push-up", "deadlift", "shoulder press", "hammer curl",
    "lateral raise", "barbell biceps curl", "plank", "tricep dips",
    "romanian deadlift", "leg raises", "hip thrust",
}

def main():
    os.makedirs(DEST_ROOT, exist_ok=True)
    with zipfile.ZipFile(ZIP_PATH, "r") as zf:
        names = zf.namelist()
        print(f"Total entries in zip: {len(names)}")

        matched = [
            n for n in names
            if not n.endswith("/")
            and len(n.split("/")) >= 2
            and n.split("/")[1] in WANTED_CLASSES
        ]
        print(f"Matching files to extract: {len(matched)}")

        failed = []
        skipped_existing = 0
        for i, name in enumerate(matched, 1):
            dest_path = os.path.join(DEST_ROOT, name.replace("/", os.sep))
            if os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
                skipped_existing += 1
                continue
            try:
                zf.extract(name, DEST_ROOT)
            except Exception as e:
                failed.append((name, str(e)))
                print(f"  SKIPPED (corrupt in archive): {name} -> {e}")
            if i % 2000 == 0:
                print(f"  processed {i}/{len(matched)} (resumed {skipped_existing} already done)")

    print(f"Done. Resumed/skipped-already-present: {skipped_existing}. Failed: {len(failed)}")
    if failed:
        print("Files that could not be extracted (corrupt in source archive):")
        for name, err in failed:
            print(f"  - {name}: {err}")

if __name__ == "__main__":
    main()
