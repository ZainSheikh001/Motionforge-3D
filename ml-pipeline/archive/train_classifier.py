"""
Train and evaluate exercise classifiers on the extracted joint-angle dataset.
Compares a Random Forest (accuracy benchmark) against Logistic Regression
(much simpler to port into JavaScript with zero extra tooling) so we can make
an informed call on which one actually ships in the app.
"""
import json
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
import joblib

FEATURES = [
    "leftKneeAngle", "rightKneeAngle", "avgKneeAngle",
    "leftHipAngle", "rightHipAngle", "avgHipAngle",
    "leftElbowAngle", "rightElbowAngle", "avgElbowAngle",
    "leftShoulderAbductionAngle", "rightShoulderAbductionAngle", "avgShoulderAbductionAngle",
    "leftShoulderElevationAngle", "rightShoulderElevationAngle", "avgShoulderElevationAngle",
    "spineAngle", "shoulderTilt", "trunkForwardLeanDeg", "hipShoulderLateralDeg",
]

DATA_DIR = r"D:\MotionForge-3D\ml-pipeline\data"

train_df = pd.read_csv(f"{DATA_DIR}\\train_angles.csv")
test_df = pd.read_csv(f"{DATA_DIR}\\test_angles.csv")

# Deadlift and Romanian Deadlift are mechanically near-identical (RDL is a deadlift
# variant) and were confusing each other constantly. No amount of better data fixes
# that with joint angles alone, and the distinction isn't meaningful for mismatch
# detection anyway (both are hip-hinge movements) — merge them.
MERGE_LABELS = {"romanian deadlift": "deadlift"}
train_df["label"] = train_df["label"].replace(MERGE_LABELS)
test_df["label"] = test_df["label"].replace(MERGE_LABELS)

# Phase-filter the 5 classes that were getting swamped by ambiguous resting-frame
# data. Thresholds are the midpoint between each exercise's known open (resting) and
# closed (active) target angles from exerciseDefinitions.js, so only frames clearly
# past the halfway point into the movement are kept — cuts out the "arms relaxed at
# sides" frames that look nearly identical across several of these exercises.
PHASE_FILTERS = {
    "push-up":        ("avgElbowAngle", "lt", 125),
    "shoulder press": ("avgElbowAngle", "lt", 124),
    "hammer curl":    ("avgElbowAngle", "lt", 108),
    "lateral raise":  ("avgShoulderAbductionAngle", "gt", 49),
    "tricep dips":    ("avgElbowAngle", "lt", 125),
}

def apply_phase_filter(df):
    keep_mask = pd.Series(True, index=df.index)
    for label, (col, op, threshold) in PHASE_FILTERS.items():
        is_this_class = df["label"] == label
        if op == "lt":
            passes = df[col] < threshold
        else:
            passes = df[col] > threshold
        # Drop rows of this class that fail its filter; rows isn't this class are untouched.
        keep_mask &= ~is_this_class | (is_this_class & passes & df[col].notna())
    return df[keep_mask]

APPLY_PHASE_FILTER = False  # toggled off to isolate whether merge-alone helps
if APPLY_PHASE_FILTER:
    train_df = apply_phase_filter(train_df)
print(f"After merge (filter={'ON' if APPLY_PHASE_FILTER else 'OFF'}): {len(train_df)} training rows remain")
print(train_df["label"].value_counts())

X_train_raw = train_df[FEATURES]
y_train = train_df["label"]
X_test_raw = test_df[FEATURES]
y_test = test_df["label"]

labels = sorted(y_train.unique())

imputer = SimpleImputer(strategy="median")
X_train = imputer.fit_transform(X_train_raw)
X_test = imputer.transform(X_test_raw)

print("=" * 60)
print("RANDOM FOREST (accuracy benchmark)")
print("=" * 60)
rf = RandomForestClassifier(
    n_estimators=200, max_depth=12, class_weight="balanced",
    random_state=42, n_jobs=-1,
)
rf.fit(X_train, y_train)
rf_pred = rf.predict(X_test)
rf_acc = accuracy_score(y_test, rf_pred)
print(f"Test accuracy: {rf_acc:.4f}")
print(classification_report(y_test, rf_pred, zero_division=0))

print("=" * 60)
print("LOGISTIC REGRESSION (simple, trivially exportable to JS)")
print("=" * 60)
scaler = StandardScaler()
X_train_s = scaler.fit_transform(X_train)
X_test_s = scaler.transform(X_test)

lr = LogisticRegression(max_iter=3000, class_weight="balanced")
lr.fit(X_train_s, y_train)
lr_pred = lr.predict(X_test_s)
lr_acc = accuracy_score(y_test, lr_pred)
print(f"Test accuracy: {lr_acc:.4f}")
print(classification_report(y_test, lr_pred, zero_division=0))

print("=" * 60)
print(f"SUMMARY: Random Forest={rf_acc:.4f}  Logistic Regression={lr_acc:.4f}")
print("=" * 60)

print("\nRandom Forest confusion matrix")
print("labels order:", labels)
print(confusion_matrix(y_test, rf_pred, labels=labels))

print("\nLogistic Regression confusion matrix")
print(confusion_matrix(y_test, lr_pred, labels=labels))

# Persist everything needed to export either model later, and for re-use without retraining.
joblib.dump(rf, f"{DATA_DIR}\\model_rf.joblib")
joblib.dump(lr, f"{DATA_DIR}\\model_lr.joblib")
joblib.dump(imputer, f"{DATA_DIR}\\imputer.joblib")
joblib.dump(scaler, f"{DATA_DIR}\\scaler.joblib")

with open(f"{DATA_DIR}\\feature_medians.json", "w") as f:
    json.dump(dict(zip(FEATURES, imputer.statistics_.tolist())), f, indent=2)

print("\nSaved models (model_rf.joblib, model_lr.joblib), imputer, scaler, and feature_medians.json")
