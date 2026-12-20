// Offline NBA liveData adapter. All player and team IDs here are NBA IDs.
import { gameElapsedSec, normalizeFormat, periodLengthSec } from "../../replay/normalize.js";
import { scorePath } from "../reconcile.js";
import { auditNormalized } from "./recover.js";
import { possessionStates } from "../states.js";
import { actionRoles, possessionLineup, reboundExposure } from "../actors.js";

const fields = {
  pts: "points", fgm: "fieldGoalsMade", fga: "fieldGoalsAttempted",
  tpm: "threePointersMade", tpa: "threePointersAttempted", ftm: "freeThrowsMade",
  fta: "freeThrowsAttempted", ast: "assists", stl: "steals", blk: "blocks",
  oreb: "reboundsOffensive", dreb: "reboundsDefensive", reb: "reboundsTotal",
  to: "turnovers", pf: "foulsPersonal",
};

function counters(stats, team = null, leagueLogs = false) {
  const result = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, stats[field]]));
  if (team) {
    result.reb = stats.reboundsPersonal;
    result.teamTo = stats.turnoversTeam;
    result.totalTo = stats.turnoversTotal;
    // Some feeds include team technicals in foulsTechnical. Use disjoint
    // box counters so a defensive three-second violation counts only once.
    if (leagueLogs) {
      result.technicalFouls = stats.technicalFoulsCombined;
    } else {
      const personal = team.players.reduce((sum, p) => sum + p.statistics.foulsTechnical, 0);
      result.technicalFouls = personal + stats.foulsTeamTechnical;
      if (![personal, result.technicalFouls].includes(stats.foulsTechnical)) throw Error("technical foul totals");
    }
  }
  if (!Object.values(result).every(Number.isInteger)) throw Error("missing box counter");
  return result;
}

export function nbaSeconds(value) {
  const m = /^PT(\d+)M(\d{1,2}(?:\.\d+)?)S$/.exec(value);
  if (!m || Number(m[2]) >= 60) throw Error("invalid duration");
  return Number(m[1]) * 60 + Number(m[2]);
}

const id = value => value ? String(value) : null;

// In/out records at one stoppage specify a set change, not individual
// matchups. Pair by team inside the atomic group only. Keep unbalanced
// groups visible to the lineup validator without losing scoring events.
export function pairSubs(actions) {
  const out = [];
  for (let i = 0; i < actions.length;) {
    const first = actions[i++];
    if (first.actionType !== "substitution") {
      out.push(first);
      continue;
    }
    const group = [first];
    while (actions[i]?.actionType === "substitution" && actions[i].period === first.period &&
      actions[i].clock === first.clock) group.push(actions[i++]);
    for (const entries of Object.values(Object.groupBy(group, a => a.teamId))) {
      const ins = entries.filter(a => a.subType === "in");
      const outs = entries.filter(a => a.subType === "out");
      if (ins.length + outs.length !== entries.length) throw Error("unknown substitution");
      for (let j = 0; j < Math.max(ins.length, outs.length); j++) {
        out.push({ ...(ins[j] ?? outs[j]), entering: id(ins[j]?.personId), leaving: id(outs[j]?.personId),
          group: "sub-" + first.actionNumber });
      }
    }
  }
  return out;
}

