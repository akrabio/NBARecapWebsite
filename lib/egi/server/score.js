// Server-only implementation of the frozen v2 possession ledger.
import { possessionStates, shotDistances } from "../states.js";
import { actionRoles, shootingFoul } from "../actors.js";
import { extractShots } from "../../xfg/features.js";
import model from "./model.json" with { type: "json" };

export const { version, manifest } = model;

function predict(trees, values) {
  let sum = 0;
  for (const [feature, threshold, left, right, leaf, defaults] of trees) {
    let i = 0;
    while (i >= 0) {
      const x = values[feature[i]];
      i = (x == null ? defaults[i] : x <= threshold[i]) ? left[i] : right[i];
    }
    sum += leaf[-i - 1];
  }
  return sum;
}

const bin = (n, cuts) => cuts.filter((cut) => n > cut).length;
const categories = Object.entries(model.categories);
function stateValue(s) {
  const period = String(Math.min(s.period, 5));
  const features = {
    ...s,
    period,
    state_clock: s.state + "_" + bin(s.clock, [2, 5, 14, 24, 60, 120]),
    state_period: s.state + "_" + period,
    boards: Math.min(s.boards, 3),
    gap: bin(s.state === "after_miss" ? 0 : s.gap, [0, 1, 2, 4, 7, 10, 14, 18, 21, 23, 24]),
    distance: s.lastDistance == null ? -1 : bin(s.lastDistance, [4, 8, 16, 23, 27]),
    margin: bin(s.margin, [-20, -10, -5, -3, -1, 0, 2, 4, 9, 19]),
  };
  const vector = [];
  for (const [key, levels] of categories)
    for (const level of levels) vector.push(Number(features[key] === level));
  return Math.max(0, predict(model.state, vector));
}

function shotLookup(summary) {
  const shots = new Map();
  for (const shot of extractShots(summary).shots) {
    if (shot.heave) continue;
    const key = String(shot.sourcePlayId);
    shots.set(key, shots.has(key) ? null : shot);
  }
  return shots;
}

export function score({ game, flow }, summary, feed, roster) {
  const shots = shotLookup(summary);
  const distances = feed
    ? new Map(feed.actions.map((a) => [String(a.actionNumber), a.shotDistance ?? null]))
    : shotDistances(summary.plays);
  const raw = new Map();
  for (const [id, p] of roster) {
    const parts = { turnover: 0 };
    for (const [key, rate] of Object.entries(model.per_minute)) parts[key] = -p.minutes * rate;
    raw.set(id, parts);
  }
  function credit(id, key, amount, team, defense = false) {
    if (!id || amount === 0) return;
    if (!raw.has(id) || (roster.get(id).team === team) === defense || !Object.hasOwn(raw.get(id), key))
      throw Error("Invalid credit");
    raw.get(id)[key] += amount;
  }
  for (const [index, p] of flow.possessions.entries()) {
    const states = possessionStates(game, p, flow.possessions[index - 1], distances);
    const values = states.map(stateValue);
    let balance = 0;
    for (const [i, s] of states.entries()) {
      const e = game.events[s.index];
      const { actor, passer, component, defender, defense } = actionRoles(e);
      const fouler = shootingFoul(game, s.index);
      const trip = s.state === "ft2" || s.state === "ft3";
      const change = s.points + (values[i + 1] ?? 0) - values[i];
      balance += change;
      if (component === "shooting" || component === "turnover" || (fouler && trip))
        credit(actor, "turnover", -model.turnover_per_touch, p.teamId);
      credit(passer, "turnover", -model.turnover_per_touch, p.teamId);
      if (i === 0 && trip && fouler) {
        const award = values[i] - model.opening[0];
        credit(actor, "drawn", award, p.teamId);
        credit(fouler, "committed", -award, p.teamId, true);
      }
      if (states[i + 1]?.state.startsWith("ft") && !s.state.startsWith("ft")) continue;
      let assist = 0;
      if (passer && actor && component === "shooting" && s.points > 0) {
        assist = Math.max(0, change) * 0.25;
        const shot = shots.get((feed ? String(summary.header.id) : "") + e.sourcePlayId);
        if (
          shot &&
          String(shot.shooterId) === roster.get(actor).id &&
          shot.period === s.period &&
          shot.value === e.detail.attemptValue &&
          shot.made * shot.value === s.points
        ) {
          const prob =
            1 /
            (1 +
              Math.exp(
                -predict(
                  model.assist,
                  model.assist_columns.map((k) => shot[k]),
                ),
              ));
          assist = Math.min(
            Math.max(0, change),
            Math.max(0, prob * shot.value + (1 - prob) * model.opening[1] - values[i]),
          );
        }
      }
      credit(actor, component, change - assist, p.teamId);
      credit(passer, "assist", assist, p.teamId);
      credit(defender, defense, -change, p.teamId, true);
    }
    if (!states.length || Math.abs(balance - (p.points - values[0])) > 1e-8) throw Error("Unbalanced ledger");
  }
  const players = {};
  for (const [pid, { id, minutes }] of roster) {
    if (!Number.isFinite(minutes) || players[id]) throw Error("Invalid roster");
    if (minutes <= 0) continue;
    const parts = raw.get(pid);
    const score = Object.values(parts).reduce((a, b) => a + b, 0);
    if (!Number.isFinite(score)) throw Error("Invalid score");
    players[id] = { minutes, score, parts };
  }
  return players;
}
