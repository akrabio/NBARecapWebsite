"""Evaluate the xFG model on the test season (docs/xfg-model-plan.md §7).

    ml/.venv/bin/python ml/xfg/evaluate.py

Reads ml/xfg/artifacts/ (train.py) and writes docs/xfg-model-report.md with
plots under docs/xfg-report/. Prints the acceptance checklist; exits 1 if the
model fails it.
"""

from __future__ import annotations

import json
import sys

import lightgbm as lgb
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score  # noqa: E402

from common import ARTIFACTS, ROOT  # noqa: E402

REPORT = ROOT / "docs" / "xfg-model-report.md"
PLOTS = ROOT / "docs" / "xfg-report"

# lib/player/league.js LEAGUE_ZONE_FG (2025-26); paint counts as mid there.
LEAGUE_ZONE_FG = {"rim": 0.63, "paint": 0.42, "mid": 0.42, "corner3": 0.385, "ab3": 0.355}
ZONES = ["rim", "paint", "mid", "corner3", "ab3"]
SANE = {"rim": (0.60, 0.66), "corner3": (0.37, 0.40), "ab3": (0.34, 0.37)}
MIN_GROUP = 2000
OFFSET_MIN_SHOTS = 5000  # same as scripts/xfg/drift.mjs


def logit(p):
    return np.log(p / (1 - p))


def sigmoid(z):
    return 1 / (1 + np.exp(-z))


def fit_offset(z: np.ndarray, y: np.ndarray) -> float:
    lo, hi = -1.0, 1.0
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sigmoid(z + mid).mean() < y.mean() else (lo, mid)
    return (lo + hi) / 2


def rolling_offset(df: pd.DataFrame) -> np.ndarray:
    """xFG with a season offset fitted only on EARLIER game dates (how drift.mjs runs in production)."""
    z = logit(df["xfg"].to_numpy())
    y = df["made"].to_numpy()
    dates = df["date"].to_numpy()
    out = df["xfg"].to_numpy().copy()
    for d in np.unique(dates):
        before = dates < d
        if before.sum() >= OFFSET_MIN_SHOTS:
            today = dates == d
            out[today] = sigmoid(z[today] + fit_offset(z[before], y[before]))
    return out


def deciles(y: np.ndarray, p: np.ndarray) -> pd.DataFrame:
    order = np.argsort(p)
    rows = []
    for i, idx in enumerate(np.array_split(order, 10)):
        rows.append({"decile": i + 1, "n": len(idx), "pred": p[idx].mean(), "actual": y[idx].mean()})
    d = pd.DataFrame(rows)
    d["gap"] = d["actual"] - d["pred"]
    return d


def metrics(y, p) -> dict:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return {"logloss": log_loss(y, p), "brier": brier_score_loss(y, p), "auc": roc_auc_score(y, p)}


def label(row, prefix):
    return next((c[len(prefix):] for c in row.index if c.startswith(prefix) and row[c] == 1), None)


