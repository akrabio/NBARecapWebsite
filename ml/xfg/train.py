"""Fit the xFG baseline and LightGBM model (docs/xfg-model-plan.md §6).

    ml/.venv/bin/python ml/xfg/train.py

Reads ml/data/shots-{season}.csv (scripts/xfg/export-shots.mjs). Writes to
ml/xfg/artifacts/:
  model.txt           LightGBM refit on train + validation (the shipped model)
  meta.json           features, type ids, params, heave rate, validation results
  baseline.json       logistic baseline coefficients
  predictions.csv     validation (from the train-only model) and test predictions
                      for evaluate.py; test is scored here and looked at only there.
"""

from __future__ import annotations

import itertools
import time

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss
from sklearn.preprocessing import StandardScaler

from common import (
    ARTIFACTS,
    TEST_SEASON,
    TRAIN_SEASONS,
    feature_names,
    load,
    matrix,
    split,
    top_type_ids,
    write_json,
)

SEED = 7
LEARNING_RATE = 0.05
MAX_ROUNDS = 3000
EARLY_STOP = 100
GRID = {"num_leaves": [7, 15, 31], "min_data_in_leaf": [100, 400], "feature_fraction": [0.7, 1.0]}
CALIBRATION_TOLERANCE = 0.015  # max decile gap on validation before a calibration layer is added

BASELINE_FEATURES = ["dist", "dist2", "isThree", "zone_rim", "zone_paint", "zone_mid", "zone_corner3"]


def baseline_matrix(df: pd.DataFrame) -> np.ndarray:
    d = df.assign(dist2=df["dist"] ** 2)
    return d[BASELINE_FEATURES].to_numpy(dtype=np.float64)


def decile_gap(y: np.ndarray, p: np.ndarray) -> float:
    order = np.argsort(p)
    return max(abs(y[i].mean() - p[i].mean()) for i in np.array_split(order, 10))


def lgb_params(**grid) -> dict:
    return {
        "objective": "binary",
        "learning_rate": LEARNING_RATE,
        "seed": SEED,
        "deterministic": True,
        "force_row_wise": True,
        "num_threads": 4,
        "verbosity": -1,
        # Numeric splits only, no missing-value handling: the JS evaluator does `x <= t`.
        "use_missing": False,
        "zero_as_missing": False,
        **grid,
    }


