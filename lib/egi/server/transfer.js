// Only a single same-team player correction, with no other counter changes.
// Mirrors transfer-v1. Never consider a team tip or replace an accepted game.
import { columns, nbaFields, scoreFinal } from "./game.js";
const families = {
  rebound: ["Rebound", "oreb,reb"],
  turnover: ["Turnover", "to"],
  "2pt": ["Missed Shot", "fga"],
};
export function proposeTransfer(box, feed, league, log) {
  if (!box.gameId || box.gameId !== feed.gameId || box.gameId !== log.gameId) return null;
  const players = new Map();
  for (const team of [box.homeTeam, box.awayTeam]) {
    for (const p of team.players)
      if (p.played === "1") players.set(p.personId, { team: team.teamId, stats: p.statistics });
  }
  if (league.length !== players.size || new Set(league.map((p) => p.PLAYER_ID)).size !== players.size)
    return null;
  const delta = [];
  for (const row of league) {
    const p = players.get(row.PLAYER_ID);
    if (!p || p.team !== row.TEAM_ID || row.GAME_ID !== box.gameId) return null;
    for (const [key, col] of Object.entries(columns)) {
      const v = row[col],
        old = p.stats[nbaFields[key]];
      if (!Number.isInteger(v) || !Number.isInteger(old)) return null;
      if (v !== old) delta.push([row.PLAYER_ID, key, v - old]);
    }
  }
  if (!delta.length) return null;
  const matches = [];
  for (const e of feed.actions) {
    const family = families[e.actionType];
    if (!family || e.stealPersonId || e.blockPersonId || e.assistPersonId) continue;
    if (e.actionType === "rebound" && e.subType !== "offensive") continue;
    for (const a of log.actions) {
      if (
        a.actionNumber !== e.actionNumber ||
        a.actionType !== family[0] ||
        a.clock !== e.clock ||
        a.period !== e.period ||
        a.teamId !== e.teamId ||
        a.personId === e.personId ||
        players.get(e.personId)?.team !== e.teamId ||
        players.get(a.personId)?.team !== e.teamId
      )
        continue;
      if (
        e.actionType === "2pt" &&
        (e.shotResult !== "Missed" || a.shotResult !== "Missed" || a.shotValue !== 2)
      )
        continue;
      const keys = family[1].split(",");
      if (
        delta.length === keys.length * 2 &&
        keys.every(
          (key) =>
            delta.some(([id, k, v]) => id === e.personId && k === key && v === -1) &&
            delta.some(([id, k, v]) => id === a.personId && k === key && v === 1),
        )
      )
        matches.push([e, a]);
    }
  }
  if (matches.length !== 1) return null;
  const [event, revision] = matches[0];
  const corrected = structuredClone({ box, feed });
  for (const team of [corrected.box.homeTeam, corrected.box.awayTeam]) {
    for (const player of team.players)
      for (const [id, key, value] of delta)
        if (player.personId === id) player.statistics[nbaFields[key]] += value;
  }
  const changed = corrected.feed.actions.find((a) => a.actionNumber === event.actionNumber);
  for (const key of ["personId", "description", "playerName", "playerNameI"]) changed[key] = revision[key];
  if (changed.personIdsFilter)
    changed.personIdsFilter = changed.personIdsFilter.map((p) =>
      p === event.personId ? revision.personId : p,
    );
  return {
    ...corrected,
    change: {
      kind: "transfer",
      family: event.actionType,
      action: event.actionNumber,
      before: event.personId,
      after: revision.personId,
      period: event.period,
      clock: event.clock,
    },
  };
}

export async function compareFinal(summary, box, feed, league, getStats) {
  const v2 = scoreFinal(summary, box, feed, league);
  if (!["site_box_conflict", "league_box_conflict"].includes(v2.hold)) return { v2, status: "unchanged" };
  let stats;
  try {
    stats = await getStats();
  } catch {
    return { v2, status: "stats_unavailable" };
  }
  if (stats?.gameId !== box.gameId || !stats.actions?.length) return { v2, status: "stats_unavailable" };
  const proposal = proposeTransfer(box, feed, league, stats);
  if (!proposal) return { v2, status: "no_unique_transfer", stats };
  const replacement = scoreFinal(summary, proposal.box, proposal.feed, league);
  if (replacement.hold || replacement.source !== "nba")
    return { v2, status: "failed_checks", stats, reason: replacement.hold ?? "unexpected_fallback" };
  return { v2, status: "recovered", replacement, proposal, stats };
}
