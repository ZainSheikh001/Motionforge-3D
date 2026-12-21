# Retired classifier models and image-dataset scripts

Kept for reference only — nothing in the app or the pipeline uses these any more.

They were retired on 2026-10-12 when the two-model setup was replaced by one exercise classifier
(`ml-pipeline/fitness7/train_classifier_unified.py` → `motionforge-frontend/src/utils/exerciseClassifierModel.json`)
with one data source per class. Squat, curl and push-up now come from the Multi-View Raw Video
Dataset of Seven Fitness Exercises only. The image dataset is used only for deadlift and hip thrust
(Kaggle frame sequences, via `fitness7/extract_kaggle.py`), because that video dataset has neither.

| File | What it was | Why retired |
|---|---|---|
| `exerciseClassifierModel_image6.json` | 6-class Random Forest (squat, deadlift, curl, hip thrust, plank, leg raises) on Kaggle image frames | Image squat/curl conflicted with the video-derived rules. It labelled real squat videos correctly on only 67–73% of in-rep frames, curl side views on 61%. It had non-selectable classes (plank, leg raises → "this looks like Leg Raises"). |
| `exerciseClassifierModelExtended_image6+video3.json` | the 6 image classes + push-up / side bend / row from video | Mixed image and video data. Replaced by the unified model. |
| `train_classifier.py`, `export_classifier.py` | trained and exported the 6-class image model | image squat/curl rows |
| `extract_angles.py`, `test_one_image.py` | static-image MediaPipe extraction → `data/train_angles.csv` / `test_angles.csv` | no longer a training source |
| `train_classifier7.py` | trained the extended model | mixed sources |

`ml-pipeline/extract_classes.py` stays outside the archive: it unpacks the Kaggle deadlift / hip-thrust frame sequences.