def main() -> None:
    t0 = time.time()
    df, feature_version, base = load(TRAIN_SEASONS + [TEST_SEASON])
    sets = split(df)
    for name, s in sets.items():
        print(f"{name}: {len(s):,} shots, {s['eventId'].nunique():,} games, FG% {s['made'].mean():.4f}")

    type_ids = top_type_ids(sets["train"])
    features = feature_names(base, type_ids)
    X = {k: matrix(v, features, type_ids) for k, v in sets.items()}
    y = {k: v["made"].to_numpy() for k, v in sets.items()}

    # Heaves: a constant, the make rate over train + validation seasons.
    hv = df[(df["heave"] == 1) & df["season"].isin(TRAIN_SEASONS)]
    heave_xfg = float(hv["made"].mean())
    print(f"heaves: {len(hv):,}, make rate {heave_xfg:.4f}")

    # ---- Baseline: logistic on distance and zone ----------------------------
    scaler = StandardScaler().fit(baseline_matrix(sets["train"]))
    logit = LogisticRegression(max_iter=1000).fit(scaler.transform(baseline_matrix(sets["train"])), y["train"])
    base_val = logit.predict_proba(scaler.transform(baseline_matrix(sets["val"])))[:, 1]
    print(f"baseline val logloss {log_loss(y['val'], base_val):.5f}")

    # ---- LightGBM grid, early stopping on validation -------------------------
    dtrain = lgb.Dataset(X["train"], y["train"], feature_name=features, free_raw_data=False)
    dval = lgb.Dataset(X["val"], y["val"], reference=dtrain)
    results = []
    for values in itertools.product(*GRID.values()):
        grid = dict(zip(GRID.keys(), values))
        booster = lgb.train(
            lgb_params(**grid),
            dtrain,
            num_boost_round=MAX_ROUNDS,
            valid_sets=[dval],
            callbacks=[lgb.early_stopping(EARLY_STOP, verbose=False)],
        )
        p = booster.predict(X["val"], num_iteration=booster.best_iteration)
        results.append({**grid, "rounds": booster.best_iteration, "logloss": log_loss(y["val"], p), "brier": brier_score_loss(y["val"], p), "booster": booster})
        print(f"  {grid} rounds {booster.best_iteration:4d} val logloss {results[-1]['logloss']:.5f}")
    best = min(results, key=lambda r: r["logloss"])
    grid = {k: best[k] for k in GRID}
    print(f"best: {grid}, {best['rounds']} rounds, val logloss {best['logloss']:.5f}")

    # Calibration of the train-only model on validation.
    p_val = best["booster"].predict(X["val"], num_iteration=best["rounds"])
    gap = decile_gap(y["val"], p_val)
    calibration = None
    if gap > CALIBRATION_TOLERANCE:
        iso = IsotonicRegression(out_of_bounds="clip", y_min=1e-4, y_max=1 - 1e-4).fit(p_val, y["val"])
        calibration = {"x": iso.X_thresholds_.tolist(), "y": iso.y_thresholds_.tolist()}
        print(f"validation decile gap {gap:.4f} > {CALIBRATION_TOLERANCE}: isotonic layer with {len(calibration['x'])} knots")
    else:
        print(f"validation decile gap {gap:.4f}: no calibration layer")

    # ---- Refit on train + validation with the tuned settings ----------------
    X_all = np.vstack([X["train"], X["val"]])
    y_all = np.concatenate([y["train"], y["val"]])
    final = lgb.train(lgb_params(**grid), lgb.Dataset(X_all, y_all, feature_name=features), num_boost_round=best["rounds"])
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    final.save_model(str(ARTIFACTS / "model.txt"))

    # Baseline refit the same way, for evaluate.py.
    scaler = StandardScaler().fit(np.vstack([baseline_matrix(sets["train"]), baseline_matrix(sets["val"])]))
    logit = LogisticRegression(max_iter=1000).fit(scaler.transform(np.vstack([baseline_matrix(sets["train"]), baseline_matrix(sets["val"])])), y_all)
    write_json(
        ARTIFACTS / "baseline.json",
        {"features": BASELINE_FEATURES, "mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist(), "coef": logit.coef_[0].tolist(), "intercept": float(logit.intercept_[0])},
    )

    # ---- Predictions for evaluate.py ----------------------------------------
    def calibrate(p: np.ndarray) -> np.ndarray:
        return p if calibration is None else np.interp(p, calibration["x"], calibration["y"])

    test_raw = final.predict(X["test"])
    frames = []
    for name, p_model, p_base in [
        ("val", calibrate(p_val), base_val),
        ("test", calibrate(test_raw), logit.predict_proba(scaler.transform(baseline_matrix(sets["test"])))[:, 1]),
    ]:
        s = sets[name]
        frames.append(s[["eventId", "sourcePlayId", "season", "seasonType", "date", "shooterId", "teamId", "made", "value", "typeId", "dist", "x", "y"]
                        + [c for c in s.columns if c.startswith(("zone_", "fam_"))]].assign(split=name, xfg=p_model, baseline=p_base))
    # Heaves in the test season, scored as the constant, for game-level totals.
    test_heaves = df[(df["heave"] == 1) & (df["season"] == TEST_SEASON)]
    frames.append(test_heaves[["eventId", "sourcePlayId", "season", "seasonType", "date", "shooterId", "teamId", "made", "value", "typeId", "dist", "x", "y"]].assign(split="test_heave", xfg=heave_xfg, baseline=heave_xfg))
    pd.concat(frames, ignore_index=True).to_csv(ARTIFACTS / "predictions.csv", index=False)

    write_json(
        ARTIFACTS / "meta.json",
        {
            "featureVersion": feature_version,
            "features": features,
            "typeIds": type_ids,
            "heaveXfg": heave_xfg,
            "trainFg": float(y_all.mean()),
            "seasons": TRAIN_SEASONS,
            "testSeason": TEST_SEASON,
            "params": {**grid, "learning_rate": LEARNING_RATE, "rounds": best["rounds"]},
            "calibration": calibration,
            "validation": {"logloss": best["logloss"], "brier": best["brier"], "deciles_max_gap": gap, "n": int(len(y["val"])), "baseline_logloss": log_loss(y["val"], base_val)},
            "grid": [{k: r[k] for k in [*GRID, "rounds", "logloss", "brier"]} for r in results],
            "counts": {k: int(len(v)) for k, v in sets.items()} | {"heaves": int(len(hv))},
        },
    )
    print(f"wrote {ARTIFACTS} in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
