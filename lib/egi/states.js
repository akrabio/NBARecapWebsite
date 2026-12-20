import { EVENT_KINDS as K } from "../replay/types.js";
import { distanceFromBasket, toCourtFeet } from "../player/coords.js";

// Match archived coordinates by source ID, dropping ambiguous duplicates.
export function shotDistances(plays) {
  const distances = new Map();
  for (const play of plays) {
    if (play.id == null) continue;
    const id = String(play.id);
    const loc = toCourtFeet(play.coordinate);
    const feet = loc ? distanceFromBasket(loc) : null;
    distances.set(id, distances.has(id) && distances.get(id) !== feet ? null : feet);
  }
  return distances;
}

// The opening score is read before the first action. Never use the current
// source score, even on reordered putbacks. Special FTs remain separate.
// Neither the current shot/turnover type nor its result is a feature.
export function possessionStates(game, possession, previous = null, distances = new Map()) {
  const first = game.events[possession.indices[0]];
  const home = game.teams?.home.id === possession.teamId;
  const opening = game.events[first.index - 1]?.scoreAfter ?? { home: 0, away: 0 };
  const margin = (opening.home - opening.away) * (home ? 1 : -1);
  const samePeriod = previous && previous.period === first.period;
  const origin = samePeriod ? previous.reason : "period_start";
  const last = samePeriod ? game.events[previous.indices.at(-1)] : null;
  let previousClock = last?.clockRemainingSec ?? (first.period > 4 ? 300 : 720);
  let lastDistance = null;
  let blocked = false;
  let boards = 0;
  let prior = "start";
  let scored = 0;
  // ESPN logs a team rebound between missed non-final free throws.
  // No live-ball opportunity exists until the trip ends.
  const actions = possession.indices.filter((index, i, indices) => {
    const e = game.events[index];
    if (e.kind !== K.REBOUND || !e.detail.teamOnly || !e.detail.offensive) return true;
    const prev = game.events[indices[i - 1]];
    const next = game.events[indices[i + 1]];
    if (prev?.kind !== K.FREE_THROW || next?.kind !== K.FREE_THROW || prev.detail.made) return true;
    const trip = /(\d+) of (\d+)/.exec(prev.source.typeText);
    return !(trip && Number(trip[1]) < Number(trip[2]) &&
      prev.gameElapsedSec === e.gameElapsedSec && next.gameElapsedSec === e.gameElapsedSec);
  });
  return actions.map((index) => {
    const e = game.events[index];
    const trip = e.kind === K.FREE_THROW && /(\d+) of (\d+)/.exec(e.source.typeText);
    const state = trip ? "ft" + (Number(trip[2]) - Number(trip[1]) + 1) : prior;
    const row = { index, state, clock: e.clockRemainingSec, period: e.period,
      origin, home: Number(home), margin: margin + scored, gap: previousClock - e.clockRemainingSec,
      lastDistance, blocked: Number(blocked), boards,
      remaining: possession.points - scored, points: e.detail.points ?? 0 };
    scored += row.points;
    previousClock = e.clockRemainingSec;
    if (e.kind === K.FIELD_GOAL) {
      lastDistance = distances.get(e.sourcePlayId) ?? null;
      blocked = Boolean(e.detail.blocked);
    }
    if (e.kind === K.REBOUND && e.detail.offensive) boards++;
    if (e.kind === K.REBOUND) prior = "recovered";
    else if (e.kind === K.FREE_THROW) prior = "after_ft";
    else if (e.kind === K.FIELD_GOAL) prior = e.detail.made ? "after_make" : "after_miss";
    return row;
  });
}
