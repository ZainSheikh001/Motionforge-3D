"""Upper bound on how separable good vs bad reps/videos are with all per-rep features
(subject-grouped CV, so no person appears in both train and test)."""
import sys, numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import GroupKFold
from sklearn.metrics import roc_auc_score, accuracy_score
ex = sys.argv[1]
r = pd.read_csv(f"reps_{ex}.csv")
X = r[[c for c in r.columns if "@" in c]]; y = (r.quality == "bad").astype(int); g = r.subject
p = np.zeros(len(r))
for tr, te in GroupKFold(5).split(X, y, g):
    m = HistGradientBoostingClassifier(max_depth=3, max_iter=200, learning_rate=0.05).fit(X.iloc[tr], y.iloc[tr])
    p[te] = m.predict_proba(X.iloc[te])[:, 1]
print(f"{ex} rep-level AUC={roc_auc_score(y, p):.3f}")
v = r.assign(p=p).groupby("id").agg(p=("p", "mean"), q=("quality", "first"), view=("view", "first"))
vy = (v.q == "bad").astype(int)
print(f"video-level AUC={roc_auc_score(vy, v.p):.3f}  acc@0.5={accuracy_score(vy, v.p > 0.5):.3f}")
for vw in v.view.unique():
    m = v.view == vw
    print(f"  {vw}: video AUC={roc_auc_score(vy[m], v.p[m]):.3f}")
