# Training the food detector on Kaggle (Stage B)

**For:** anyone on the team running the Phase 3 training. **Time:** about 20 min of setup, then
about 30–40 min of GPU time that runs by itself.

**What it does:** fine-tunes the food detector on our Roboflow "Pakistan Foods" data, starting from
the Stage A checkpoint trained on Colab (epoch 14 of 25). It then evaluates the result and exports it
for the browser.

**Rules:**
- Everything you upload stays **private**. Some of the training data is research-only.
- Don't change anything in the notebook except the `FINISH_STAGE_A` line (step 6).

## 1. Kaggle account and phone verification (once)

1. Go to **kaggle.com** and choose **Register**. Signing in with Google is fine.
2. Click your profile picture (top right) → **Settings**.
3. Under **Phone verification**, enter your mobile number and type in the SMS code.
   - Without this, Kaggle won't give you a GPU or internet access in notebooks.

## 2. Collect the 4 files on your computer

| File | Where to get it |
|---|---|
| `roboflow_yolo.zip` (73 MB) | `D:\MotionForge-3D\ml-pipeline\food\kaggle_upload\` |
| `phase3_kaggle.ipynb` | the same folder |
| `best.pt` (19 MB) | Google Drive → `motionforge_food/phase3/outputs/stageA/run/weights/` → right-click → Download |
| `last.pt` (19 MB) | the same Drive folder |

**Rename** the two Drive files before uploading:
- `best.pt` → **`stageA_best.pt`**
- `last.pt` → **`stageA_last.pt`**

Keep the originals on Google Drive as a backup. Don't delete them.

## 3. Create the private dataset

1. On kaggle.com, click **+ Create** (top left) → **New Dataset**.
2. Drag in **`roboflow_yolo.zip`**, **`stageA_best.pt`** and **`stageA_last.pt`**.
   - Not the notebook.
   - Kaggle may unpack the zip; that's fine, the notebook handles both.
3. **Title:** `motionforge-phase3`.
4. Check that the visibility is **Private**. It is the default; don't switch it to Public.
5. Click **Create**. Wait until it shows the files (usually 1–3 minutes).

## 4. Import the notebook

1. Click **+ Create** → **New Notebook**.
2. Menu **File → Import Notebook** → choose **`phase3_kaggle.ipynb`** → **Import**.
3. Check that the notebook itself is **Private**: the **Share** button, top right, should say Private.

## 5. Attach the data and turn on the GPU

In the right-hand panel (if it's hidden, click the small arrow at the right edge):

1. **Input → + Add Input** → **Your Work → Datasets** → `motionforge-phase3` → click **+**.
2. **Session options**:
   - **Accelerator:** **GPU T4 x2**. The notebook uses one T4, the same GPU type as the Colab run. Don't pick P100.
   - **Internet:** **On**. The notebook installs Ultralytics 8.3.40.
   - **Persistence:** leave as it is.

## 6. (Optional) Finish Stage A as well

- **Default (recommended):** leave `FINISH_STAGE_A = False` in cell "1. Setup". Stage B then runs
  from the epoch-14 checkpoint: **about 30–40 minutes.**
- **Only if you have GPU hours to spare:** set it to `True`. The run then:
  - downloads FoodSeg103 and UECFoodPix again (about 15 min);
  - trains Stage A epochs 15–25 (about 85 min);
  - trains a second Stage B from it (about 25 min);
  - keeps whichever Stage B scores better on the **Roboflow validation set**.

  That's **about 2.5 hours in total.**

## 7. Run it in the background

1. Click **Save Version** (top right).
2. Choose **Save & Run All (Commit)** → **Save**.
3. You can now close the browser; it runs on Kaggle's servers.
4. To watch it, open the notebook → **Versions** (or the bell icon / "View active events") → click
   the running version → **Logs**.
5. A good run prints lines like `stageB done`, `stageB roboflow_val {...}`, `stageB desi_test {...}`
   and finally `== run end`.

**If it fails:** open the version's **Logs**, copy the last 30 lines and send them to us. Don't
change the notebook yourself.

## 8. Download the outputs

1. Open the finished version → **Output** tab → **Download All** (a zip of `outputs/`).
2. Unzip it into:
   **`D:\MotionForge-3D\ml-pipeline\food\data\processed\phase3\outputs\stageB_kaggle\`**
   - You should see `metrics_phase3.json`, `run_log.txt`, `food_detector_yolov8n_seg.onnx`,
     `food_detector_yolov8n_seg.pt` and the folders `stageB/` and `eval_stageB/`.
3. Also put the two Drive checkpoints (original names `best.pt`, `last.pt`) and, if it exists, Drive's
   `outputs/stageA/run/results.csv` into:
   **`D:\MotionForge-3D\ml-pipeline\food\data\processed\phase3\outputs\stageA_colab\`**

Then tell us. The evaluation report and browser timing are done locally from these files.

## GPU quota

- Kaggle gives about **30 GPU hours per week**. The remaining balance is shown in the right-hand panel
  and under **Settings**.
- A commit run can last up to 12 hours. This run needs well under 1 hour, or about 2.5 hours with
  `FINISH_STAGE_A = True`.

## Where each stage ran (for the report)

| Stage | Platform | GPU |
|---|---|---|
| A, epochs 1–15 (checkpoint = epoch 14) | Google Colab (free) | Tesla T4 |
| B (and A 15–25, if run) | Kaggle | recorded automatically in `metrics_phase3.json` → `platform.gpu` |
