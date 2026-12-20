import { checkPrimary, normalizeNBA, auditNative, nbaSeconds } from "../coverage/primary.js";
import { recoverGame } from "../coverage/recover.js";
import { canonical } from "../coverage/nba.js";
import { normalizeRoster, normalizeTeams } from "../../replay/normalize.js";
import { athleteLine } from "../../player/metrics.js";
import { score } from "./score.js";

// Same verified ID pairs as the frozen archive exporter.
const aliases = new Map([
  ["1642259", "5160992"],
  ["1642267", "4845374"],
  ["1629661", "3138196"],
  ["1641877", "4397371"],
  ["1642385", "5159486"],
]);
export const columns = {
  pts: "PTS",
  fgm: "FGM",
  fga: "FGA",
  tpm: "FG3M",
  tpa: "FG3A",
  ftm: "FTM",
  fta: "FTA",
  ast: "AST",
  stl: "STL",
  blk: "BLK",
  oreb: "OREB",
  dreb: "DREB",
  reb: "REB",
  to: "TOV",
  pf: "PF",
};
export const nbaFields = {
  pts: "points",
  fgm: "fieldGoalsMade",
  fga: "fieldGoalsAttempted",
  tpm: "threePointersMade",
  tpa: "threePointersAttempted",
  ftm: "freeThrowsMade",
  fta: "freeThrowsAttempted",
  ast: "assists",
  stl: "steals",
  blk: "blocks",
  oreb: "reboundsOffensive",
  dreb: "reboundsDefensive",
  reb: "reboundsTotal",
  to: "turnovers",
  pf: "foulsPersonal",
};
const hold = (reason) => ({ hold: reason });

export function scoreFinal(summary, box, feed, league) {
  if (
    box.gameId !== feed.gameId ||
    box.gameStatus !== 3 ||
    !summary.header.competitions[0].status.type.completed
  )
    return hold("invalid_final");
  const { teams } = normalizeTeams(summary);
  const site = normalizeRoster(summary, teams);
  const siteLines = new Map();
  for (const group of summary.boxscore.players) {
    const stats = group.statistics[0];
    for (const entry of stats.athletes) {
      if (entry.didNotPlay) continue;
      const id = String(entry.athlete.id);
      const line = athleteLine(stats, entry);
      if (
        !line ||
        siteLines.has(id) ||
        !Number.isFinite(line.min) ||
        Object.keys(columns).some(
          (k) => !Number.isInteger(line[k]) || line[k] !== site.expected.players[id][k],
        ) ||
        line.reb !== line.oreb + line.dreb
      )
        return hold("site_parser_conflict");
      siteLines.set(id, line);
    }
  }

  const log = new Map(league.map((p) => [String(p.PLAYER_ID), p]));
  if (!log.size || log.size !== league.length) return hold("invalid_league_roster");
  const assigned = new Set(),
    roster = new Map();
  let siteConflict = false,
    leagueConflict = false;
  for (const side of ["home", "away"]) {
    const t = box[side + "Team"];
    if (t.score !== teams[side].finalScore) return hold("invalid_final");
    const players = site.players.filter((p) => !p.didNotPlay && p.teamId === teams[side].id);
    for (const p of t.players.filter((p) => p.played === "1")) {
      const pid = String(p.personId),
        name = canonical(p.name);
      const hits = players.filter((q) => (name && canonical(q.name) === name) || aliases.get(pid) === q.id);
      if (hits.length !== 1 || assigned.has(hits[0].id)) return hold("unmapped_player");
      const { id } = hits[0],
        line = siteLines.get(id),
        official = log.get(pid);
      assigned.add(id);
      if (!official || official.GAME_ID !== box.gameId || official.TEAM_ID !== t.teamId)
        return hold("league_roster_conflict");
      const counters = Object.fromEntries(Object.entries(nbaFields).map(([k, v]) => [k, p.statistics[v]]));
      for (const [key, col] of Object.entries(columns)) {
        if (counters[key] !== line[key]) siteConflict = true;
        if (counters[key] !== official[col]) leagueConflict = true;
      }
      roster.set(pid, { id, team: String(t.teamId), minutes: nbaSeconds(p.statistics.minutes) / 60 });
    }
  }
  if (assigned.size !== siteLines.size || roster.size !== log.size) return hold("site_roster_conflict");
  let result;
  try {
    if (checkPrimary(box, feed).action) {
      const { game, lines } = normalizeNBA(box, feed);
      result = auditNative(game, lines, feed);
    }
  } catch (error) {
    if (error instanceof TypeError || error instanceof ReferenceError) throw error;
  }
  const native = Boolean(result);
  result ??= recoverGame(summary);
  if (!result.audit.action) return hold("invalid_actions");
  if (siteConflict) return hold("site_box_conflict");
  if (!result.audit.lineup) return hold("unverified_lineup");
  if (leagueConflict) return hold("league_box_conflict");
  const used = native
    ? roster
    : new Map(
        site.players
          .filter((p) => !p.didNotPlay)
          .map((p) => [p.id, { id: p.id, team: p.teamId, minutes: siteLines.get(p.id).min }]),
      );
  // Persist the verified ESPN identity so recaps need no additional provider requests.
  const players = score(result, summary, native ? feed : null, used);
  for (const { id, name, teamId } of site.players) {
    if (!Object.hasOwn(players, id)) continue;
    if (!name) return hold("unmapped_player");
    players[id].name = name;
    players[id].side = teamId === teams.home.id ? "home" : "away";
  }
  return { hold: null, source: native ? "nba" : "espn", players };
}