function event(a, index, roster) {
  const { actionType: type, period, descriptor, subType } = a;
  const clock = nbaSeconds(a.clock);
  if (clock > periodLengthSec(period) || !Number.isInteger(period) || period < 1) throw Error("invalid clock");
  const teamId = id(a.teamId);
  const pid = id(a.personId);
  const roles = {}, detail = {};
  let kind = "other";
  if (["2pt", "3pt", "freethrow", "heave"].includes(type)) {
    const ft = type === "freethrow";
    kind = ft ? "free_throw" : "field_goal";
    roles.shooter = pid;
    detail.heave = type === "heave";
    if (!detail.heave && !["Made", "Missed"].includes(a.shotResult)) throw Error("ambiguous shot");
    detail.made = a.shotResult === "Made";
    detail.attemptValue = ft ? 1 : type === "2pt" ? 2 : 3;
    detail.points = detail.made ? detail.attemptValue : 0;
    if (ft) detail.ftKind = descriptor || "regular";
    else {
      roles.assister = id(a.assistPersonId);
      roles.blocker = id(a.blockPersonId);
      detail.blocked = Boolean(roles.blocker);
    }
  } else if (type === "rebound") {
    if (!["offensive", "defensive"].includes(subType)) throw Error("unknown rebound side");
    kind = type;
    roles.rebounder = pid;
    detail.teamOnly = !pid;
    detail.offensive = subType === "offensive";
  } else if (type === "turnover") {
    kind = type;
    roles.turnoverBy = pid;
    roles.stealer = id(a.stealPersonId);
    detail.teamOnly = !pid;
  } else if (type === "jumpball") {
    kind = "jump_ball";
    roles.possession = id(a.jumpBallRecoverdPersonId ?? a.personId);
    roles.jumpers = [id(a.jumpBallWonPersonId), id(a.jumpBallLostPersonId)].filter(Boolean);
  } else if (type === "foul") {
    if (subType === "technical") {
      kind = "technical";
      roles.technical = roster.get(pid) === teamId ? [pid] : [];
    } else {
      kind = type;
      roles.fouler = pid;
      roles.fouled = id(a.foulDrawnPersonId);
    }
  } else if (type === "substitution") {
    kind = type;
    roles.entering = a.entering;
    roles.leaving = a.leaving;
  } else if (type === "period" && subType === "end") kind = "period_end";
  else if (type === "game" && subType === "end") kind = "game_end";
  else if (["timeout", "violation"].includes(type)) kind = type;
  // Block and steal records duplicate the IDs on the shot or turnover.
  else if (!["period", "block", "steal", "ejection"].includes(type)) throw Error("unknown action " + type);
  for (const [role, player] of Object.entries(roles)) {
    if (!player || Array.isArray(player) || kind === "substitution") continue;
    const opponent = ["blocker", "stealer", "fouled"].includes(role);
    if (!roster.has(player) || (roster.get(player) === teamId) === opponent) throw Error("invalid " + role);
  }
  return { index, period, clockRemainingSec: clock, gameElapsedSec: gameElapsedSec(period, clock),
    teamId, kind, roles, detail, issues: [], text: a.description, sourcePlayId: String(a.actionNumber),
    substitutionGroup: a.group ?? null, scoreAfter: { home: Number(a.scoreHome), away: Number(a.scoreAway) },
    source: { typeId: kind === "foul" && descriptor === "shooting" ? "44" : type,
      typeText: [descriptor, subType].filter(Boolean).join(" ") } };
}

// Correct only a directly linked adjacent reversal. Never sort the whole
// feed by action number, which can move edits across live plays.
export function orderBoards(actions) {
  const index = new Map(actions.map((a, i) => [a.actionNumber, i]));
  const ordered = actions.slice();
  for (const [i, board] of actions.entries()) {
    if (board.actionType !== "rebound") continue;
    const j = index.get(board.shotActionNumber);
    const shot = actions[j];
    const excludedHeave = shot?.actionType === "heave" && shot.isFieldGoal === 0 && shot.shotResult == null;
    const missed = shot?.shotResult === "Missed" && ["2pt", "3pt", "freethrow"].includes(shot.actionType);
    if ((!excludedHeave && !missed) || shot.period !== board.period ||
        (shot.teamId === board.teamId) !== (board.subType === "offensive")) throw Error("invalid rebound link");
    if (j < i) continue;
    if (j !== i + 1 || shot.clock !== board.clock) throw Error("ambiguous rebound order");
    ordered[i] = shot;
    ordered[j] = board;
  }
  return ordered;
}

export function normalizeNBA(box, feed) {
  if (!box.gameId || box.gameId !== feed.gameId || box.gameStatus !== 3 ||
      feed.actions.at(-1)?.actionType !== "game" || feed.actions.at(-1).subType !== "end") {
    throw Error("unverified final");
  }
  const game = { nbaGameId: box.gameId, final: true, format: normalizeFormat(), teams: {}, players: [],
    expected: { teams: {}, players: {} }, issues: [], probability: [] };
  const lines = [], roster = new Map();
  for (const side of ["home", "away"]) {
    const team = box[side + "Team"];
    const teamId = id(team.teamId);
    game.teams[side] = { id: teamId, side, abbreviation: team.teamTricode, finalScore: team.score,
      periodScores: team.periods.map(p => p.score) };
    game.expected.teams[teamId] = counters(team.statistics, team, box.source === "league-logs");
    for (const p of team.players) {
      const pid = id(p.personId);
      if (!pid || roster.has(pid)) throw Error("invalid roster");
      roster.set(pid, teamId);
      const played = p.played === "1";
      game.players.push({ id: pid, teamId, name: p.name, starter: p.starter === "1", didNotPlay: !played });
      if (!played) continue;
      game.expected.players[pid] = counters(p.statistics);
      lines.push([pid, teamId, { min: nbaSeconds(p.statistics.minutes) / 60, pm: p.statistics.plusMinusPoints }]);
    }
  }
  if (new Set(feed.actions.map(a => a.actionNumber)).size !== feed.actions.length ||
      feed.actions.some(a => !Number.isInteger(a.actionNumber))) throw Error("invalid action ID");
  const actions = pairSubs(orderBoards(feed.actions));
  game.events = actions.map((a, i) => {
    const e = event(a, i, roster);
    const prev = actions[i - 1];
    if (e.kind === "free_throw" && !a.descriptor && a.subType === "1 of 1" &&
        prev?.actionType === "foul" && prev.subType === "technical" && prev.qualifiers?.includes("1freethrow") &&
        prev.teamId !== a.teamId && prev.period === a.period && prev.clock === a.clock &&
        a.possession === prev.teamId) e.detail.ftKind = "technical";
    // A tip to the team after its own offensive rebound retains control.
    // No player gets credited and there is no additional possession.
    if (e.kind === "jump_ball" && !e.roles.possession && a.teamId && a.teamId === a.possession &&
        prev?.actionType === "rebound" && prev.subType === "offensive" && prev.teamId === a.teamId &&
        prev.period === a.period && prev.clock === a.clock && /Tip to Team/.test(a.description)) e.kind = "other";
    return e;
  });
  const path = scorePath(game);
  if (!path) throw Error("period or final score");
  game.events.forEach((e, i) => { e.scoreAfter = path[i]; });
  return { game, lines };
}

