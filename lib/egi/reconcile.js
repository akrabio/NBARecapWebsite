import { normalizeGame } from "../replay/normalize.js";
import { EVENT_KINDS as K } from "../replay/types.js";

// Historical ESPN type IDs missing from the replay fixture corpus. Opt in
// here only. The normalizer retains source IDs and its participant guards.
const extraKinds = new Map([
  // Five seconds, lane/jump violations, kicked ball, illegal assist, palming,
  // punched ball, swinging elbows, basket from below, timeout, too many
  // players, and five seconds with back to basket.
  ...["68", "74", "75", "76", "77", "78", "80", "81", "82", "88", "89", "206"]
    .map((id) => [id, K.TURNOVER]),
  ["31", K.FOUL], ["37", K.FOUL], // flagrant 2, clear path
  ["33", K.TECHNICAL], ["47", K.TECHNICAL], // hanging, too many players
]);

// Historical play text may predate the player's current roster suffix.
// Only expand a unique full name backed by that play's participant ID.
export function expandSuffixes(game, plays) {
  const suffix = / (?:Jr\.?|Sr\.?|II|III|IV|V)$/;
  const names = game.players.map((p) => p.name?.replace(suffix, ""));
  const aliases = new Map();
  for (const [i, player] of game.players.entries()) {
    const base = names[i];
    if (!base || base === player.name || names.indexOf(base) !== names.lastIndexOf(base)) continue;
    const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    aliases.set(player.id, {
      pattern: new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}]| (?:Jr|Sr|II|III|IV|V)\\b)`, "gu"),
      name: player.name,
    });
  }
  return plays.map((play) => {
    let text = play.text;
    if (!text) return play;
    for (const participant of play.participants ?? []) {
      const alias = aliases.get(String(participant.athlete?.id));
      if (alias) text = text.replace(alias.pattern, () => alias.name);
    }
    return text === play.text ? play : { ...play, text };
  });
}

// Derive a separate research score path from made shots. Require agreement
// with *every* official period, both final scores and the final feed snapshot.
// Never infer a missing basket, its shooter or its value from the score.
export function scorePath({ teams, events }) {
  const sides = ["home", "away"];
  const periods = teams.home.periodScores?.length;
  if (!periods || periods !== teams.away.periodScores?.length) return null;
  const totals = { home: 0, away: 0 };
  const byPeriod = Array.from({ length: periods }, () => ({ home: 0, away: 0 }));
  const path = [];
  for (const e of events) {
    if (!byPeriod[e.period - 1]) return null;
    if (e.detail.made) {
      const side = sides.find((s) => teams[s].id === e.teamId);
      const points = e.detail.points;
      if (!side || !e.roles.shooter) return null;
      if (e.kind === K.FREE_THROW ? points !== 1 : e.kind !== K.FIELD_GOAL || ![2, 3].includes(points)) return null;
      byPeriod[e.period - 1][side] += points;
      totals[side] += points;
    }
    path.push({ ...totals });
  }
  for (const side of sides) {
    if (totals[side] !== teams[side].finalScore || totals[side] !== events.at(-1)?.scoreAfter[side]) return null;
    if (byPeriod.some((p, i) => p[side] !== teams[side].periodScores[i])) return null;
  }
  return path;
}

export function researchGame(summary) {
  const original = normalizeGame(summary, { extraKinds });
  const repairs = { names: 0, snapshots: 0, classified: original.events.filter((e) => extraKinds.has(e.source.typeId)).length };
  if (!original.teams || !original.events.length) return { game: original, repairs };
  const plays = expandSuffixes(original, summary.plays);
  repairs.names = plays.filter((p, i) => p !== summary.plays[i]).length;
  let game = repairs.names ? normalizeGame({ ...summary, plays }, { extraKinds }) : original;
  const path = scorePath(game);
  if (path && path.length === plays.length) {
    const corrected = plays.map((p, i) => {
      const { home, away } = path[i];
      const score = game.events[i].scoreAfter;
      if (score.home === home && score.away === away) return p;
      repairs.snapshots++;
      return { ...p, homeScore: home, awayScore: away };
    });
    if (repairs.snapshots) game = normalizeGame({ ...summary, plays: corrected }, { extraKinds });
  }
  return { game, repairs };
}
