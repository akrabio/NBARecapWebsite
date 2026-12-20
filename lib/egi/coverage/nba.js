import { auditGame, recoverGame } from "./recover.js";
import { reboundExposure } from "../actors.js";

const rules = {
  blk: ["blocker", "blockPersonId"],
  ast: ["assister", "assistPersonId"],
  stl: ["stealer", "stealPersonId"],
  reb: ["rebounder", "personId"],
};
export const canonical = name => name?.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/\s+(jr\.?|sr\.?|ii|iii|iv)$/i, "").replace(/[^a-z]/g, "");

function relevant(a, family) {
  if (family === "reb") return a.actionType === "rebound";
  if (family === "stl") return a.actionType === "turnover";
  return ["2pt", "3pt"].includes(a.actionType) && a.shotResult === (family === "ast" ? "Made" : "Missed");
}

// Require independent player totals before using any event. A mismatch
// rejects the entire proposal, even when just one event could balance ESPN.
export function compareNBA(game, meta, nba, names) {
  const { family, home, away } = meta;
  const [role, field] = rules[family];
  const end = nba.actions.at(-1);
  if (nba.gameId !== meta.nba || game.espnGameId !== meta.id || end?.actionType !== "game" ||
      end.subType !== "end" || Number(end.scoreHome) !== game.teams.home.finalScore ||
      Number(end.scoreAway) !== game.teams.away.finalScore) return { reason: "identity" };
  const teams = { [home]: game.teams.home.id, [away]: game.teams.away.id };
  const player = (id, team) => {
    const key = canonical(names[id]);
    const hits = game.players.filter(p => !p.didNotPlay && p.teamId === team && key && canonical(p.name) === key);
    return hits.length === 1 ? hits[0].id : null;
  };
  const actions = nba.actions.filter(a => relevant(a, family));
  const counts = new Map();
  const mapped = new Map();
  const counters = family === "reb" ? ["oreb", "dreb"] : [family];
  for (const a of actions) {
    if (family === "reb" && !["offensive", "defensive"].includes(a.subType)) return { reason: "unknown rebound" };
    if (!a[field]) continue;
    const side = ["blk", "stl"].includes(family) ? (a.teamTricode === home ? away : home) : a.teamTricode;
    const pid = player(a[field], teams[side]);
    if (!pid || !teams[a.teamTricode]) return { reason: "unmapped player" };
    mapped.set(a, pid);
    const key = pid + "/" + (family === "reb" ? a.subType[0] + "reb" : family);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const p of game.players.filter(p => !p.didNotPlay)) {
    for (const counter of counters) {
      if ((counts.get(p.id + "/" + counter) ?? 0) !== game.expected.players[p.id]?.[counter]) {
        return { reason: "NBA log disagrees with box" };
      }
    }
  }
  const events = game.events.slice();
  const changes = [];
  const used = new Set();
  for (const e of events) {
    const kind = family === "reb" ? "rebound" : family === "stl" ? "turnover" : "field_goal";
    if (e.kind !== kind || (kind === "field_goal" && e.detail.made !== (family === "ast"))) continue;
    // ESPN embeds the NBA action number after its own game ID. Some clocks
    // differ after corrections. Never match solely on time or a box deficit.
    const matches = actions.filter(a => Number.isInteger(a.actionNumber) &&
      meta.id + a.actionNumber === e.sourcePlayId && a.period === e.period &&
      teams[a.teamTricode] === e.teamId && (family === "reb"
        ? a.subType === (e.detail.offensive ? "offensive" : "defensive")
        : a.personId && player(a.personId, e.teamId) === (family === "stl" ? e.roles.turnoverBy : e.roles.shooter) &&
          (family === "stl" || a.actionType === e.detail.attemptValue + "pt")));
    if (matches.length > 1) return { reason: "ambiguous event" };
    if (!matches.length) continue;
    const a = matches[0];
    if (used.has(a)) return { reason: "ambiguous event" };
    used.add(a);
    const from = e.roles[role] ?? null, to = mapped.get(a) ?? null;
    if (from === to) continue;
    if (family === "ast" && to === e.roles.shooter) return { reason: "self assist" };
    const detail = { ...e.detail };
    if (family === "blk") detail.blocked = Boolean(to);
    if (family === "reb") detail.teamOnly = !to;
    events[e.index] = { ...e, roles: { ...e.roles, [role]: to }, detail };
    changes.push({ index: e.index, espnPlay: e.sourcePlayId, nbaAction: a.actionNumber, role, from, to });
  }
  return { events, changes };
}

export function recoverNBA(summary, meta, nba, names) {
  const base = recoverGame(summary);
  const expected = meta.family === "reb" ? ["reb", "orebDreb"] : [meta.family];
  if (base.audit.errors.length !== expected.length || !expected.every(x => base.audit.errors.includes(x))) {
    return { reason: "unexpected baseline" };
  }
  const proposal = compareNBA(base.game, meta, nba, names);
  if (proposal.reason) return { reason: proposal.reason };
  if (!proposal.changes.length) return { reason: "no exact event match" };
  const result = auditGame(summary, { ...base.game, events: proposal.events }, base.audit.names);
  if (!result.audit.action || (base.audit.lineup && !result.audit.lineup)) return { reason: "failed recheck" };
  if (result.audit.lineup) reboundExposure(result.game, result.timeline, result.flow.possessions);
  return { ...result, changes: proposal.changes };
}
