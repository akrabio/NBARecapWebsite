"""Export the trained model to lib/xfg/model.json (docs/xfg-model-plan.md §8).

    ml/.venv/bin/python ml/xfg/export.py [--version 2026-12-xfg-1]

Each tree becomes parallel arrays: f (feature index, -1 for a leaf),
t (threshold), l / r (child indices), v (leaf value). Prediction is
sigmoid(baseScore + sum of leaves), then the optional calibration lookup.
Also writes tests/fixtures/xfg/golden.json: test-set rows with LightGBM's own
predictions, which tests/xfg-score.test.js must reproduce within 1e-9.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score

from common import ARTIFACTS, ROOT, TEST_SEASON, load, matrix, split

MODEL_JSON = ROOT / "lib" / "xfg" / "model.json"
GOLDEN = ROOT / "tests" / "fixtures" / "xfg" / "golden.json"
GOLDEN_ROWS = 1000
MAX_BYTES = 800_000  # server-side only; plan target was 300 KB


def flatten(tree: dict, n_features: int) -> dict:
    f, t, left, right, v = [], [], [], [], []

    def visit(node: dict) -> int:
        i = len(f)
        f.append(-1)
        t.append(0.0)
        left.append(-1)
        right.append(-1)
        v.append(0.0)
        if "leaf_value" in node:
            v[i] = float(node["leaf_value"])
            return i
        assert node["decision_type"] == "<=", node["decision_type"]
        assert node["missing_type"] == "None", f"missing_type {node['missing_type']}: missing values must not occur"
        assert 0 <= node["split_feature"] < n_features
        f[i] = int(node["split_feature"])
        t[i] = float(node["threshold"])
        left[i] = visit(node["left_child"])
        right[i] = visit(node["right_child"])
        return i

    visit(tree["tree_structure"])
    return {"f": f, "t": t, "l": left, "r": right, "v": v}


def predict_flat(trees: list[dict], X: np.ndarray, base: float) -> np.ndarray:
    out = np.full(len(X), base)
    for tr in trees:
        for k, row in enumerate(X):
            i = 0
            while tr["f"][i] != -1:
                i = tr["l"][i] if row[tr["f"][i]] <= tr["t"][i] else tr["r"][i]
            out[k] += tr["v"][i]
    return 1 / (1 + np.exp(-out))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default=f"{dt.date.today():%Y-%m}-xfg-1")
    args = ap.parse_args()

    meta = json.loads((ARTIFACTS / "meta.json").read_text())
    booster = lgb.Booster(model_file=str(ARTIFACTS / "model.txt"))
    dump = booster.dump_model()
    features = meta["features"]
    assert dump["feature_names"] == features, "model and meta feature lists differ"
    assert dump["objective"].startswith("binary"), dump["objective"]
    trees = [flatten(t, len(features)) for t in dump["tree_info"]]

    # Test rows, rebuilt from the CSV exactly as train.py did.
    df, feature_version, base = load([TEST_SEASON])
    assert feature_version == meta["featureVersion"], "CSV feature version differs from the model's"
    test = split(df)["test"]
    X = matrix(test, features, meta["typeIds"])
    y = test["made"].to_numpy()
    p_lgb = booster.predict(X)
    p_flat = predict_flat(trees, X[:2000], 0.0)
    assert np.abs(p_flat - p_lgb[:2000]).max() < 1e-12, "flattened trees disagree with LightGBM"

    cal = meta["calibration"]
    p = p_lgb if cal is None else np.interp(p_lgb, cal["x"], cal["y"])
    model = {
        "version": args.version,
        "featureVersion": meta["featureVersion"],
        "trainedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "seasons": meta["seasons"],
        "features": features,
        "typeIds": meta["typeIds"],
        "heaveXfg": round(meta["heaveXfg"], 4),
        "baseScore": 0.0,  # LightGBM folds the initial score into the first tree
        "trees": trees,
        "calibration": cal,
        "metrics": {"test": {"season": TEST_SEASON, "logloss": log_loss(y, p), "brier": brier_score_loss(y, p), "auc": roc_auc_score(y, p), "n": int(len(y))}},
    }
    text = json.dumps(model, separators=(",", ":"))
    assert len(text) <= MAX_BYTES, f"model.json is {len(text):,} bytes (target {MAX_BYTES:,})"
    MODEL_JSON.write_text(text + "\n")

    # Golden rows: base features + typeId, and LightGBM's raw and final predictions.
    rng = np.random.default_rng(7)
    idx = np.sort(rng.choice(len(test), size=min(GOLDEN_ROWS, len(test)), replace=False))
    cols = ["typeId"] + base
    rows = test.iloc[idx][cols]
    golden = {
        "modelVersion": model["version"],
        "columns": cols,
        "rows": [[r[0]] + [float(v) for v in r[1:]] for r in rows.itertuples(index=False)],
        "raw": p_lgb[idx].tolist(),
        "xfg": p[idx].tolist(),
    }
    GOLDEN.parent.mkdir(parents=True, exist_ok=True)
    GOLDEN.write_text(json.dumps(golden, separators=(",", ":")) + "\n")
    print(f"wrote {MODEL_JSON} ({len(text):,} bytes, {len(trees)} trees) and {GOLDEN} ({len(idx)} rows)")


if __name__ == "__main__":
    pd.options.mode.copy_on_write = True
    main()
