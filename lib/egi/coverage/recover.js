import { researchGame } from "../reconcile.js";
import { reconstructPossessions } from "../possessions.js";
import { validateReplay } from "../../replay/validate.js";
import { lineupTimeline } from "../../replay/lineups.js";
import { athleteLine } from "../../player/metrics.js";
import { buildStints } from "../../player/stints.js";

// Historical spellings observed in the local plays. Require both participant
// ID and the corresponding box name. Never resolve a role by surname alone.
const aliases = new Map([
  ["5160992", ["Alexandre Sarr", "Alex Sarr"]],
  ["3934719", ["O.G. Anunoby", "OG Anunoby"]],
  ["4397371", ["Nathan Mensah", "Nate Mensah"]],
  ["4845374", ["Carlton Carrington", "Bub Carrington"]],
  ["4431828", ["Kenyon Martin Jr.", "KJ Martin"]],
  ["4433149", ["L.J. Cryer", "LJ Cryer"]],
  ["4683771", ["Ron Holland II", "Ronald Holland II"]],
  ["5105550", ["GG Jackson II", "GG Jackson"]],
  ["4277964", ["Xavier Tillman Sr.", "Xavier Tillman"]],
  ["4431673", ["Matthew Hurt", "Matt Hurt"]],
]);

export function historicalNames(summary) {
  const roster = summary.boxscore.players.flatMap(b => b.statistics[0].athletes.map(a => a.athlete));
  const replacements = new Map();
  for (const { id, displayName } of roster) {
    const pair = aliases.get(String(id));
    if (!pair || pair[1] !== displayName || roster.some(p => p.displayName === pair[0])) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${pair[0].replaceAll(".", "\\.")}(?![\\p{L}\\p{N}])`, "gu");
    replacements.set(String(id), [pattern, displayName]);
  }
  if (!replacements.size) return summary.plays;
  return summary.plays.map(play => {
    let text = play.text;
    for (const p of play.participants ?? []) {
      const pair = replacements.get(String(p.athlete?.id));
      if (pair && text) text = text.replace(...pair);
    }
    return text === play.text ? play : { ...play, text };
  });
}

const same = (a, b) => a && b && a.period === b.period && a.gameElapsedSec != null &&
  a.gameElapsedSec === b.gameElapsedSec;
const trip = e => e?.kind === "free_throw" && /(\d+) of (\d+)/.exec(e.source.typeText);
const admin = new Set(["substitution", "timeout", "review"]);

// A team board between attempts is bookkeeping. It must not move the
// plus/minus anchor from the foul to players who just checked in.
export function betweenAttempts(events, i) {
  const board = events[i];
  if (board.kind !== "rebound" || !board.detail.teamOnly || !board.detail.offensive) return false;
  let l = i - 1, r = i + 1;
  while (admin.has(events[l]?.kind)) l--;
  while (admin.has(events[r]?.kind)) r++;
  const first = events[l], next = events[r];
  const a = trip(first), b = trip(next);
  return Boolean(a && b && same(first, board) && same(board, next) && !first.detail.made &&
    first.teamId === board.teamId && next.teamId === board.teamId && first.roles.shooter &&
    first.roles.shooter === next.roles.shooter && a[2] === b[2] && +a[1] + 1 === +b[1]);
}

export function recoverPossessions(game) {
  const original = reconstructPossessions(game);
  if (!original.issues.length) return { ...original, fixes: [] };
  const events = game.events.slice();
  const fixes = [];
  for (const { code, index: i } of original.issues) {
    const e = events[i], prev = events[i - 1], before = events[i - 2];
    if (code === "unknown_jump") {
      // A following team rebound already records control after a miss.
      // Leave the jump winner unknown and let the rebound determine the side.
      let j = i + 1;
      while (admin.has(events[j]?.kind)) j++;
      const board = events[j];
      let k = i - 1;
      while (admin.has(events[k]?.kind)) k--;
      const miss = events[k], ft = trip(miss);
      if (!(miss?.kind === "field_goal" || (ft && ft[1] === ft[2] && miss.detail.ftKind === "regular")) ||
          miss.detail.made || miss.period !== e.period || /gains possession/i.test(e.text) ||
          board?.kind !== "rebound" || !board.detail.teamOnly || board.period !== e.period ||
          board.detail.offensive !== (board.teamId === miss.teamId)) continue;
      events[i] = { ...e, kind: "other" };
      fixes.push(["jumpBoard", i]);
    }
    if (code !== "orphan_offensive_rebound") continue;
    // Swap only the possession view. Map all references back to source indices.
    if (same(prev, e) && prev.kind === "field_goal" && prev.detail.made &&
        before?.kind === "field_goal" && before.period === e.period && !before.detail.made &&
        before.teamId === e.teamId && prev.teamId === e.teamId && e.roles.rebounder &&
        e.roles.rebounder === prev.roles.shooter && /layup|dunk/i.test(prev.source.typeText)) {
      events[i - 1] = { ...e, index: i - 1 };
      events[i] = { ...prev, index: i };
      fixes.push(["putback", i]);
      continue;
    }
    if (!e.detail.teamOnly) continue;
    // A delayed team board can follow a completed free throw trip. Match
    // one previously unaccounted non-final miss at this exact clock.
    let j = i - 1;
    while (same(events[j], e) && (admin.has(events[j].kind) ||
      (events[j].kind === "rebound" && !events[j].detail.offensive))) j--;
    const last = events[j], end = trip(last);
    if (!end || end[1] !== end[2] || last.teamId !== e.teamId || !same(last, e) ||
        !last.roles.shooter || (!last.detail.made && !events.slice(j + 1, i).some(x => x.kind === "rebound" && x.teamId !== e.teamId))) continue;
    j--;
    while (admin.has(events[j]?.kind)) j--;
    const prior = events[j], start = trip(prior);
    if (!start || !same(prior, e) || prior.teamId !== e.teamId || prior.detail.made ||
        prior.roles.shooter !== last.roles.shooter || start[2] !== end[2] || +start[1] + 1 !== +end[1]) continue;
    events[i] = { ...e, kind: "other" };
    fixes.push(["lateBoard", i]);
  }
  const result = reconstructPossessions({ ...game, events });
  if (result.issues.length) return { ...original, fixes: [] };
  const source = new Map();
  for (const [kind, i] of fixes) {
    if (kind === "putback") {
      source.set(i, i - 1);
      source.set(i - 1, i);
    }
  }
  for (const p of result.possessions) p.indices = p.indices.map(i => source.get(i) ?? i);
  return { ...result, fixes };
}

export function recoverGame(summary) {
  const plays = historicalNames(summary);
  const { game } = researchGame({ ...summary, plays });
  return auditGame(summary, game, plays.filter((p, i) => p !== summary.plays[i]).length);
}

export function auditGame(summary, game, names = 0) {
  const lines = summary.boxscore.players.flatMap(block => {
    const stats = block.statistics[0];
    return stats.athletes.map(entry => [String(entry.athlete.id), String(block.team.id), athleteLine(stats, entry)]);
  }).filter(row => row[2]);
  return auditNormalized(game, lines, names);
}

export function auditNormalized(game, lines, names = 0) {
  const validation = validateReplay(game);
  const flow = recoverPossessions(game);
  const errors = validation.capabilities.filter(c => c.scope === "game" && c.level !== "reliable" &&
    !["probability", "lineups"].includes(c.family)).map(c => c.family);
  if (validation.status === "unavailable") errors.push("unavailable");
  errors.push(...flow.issues.map(x => x.code));
  const timeline = lineupTimeline(game);
  const reliable = validation.capabilities.some(c => c.scope === "game" && c.family === "lineups" && c.level === "reliable");
  const verify = (g, t) => lines.length > 0 && lines.every(row => buildStints(g, ...row, t) !== null);
  let lineup = reliable && verify(game, timeline);
  let anchors = [];
  if (reliable && !lineup) {
    anchors = game.events.flatMap((e, i) => betweenAttempts(game.events, i) ? [i] : []);
    const keep = (_, i) => !anchors.includes(i);
    if (anchors.length) lineup = verify({ ...game, events: game.events.filter(keep) },
      { ...timeline, states: timeline.states.filter(keep) });
    if (!lineup) anchors = [];
  }
  const action = !errors.length && flow.possessions.length > 0;
  return { game, timeline, flow, audit: { action, lineup, errors: [...new Set(errors)],
    anchors, fixes: flow.fixes, names,
    possessions: flow.possessions.length } };
}