// The shared replay counter skips excluded heaves entirely. NBA boxes
// still credit a block. Reconcile those blocks separately against both
// records, then check the remaining box totals with the shared validator.
export function auditNative(game, lines, feed) {
  const heaves = feed.actions.filter(a => a.actionType === "heave" && a.blockPersonId);
  if (!heaves.length) return auditNormalized(game, lines);
  const expected = structuredClone(game.expected);
  const used = new Set();
  for (const shot of heaves) {
    const matches = feed.actions.filter(a => a.actionType === "block" && a.period === shot.period &&
      a.clock === shot.clock && a.personId === shot.blockPersonId && a.teamId !== shot.teamId);
    if (matches.length !== 1 || used.has(matches[0]) || shot.isFieldGoal !== 0 ||
        shot.shotResult === "Made") throw Error("ambiguous heave block");
    const block = matches[0];
    used.add(block);
    const player = expected.players[block.personId], team = expected.teams[block.teamId];
    if (!player?.blk || !team?.blk) throw Error("unverified heave block");
    player.blk--;
    team.blk--;
  }
  const result = auditNormalized({ ...game, expected }, lines);
  result.audit.heaveBlocks = used.size;
  return { ...result, game };
}

export function checkPrimary(box, feed) {
  const { game, lines } = normalizeNBA(box, feed);
  const { audit, timeline, flow } = auditNative(game, lines, feed);
  for (const team of [box.homeTeam, box.awayTeam]) {
    // The league-wide logs do not include team-only rebound totals.
    if (box.source === "league-logs") continue;
    const boards = game.events.filter(e => e.teamId === id(team.teamId) && e.kind === "rebound" && e.detail.teamOnly);
    if (boards.filter(e => e.detail.offensive).length !== team.statistics.reboundsTeamOffensive ||
        boards.filter(e => !e.detail.offensive).length !== team.statistics.reboundsTeamDefensive) {
      audit.action = false;
      audit.errors.push("team rebounds");
    }
  }
  let verified = 0, states = 0;
  if (audit.action) {
    const distances = new Map(feed.actions.map(a => [String(a.actionNumber), a.shotDistance ?? null]));
    for (const [i, p] of flow.possessions.entries()) {
      const rows = possessionStates(game, p, flow.possessions[i - 1], distances);
      if (!rows.length || rows.reduce((sum, row) => sum + row.points, 0) !== p.points) throw Error("state balance");
      for (const row of rows) {
        actionRoles(game.events[row.index]);
        if (!Number.isFinite(row.gap) || row.gap < 0) throw Error("invalid state clock");
      }
      states += rows.length;
    }
  }
  if (audit.action && audit.lineup) {
    reboundExposure(game, timeline, flow.possessions);
    verified = flow.possessions.filter(p => possessionLineup(game, timeline, p)).length;
  }
  const shots = feed.actions.filter(a => ["2pt", "3pt"].includes(a.actionType));
  const misses = new Map(shots.filter(a => a.shotResult === "Missed").map(a => [a.actionNumber, a]));
  const boards = feed.actions.filter(a => a.actionType === "rebound" && misses.has(a.shotActionNumber));
  return { ...audit, verified, states, shots: shots.length, distances: shots.filter(a => Number.isFinite(a.shotDistance)).length,
    boards: boards.length, tied: boards.filter(a => a.clock === misses.get(a.shotActionNumber).clock).length };
}