def main() -> int:
    meta = json.loads((ARTIFACTS / "meta.json").read_text())
    preds = pd.read_csv(ARTIFACTS / "predictions.csv", dtype={"eventId": str, "teamId": str, "shooterId": str, "typeId": str})
    zone_cols = [f"zone_{z}" for z in ZONES]
    fam_cols = [c for c in preds.columns if c.startswith("fam_")]
    shots = preds["split"].isin(["val", "test"])  # heave rows carry no zone/family columns
    preds.loc[shots, "zone"] = preds.loc[shots, zone_cols].idxmax(axis=1).str[5:]
    preds.loc[shots, "family"] = preds.loc[shots, fam_cols].idxmax(axis=1).str[4:]
    test = preds[preds["split"] == "test"].copy()
    val = preds[preds["split"] == "val"].copy()
    # The shipped scorer measures xFG against the current season (seasonOffsets in
    # model.json). Calibration is judged on that, with the offset fitted only on
    # games before each day, so the test season never informs its own scores.
    test["xfg_raw"] = test["xfg"]
    test["xfg"] = rolling_offset(test)
    y = test["made"].to_numpy()
    PLOTS.mkdir(parents=True, exist_ok=True)
    checks: list[tuple[str, bool, str]] = []
    out: list[str] = []
    L = out.append

    # ---- 1. Baselines ---------------------------------------------------------
    const = np.full(len(test), meta["trainFg"])
    candidates = {
        "constant FG%": const,
        "LEAGUE_ZONE_FG lookup": test["zone"].map(LEAGUE_ZONE_FG).to_numpy(),
        "logistic (dist, zone)": test["baseline"].to_numpy(),
        "xFG model, no season offset": test["xfg_raw"].to_numpy(),
        "xFG model": test["xfg"].to_numpy(),
    }
    m = {k: metrics(y, p) for k, p in candidates.items()}
    model = m["xFG model"]
    for k in ["constant FG%", "LEAGUE_ZONE_FG lookup", "logistic (dist, zone)"]:
        checks.append((f"beats {k} (log loss and Brier)", model["logloss"] < m[k]["logloss"] and model["brier"] < m[k]["brier"], f"{model['logloss']:.5f} vs {m[k]['logloss']:.5f}"))

    # ---- 2. Calibration -------------------------------------------------------
    dec = deciles(y, test["xfg"].to_numpy())
    worst = dec["gap"].abs().max()
    checks.append(("reliability within ±2 pp in every decile", worst <= 0.02, f"worst {100 * worst:.2f} pp"))
    mean_gap = y.mean() - test["xfg"].mean()
    checks.append(("mean xFG within ±0.5 pp of actual FG%", abs(mean_gap) <= 0.005, f"pred {test['xfg'].mean():.4f}, actual {y.mean():.4f}"))
    groups = []
    for kind in ["zone", "family"]:
        for g, s in test.groupby(kind):
            groups.append({"group": f"{kind} {g}", "n": len(s), "pred": s["xfg"].mean(), "actual": s["made"].mean()})
    groups = pd.DataFrame(groups)
    groups["gap"] = groups["actual"] - groups["pred"]
    big = groups[groups["n"] >= MIN_GROUP]
    worst_group = big.loc[big["gap"].abs().idxmax()] if len(big) else None
    checks.append((
        f"every zone/family with ≥ {MIN_GROUP:,} FGA within ±2 pp",
        bool((big["gap"].abs() <= 0.02).all()),
        f"worst {worst_group['group']} {100 * worst_group['gap']:+.2f} pp" if worst_group is not None else "no group large enough",
    ))

    # ---- 3. Sanity -------------------------------------------------------------
    for z, (lo, hi) in SANE.items():
        v = test.loc[test["zone"] == z, "xfg"].mean()
        checks.append((f"{z} mean xFG in {lo:.0%}–{hi:.0%}", lo <= v <= hi, f"{v:.4f}"))
    dunk = test.loc[test["family"] == "dunk", "xfg"].mean()
    checks.append(("dunk mean xFG above 85%", dunk > 0.85, f"{dunk:.4f}"))

    # Distance curves per family on a 1-ft grid, other features at typical values.
    booster = lgb.Booster(model_file=str(ARTIFACTS / "model.txt"))
    features, type_ids = meta["features"], meta["typeIds"]
    curves, spikes = {}, {}
    for fam in sorted(test["family"].unique()):
        sub = test[test["family"] == fam]
        if len(sub) < 200:
            continue
        common_type = sub["typeId"].mode().iloc[0]
        d_hi = int(min(30, np.percentile(sub["dist"], 95)))
        ds = np.arange(0, d_hi + 1)
        rows = []
        for d in ds:
            loc_y = 5.25 + d
            three = d >= 23.75
            zone = "ab3" if three else ("rim" if d < 8 else ("paint" if loc_y <= 19 else "mid"))
            r = {f: 0.0 for f in features}
            r.update({"x": 25, "y": loc_y, "dist": d, "angle": 0, "isThree": float(three), f"zone_{zone}": 1, f"fam_{fam}": 1,
                      "secSincePossStart": 12, "possStart_dreb": 1, "secLeftPeriod": 60, "period": 2, "margin": 0, "home": 1})
            r[f"type_{common_type}" if common_type in type_ids else "type_other"] = 1
            if fam == "tip":  # 90% of tips are putbacks: draw the typical case, not an extrapolation
                r.update({"putback": 1, "secSincePossStart": 14})
            rows.append([r[f] for f in features])
        p = booster.predict(np.array(rows))
        if meta.get("calibration"):
            p = np.interp(p, meta["calibration"]["x"], meta["calibration"]["y"])
        curves[fam] = (ds, p)
        spikes[fam] = int((np.diff(p) > 0.03).sum())
    total_spikes = sum(spikes.values())
    checks.append(("xFG mostly falls with distance (rises > 3 pp per foot)", total_spikes <= 3, f"{total_spikes} rises: {spikes}"))

    # ---- 5. Game level ---------------------------------------------------------
    all_test = pd.concat([test, preds[preds["split"] == "test_heave"]]).assign(xpts=lambda d: d["xfg"] * d["value"], pts=lambda d: d["made"] * d["value"])
    tg = all_test.groupby(["eventId", "teamId", "date"], as_index=False)[["xpts", "pts"]].sum()
    tg["shotMaking"] = tg["pts"] - tg["xpts"]
    r_game = float(np.corrcoef(tg["xpts"], tg["pts"])[0, 1])
    checks.append(("team-game Σ xPTS vs FG points: r in 0.3–0.7 (plan expects about 0.4–0.6)", 0.3 <= r_game <= 0.7, f"r = {r_game:.3f}"))

    # ---- Plots -----------------------------------------------------------------
    fig, ax = plt.subplots(figsize=(5, 5))
    ax.plot([0.2, 1], [0.2, 1], color="#999", lw=1, ls="--")
    ax.plot(dec["pred"], dec["actual"], "o-", color="#1f6feb", label="test")
    vd = deciles(val["made"].to_numpy(), val["xfg"].to_numpy())
    ax.plot(vd["pred"], vd["actual"], "s-", color="#d97706", alpha=0.7, label="validation")
    ax.set(xlabel="mean xFG", ylabel="actual FG%", title="Reliability by decile")
    ax.legend()
    fig.tight_layout()
    fig.savefig(PLOTS / "reliability.png", dpi=110)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(7, 4.5))
    for fam, (ds, p) in curves.items():
        ax.plot(ds, p, label=fam)
    ax.set(xlabel="distance (ft), straight on", ylabel="xFG", title="xFG by distance and shot family", ylim=(0, 1))
    ax.legend(fontsize=7, ncol=2)
    fig.tight_layout()
    fig.savefig(PLOTS / "distance-curves.png", dpi=110)
    plt.close(fig)

    cells = test[(test["y"] <= 35)].assign(cx=lambda d: d["x"].round().astype(int), cy=lambda d: d["y"].round().astype(int))
    grid = cells.groupby(["cy", "cx"])["xfg"].mean().unstack().reindex(index=range(0, 36), columns=range(0, 51))
    fig, ax = plt.subplots(figsize=(6, 4.4))
    im = ax.imshow(grid.to_numpy(), origin="lower", cmap="viridis", vmin=0.25, vmax=0.75, extent=(-0.5, 50.5, -0.5, 35.5))
    ax.add_patch(plt.Circle((25, 5.25), 23.75, fill=False, color="white", lw=0.8))
    fig.colorbar(im, ax=ax, label="mean xFG")
    ax.set(title="Mean xFG by court cell (test)", xlabel="x (ft)", ylabel="y (ft from baseline)")
    fig.tight_layout()
    fig.savefig(PLOTS / "court-heatmap.png", dpi=110)
    plt.close(fig)

    # ---- Report ----------------------------------------------------------------
    passed = all(ok for _, ok, _ in checks)
    L("# xFG model report")
    L("")
    L(f"Generated by `ml/xfg/evaluate.py`. Plan: [xfg-model-plan.md](xfg-model-plan.md) §7. **Verdict: {'ships' if passed else 'does not ship'}.**")
    L("")
    c = meta["counts"]
    p = meta["params"]
    L(f"Trained on {', '.join(meta['seasons'])} (validation: 2025-26 from Feb 1), tested on {meta['testSeason']} to date. "
      f"Shots: train {c['train']:,}, validation {c['val']:,}, test {c['test']:,}; heaves excluded ({c['heaves']:,} in training seasons, constant xFG {meta['heaveXfg']:.3f}).")
    L(f"LightGBM: {p['num_leaves']} leaves, min {p['min_data_in_leaf']} per leaf, feature fraction {p['feature_fraction']}, {p['rounds']} trees at learning rate {p['learning_rate']}. "
      f"Calibration layer: {'isotonic' if meta['calibration'] else 'none'}. Features: {len(meta['features'])} (feature version {meta['featureVersion']}).")
    L("")
    L("\"xFG model\" includes the season offset, refitted before each test day on that season's earlier games only (as `scripts/xfg/drift.mjs` does in production). "
      f"Without it the model overpredicts 2026-27 by {100 * (test['xfg_raw'].mean() - test['made'].mean()):.2f} pp: the league is making fewer of the same shots than in 2023-26.")
    L("")
    L("## Acceptance")
    L("")
    L("| check | result | value |")
    L("|---|---|---|")
    for name, ok, v in checks:
        L(f"| {name} | {'pass' if ok else '**fail**'} | {v} |")
    L("")
    L("## 1. Against the baselines (test)")
    L("")
    L("| model | log loss | Brier | AUC |")
    L("|---|---|---|---|")
    for k, v in m.items():
        L(f"| {k} | {v['logloss']:.5f} | {v['brier']:.5f} | {v['auc']:.4f} |")
    L("")
    L("## 2. Calibration (test)")
    L("")
    L("![reliability](xfg-report/reliability.png)")
    L("")
    L("| decile | n | mean xFG | actual | gap (pp) |")
    L("|---|---|---|---|---|")
    for _, r in dec.iterrows():
        L(f"| {int(r['decile'])} | {int(r['n']):,} | {r['pred']:.3f} | {r['actual']:.3f} | {100 * r['gap']:+.2f} |")
    L("")
    L("| group | n | mean xFG | actual | gap (pp) |")
    L("|---|---|---|---|---|")
    for _, r in groups.sort_values("n", ascending=False).iterrows():
        L(f"| {r['group']} | {int(r['n']):,} | {r['pred']:.3f} | {r['actual']:.3f} | {100 * r['gap']:+.2f}{'' if r['n'] >= MIN_GROUP else ' (small)'} |")
    L("")
    po = val[val["seasonType"] == 3]
    if len(po):
        L(f"Playoffs (2025-26, validation, train-only model): {len(po):,} shots, mean xFG {po['xfg'].mean():.4f}, actual {po['made'].mean():.4f} "
          f"({100 * (po['made'].mean() - po['xfg'].mean()):+.2f} pp).")
        L("")
    L("## 3. Shape")
    L("")
    L("![distance curves](xfg-report/distance-curves.png)")
    L("")
    L("Each curve holds the other features at typical values (straight on, 12 s into a possession after a defensive rebound, tie game, 2nd quarter; tips as putbacks) and uses the family's most common ESPN type. "
      "Short jumpers (4–5 ft) and long two-point fadeaways (19–21 ft) are sparse; the real FG% there shows the same small dips (jumpers 47% at 4 ft, 49% at 6–7 ft).")
    L("")
    L("![court heatmap](xfg-report/court-heatmap.png)")
    L("")
    L("## 5. Game level (test)")
    L("")
    L(f"{len(tg):,} team-games. Correlation of Σ xPTS with actual FG points: r = {r_game:.3f}. Shot-making = FG points − Σ xPTS.")
    L("")
    L("| date | event | team | FG pts | xPTS | shot-making |")
    L("|---|---|---|---|---|---|")
    for _, r in pd.concat([tg.nlargest(5, "shotMaking"), tg.nsmallest(5, "shotMaking")]).iterrows():
        L(f"| {r['date']} | {r['eventId']} | {r['teamId']} | {r['pts']:.0f} | {r['xpts']:.1f} | {r['shotMaking']:+.1f} |")
    L("")
    L("## Validation grid")
    L("")
    L("| leaves | min per leaf | feature fraction | trees | val log loss |")
    L("|---|---|---|---|---|")
    for g in sorted(meta["grid"], key=lambda g: g["logloss"]):
        L(f"| {g['num_leaves']} | {g['min_data_in_leaf']} | {g['feature_fraction']} | {g['rounds']} | {g['logloss']:.5f} |")
    L("")
    REPORT.write_text("\n".join(out) + "\n")

    for name, ok, v in checks:
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {v}")
    print(f"wrote {REPORT}")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
