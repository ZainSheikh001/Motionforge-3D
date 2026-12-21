"""
Train a compact, JS-exportable Random Forest on just the 6 validated classes, then
serialize its tree structure to JSON for a small hand-written JS interpreter (no
third-party code-gen tool, no runtime ML library needed in the browser).
"""
import json
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, classification_report

FEATURES = [
    "leftKneeAngle", "rightKneeAngle", "avgKneeAngle",
    "leftHipAngle", "rightHipAngle", "avgHipAngle",
    "leftElbowAngle", "rightElbowAngle", "avgElbowAngle",
    "leftShoulderAbductionAngle", "rightShoulderAbductionAngle", "avgShoulderAbductionAngle",
    "leftShoulderElevationAngle", "rightShoulderElevationAngle", "avgShoulderElevationAngle",
    "spineAngle", "shoulderTilt", "trunkForwardLeanDeg", "hipShoulderLateralDeg",
]

# The app-facing exercise type each trusted Kaggle class maps to. Barbell and dumbbell
# bicep curls are the same movement pattern in joint-angle space (equipment doesn't
# show up in body angles), and deadlift already absorbed romanian deadlift earlier.
TRUSTED_CLASSES = {
    "squat": "squat",
    "hip thrust": "hip_thrust",
    "barbell biceps curl": "dumbbell_bicep_curl",
    "deadlift": "deadlift",
    "plank": "plank",
    "leg raises": "leg_raises",
}

DATA_DIR = r"D:\MotionForge-3D\ml-pipeline\data"

train_df = pd.read_csv(f"{DATA_DIR}\\train_angles.csv")
test_df = pd.read_csv(f"{DATA_DIR}\\test_angles.csv")
train_df["label"] = train_df["label"].replace({"romanian deadlift": "deadlift"})
test_df["label"] = test_df["label"].replace({"romanian deadlift": "deadlift"})

train_df = train_df[train_df["label"].isin(TRUSTED_CLASSES)].copy()
test_df = test_df[test_df["label"].isin(TRUSTED_CLASSES)].copy()
train_df["app_label"] = train_df["label"].map(TRUSTED_CLASSES)
test_df["app_label"] = test_df["label"].map(TRUSTED_CLASSES)

X_train_raw = train_df[FEATURES]
y_train = train_df["app_label"]
X_test_raw = test_df[FEATURES]
y_test = test_df["app_label"]

imputer = SimpleImputer(strategy="median")
X_train = imputer.fit_transform(X_train_raw)
X_test = imputer.transform(X_test_raw)

# Smaller than the benchmark model (50 trees, depth 8 vs 200/12) — this is the version
# that actually ships in the browser, so size/speed matter; fewer classes to separate
# means less capacity is needed to do it well.
clf = RandomForestClassifier(
    n_estimators=50, max_depth=8, class_weight="balanced",
    random_state=42, n_jobs=-1,
)
clf.fit(X_train, y_train)
pred = clf.predict(X_test)
acc = accuracy_score(y_test, pred)
print(f"Compact 6-class model test accuracy: {acc:.4f}")
print(classification_report(y_test, pred, zero_division=0))

classes = list(clf.classes_)  # app_label strings, alphabetical order sklearn uses internally


def serialize_tree(tree, node_id=0):
    """Walk an sklearn tree into a compact nested dict. Leaf nodes carry a class-vote
    array (not just the argmax) so the JS side can average soft votes across trees."""
    feature = tree.feature[node_id]
    if feature == -2:  # leaf
        votes = tree.value[node_id][0]  # per-class sample counts at this leaf
        return {"leaf": True, "votes": [round(v, 3) for v in votes]}
    return {
        "leaf": False,
        "f": int(feature),
        "t": round(float(tree.threshold[node_id]), 3),
        "l": serialize_tree(tree, tree.children_left[node_id]),
        "r": serialize_tree(tree, tree.children_right[node_id]),
    }


model_json = {
    "features": FEATURES,
    "classes": classes,
    "medians": {f: round(float(m), 2) for f, m in zip(FEATURES, imputer.statistics_)},
    "trees": [serialize_tree(est.tree_) for est in clf.estimators_],
}

out_path = r"D:\MotionForge-3D\motionforge-frontend\src\utils\exerciseClassifierModel.json"
with open(out_path, "w") as f:
    json.dump(model_json, f)

import os
size_kb = os.path.getsize(out_path) / 1024
print(f"\nExported model to {out_path} ({size_kb:.1f} KB)")
print(f"Classes (in model order): {classes}")
