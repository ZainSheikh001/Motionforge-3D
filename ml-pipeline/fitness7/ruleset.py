"""Evaluate a combined rule set per rep: thresholds from TRAIN-subject good reps at a
target per-rule false-alarm rate, evaluated on held-out TEST subjects."""
import sys, json, pandas as pd
ex = sys.argv[1]; rules = json.loads(sys.argv[2]); fp = float(sys.argv[3]) if len(sys.argv) > 3 else 0.03
r = pd.read_csv(f"reps_{ex}.csv")
subs = sorted(r.subject.unique()); test = set(subs[::4])
tr, te = r[~r.subject.isin(test)], r[r.subject.isin(test)]
g = tr[tr.quality == "good"]
flags = pd.DataFrame(index=r.index)
for name, (col, d) in rules.items():
    t = g[col].quantile(1 - fp) if d == "hi" else g[col].quantile(fp)
    flags[name] = r[col] > t if d == "hi" else r[col] < t
    print(f"{name:12s} {col:30s} {d} {t:8.3f}  test good={flags.loc[te.index, name][te.quality=='good'].mean():.3f} bad={flags.loc[te.index, name][te.quality=='bad'].mean():.3f}")
anyf = flags.any(axis=1)
for nm, d in [("train", tr), ("TEST", te)]:
    a = anyf[d.index]
    v = d.assign(f=a).groupby("id").agg(f=("f", "mean"), q=("quality", "first"))
    print(f"{nm}: reps flagged good={a[d.quality=='good'].mean():.3f} bad={a[d.quality=='bad'].mean():.3f} | "
          f"videos with >=25% reps flagged good={(v[v.q=='good'].f>=.25).mean():.3f} bad={(v[v.q=='bad'].f>=.25).mean():.3f}")
