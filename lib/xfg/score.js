// xFG scoring (docs/xfg-model-plan.md §8). Pure, no dependencies beyond the
// shared feature extractor. Server-side only: the model is never sent to the
// browser. Load it with `import model from "@/lib/xfg/model.json"` and pass it in.

import { FEATURE_VERSION, extractShots, vectorize } from "./features.js";

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/** Linear interpolation over the calibration knots, clamped at the ends (numpy.interp). */
function interp(p, xs, ys) {
  if (p <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (p >= xs[last]) return ys[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= p) lo = mid;
    else hi = mid;
  }
  if (xs[hi] === xs[lo]) return ys[hi];
  return ys[lo] + ((p - xs[lo]) * (ys[hi] - ys[lo])) / (xs[hi] - xs[lo]);
}

/** Uncalibrated probability for a model input vector (in `model.features` order). */
export function predictRaw(vector, model) {
  let z = model.baseScore;
  for (const tree of model.trees) {
    let i = 0;
    while (tree.f[i] !== -1) i = vector[tree.f[i]] <= tree.t[i] ? tree.l[i] : tree.r[i];
    z += tree.v[i];
  }
  return sigmoid(z);
}

/**
 * Make probability for one input vector, with the model's calibration applied.
 * `offset` is a season-level logit shift (see seasonOffset).
 */
export function predictXfg(vector, model, offset = 0) {
  let p = predictRaw(vector, model);
  if (offset) p = sigmoid(Math.log(p / (1 - p)) + offset);
  return model.calibration ? interp(p, model.calibration.x, model.calibration.y) : p;
}

/**
 * Logit shift that measures xFG against the shooting of `season` ("2026-27")
 * rather than the training seasons. Fitted by scripts/xfg/drift.mjs and stored
 * in model.json; 0 for seasons without one.
 */
export function seasonOffset(model, season) {
  return model.seasonOffsets?.[season]?.logit ?? 0;
}

/** xFG for a row from extractShots. Heaves get the constant heave rate. */
export function shotXfg(row, model) {
  if (row.heave) return model.heaveXfg;
  return predictXfg(vectorize(row, model.features, model.typeIds), model, seasonOffset(model, row.season));
}

export function assertCompatible(model) {
  if (model?.featureVersion !== FEATURE_VERSION)
    throw new Error(`xFG model was trained on feature version ${model?.featureVersion}, features.js is version ${FEATURE_VERSION}`);
}

const blank = () => ({ fga: 0, fgm: 0, fgPts: 0, xpts: 0, xfgSum: 0 });
const finish = (t) => ({
  fga: t.fga,
  fgm: t.fgm,
  fgPts: t.fgPts,
  xpts: t.xpts,
  shotMaking: t.fgPts - t.xpts,
  xfgPerShot: t.fga ? t.xfgSum / t.fga : null,
  xptsPerShot: t.fga ? t.xpts / t.fga : null,
});

/**
 * Score every field-goal attempt in an ESPN summary.
 * Shots ESPN gave no usable coordinates for are left out and counted in `issues`.
 *
 * @returns {{
 *   modelVersion: string,
 *   shots: { sourcePlayId: string, teamId: string, shooterId: string|null, value: 2|3, made: boolean, heave: boolean, xfg: number, xpts: number }[],
 *   teams: Record<string, { fga, fgm, fgPts, xpts, shotMaking, xfgPerShot, xptsPerShot }>,
 *   players: Record<string, { fga, fgm, fgPts, xpts, shotMaking, xfgPerShot, xptsPerShot }>,
 *   issues: Record<string, number>,
 * }}
 */
export function scoreGame(summary, model) {
  assertCompatible(model);
  const { shots: rows, issues } = extractShots(summary);
  const teams = {};
  const players = {};
  const shots = rows.map((row) => {
    const xfg = shotXfg(row, model);
    const xpts = xfg * row.value;
    const pts = row.made ? row.value : 0;
    for (const [bucket, key] of [[teams, row.teamId], [players, row.shooterId]]) {
      if (!key) continue;
      const t = (bucket[key] ??= blank());
      t.fga++;
      t.fgm += row.made;
      t.fgPts += pts;
      t.xpts += xpts;
      t.xfgSum += xfg;
    }
    return { sourcePlayId: row.sourcePlayId, teamId: row.teamId, shooterId: row.shooterId, value: row.value, made: row.made === 1, heave: row.heave === 1, xfg, xpts };
  });
  const done = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, finish(v)]));
  return { modelVersion: model.version, shots, teams: done(teams), players: done(players), issues };
}
