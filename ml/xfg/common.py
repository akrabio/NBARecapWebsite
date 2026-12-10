"""Shared loading and feature handling for the xFG scripts (docs/xfg-model-plan.md §6).

The feature columns come from the CSV written by scripts/xfg/export-shots.mjs,
which uses lib/xfg/features.js. Python never computes features itself: it only
adds the type one-hots, with the same rule as vectorize() in features.js.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "ml" / "data"
ARTIFACTS = ROOT / "ml" / "xfg" / "artifacts"

TRAIN_SEASONS = ["2023-24", "2024-25", "2025-26"]
TEST_SEASON = "2026-27"
VALIDATION_FROM = "2026-02-01"  # 2025-26 games on/after this date are validation
N_TYPE_IDS = 25
# Type 282 ("Heave Jump Shot") is only ever a miss: never a feature.
EXCLUDED_TYPE_IDS = {"282"}

ID_COLUMNS = ["eventId", "sourcePlayId", "season", "seasonType", "date", "shooterId", "teamId"]
LABEL_COLUMNS = ["made", "value", "heave"]
FORBIDDEN = {"made", "assisted", "blocked", "scoreValue", "scoringPlay", "points", "andOne", "heave", "value"}


def read_shots(season: str) -> tuple[pd.DataFrame, int, list[str]]:
    """One season's CSV, its feature version, and its base feature columns."""
    path = DATA / f"shots-{season}.csv"
    with path.open() as f:
        header = f.readline()
    m = re.search(r"featureVersion=(\d+)", header)
    if not m:
        raise SystemExit(f"{path}: missing featureVersion header")
    df = pd.read_csv(path, comment=None, skiprows=1, dtype={c: str for c in ID_COLUMNS + ["typeId"]})
    cols = list(df.columns)
    base = cols[cols.index("typeId") + 1 :]
    leaked = FORBIDDEN.intersection(base)
    if leaked:
        raise SystemExit(f"{path}: result columns among features: {sorted(leaked)}")
    return df, int(m.group(1)), base


def load(seasons: list[str]) -> tuple[pd.DataFrame, int, list[str]]:
    frames, versions, bases = [], set(), []
    for s in seasons:
        df, v, base = read_shots(s)
        frames.append(df)
        versions.add(v)
        bases.append(base)
    if len(versions) != 1:
        raise SystemExit(f"CSV feature versions differ: {versions}; re-export all seasons")
    if any(b != bases[0] for b in bases):
        raise SystemExit("CSV feature columns differ between seasons; re-export all seasons")
    return pd.concat(frames, ignore_index=True), versions.pop(), bases[0]


def top_type_ids(df: pd.DataFrame, n: int = N_TYPE_IDS) -> list[str]:
    counts = df.loc[~df["typeId"].isin(EXCLUDED_TYPE_IDS), "typeId"].value_counts()
    return [str(t) for t in counts.index[:n]]


def feature_names(base: list[str], type_ids: list[str]) -> list[str]:
    return base + [f"type_{t}" for t in type_ids] + ["type_other"]


def matrix(df: pd.DataFrame, features: list[str], type_ids: list[str]) -> np.ndarray:
    """Model input in `features` order; mirrors vectorize() in lib/xfg/features.js."""
    known = set(type_ids)
    out = np.empty((len(df), len(features)), dtype=np.float64)
    tid = df["typeId"].astype(str).to_numpy()
    for j, name in enumerate(features):
        if name == "type_other":
            out[:, j] = ~np.isin(tid, list(known))
        elif name.startswith("type_"):
            out[:, j] = tid == name[5:]
        else:
            out[:, j] = df[name].to_numpy(dtype=np.float64)
    if not np.isfinite(out).all():
        raise SystemExit("non-finite feature values")
    return out


def split(df: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """By game and date, never by shot. Heaves are excluded (scored as a constant)."""
    shots = df[df["heave"] == 0]
    train_seasons = shots["season"].isin(TRAIN_SEASONS)
    val = train_seasons & (shots["season"] == TRAIN_SEASONS[-1]) & (shots["date"] >= VALIDATION_FROM)
    return {
        "train": shots[train_seasons & ~val],
        "val": shots[val],
        "test": shots[shots["season"] == TEST_SEASON],
    }


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=1) + "\n")
