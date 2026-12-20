import { EVENT_KINDS as K } from "../replay/types.js";

// A possession starts at its first observed offensive action. We do not invent
// clock time after a change of control or empty possessions at the horn.
// Keep event indices so a substitution never overwrites the earlier lineup.
export function reconstructPossessions({ events, players, teams }) {
  const roster = new Map(players.map((p) => [p.id, p.teamId]));
  const ids = Object.values(teams).map((t) => t.id);
  const possessions = [];
  const separate = []; // special free throws outside normal possession scoring
  const issues = [];
  const deadBalls = [];
  const reordered = [];
  let current = null;
  let pendingMake = null;
  let previousTime = 0;
  let specialMiss = null;

  function finish(reason) {
    if (current) possessions.push({ ...current, reason });
    current = null;
    pendingMake = null;
  }

  for (const e of events) {
    const { kind, index, teamId, period, detail, gameElapsedSec } = e;
    const flag = (code) => issues.push({ index, code });
    if (gameElapsedSec == null || gameElapsedSec < previousTime) flag("clock");
    previousTime = gameElapsedSec ?? previousTime;
    if (pendingMake && (pendingMake.gameElapsedSec !== gameElapsedSec || period !== current.period)) finish("basket");
    if (current && period !== current.period) finish("period");
    if (kind === K.PERIOD_END || kind === K.GAME_END) {
      finish(pendingMake ? "basket" : "period");
      continue;
    }
    if (kind === K.FREE_THROW && (detail.ftKind !== "regular" || /clear path|transition take|away.from.play/i.test(e.source.typeText))) {
      specialMiss = detail.made ? null : e;
      separate.push(index);
      continue;
    }
    if (specialMiss && kind === K.REBOUND && detail.teamOnly &&
        specialMiss.gameElapsedSec === gameElapsedSec && specialMiss.period === period) {
      specialMiss = null;
      continue;
    }
    if (kind === K.JUMP_BALL) {
      if (pendingMake) finish("basket");
      const winner = roster.get(e.roles.possession);
      if (!winner && current) flag("unknown_jump");
      if (winner && current && winner !== current.teamId) finish("jump");
      continue;
    }
    if (![K.FIELD_GOAL, K.FREE_THROW, K.TURNOVER, K.REBOUND].includes(kind)) continue;
    if (!ids.includes(teamId)) {
      flag("missing_team");
      continue;
    }
    // Some ESPN feeds list an immediate putback before its rebound.
    // Require the prior miss, same shooter/rebounder, same team and clock,
    // and explicit shot type before changing only the possession index order.
    if (kind === K.REBOUND && detail.offensive) {
      const prev = events[index - 1];
      const before = events[index - 2];
      if (prev?.period === period && prev.gameElapsedSec === gameElapsedSec && prev.teamId === teamId) {
        if (prev.kind === K.FIELD_GOAL && prev.detail.made && before?.kind === K.FIELD_GOAL &&
            before.period === period && !before.detail.made && before.teamId === teamId &&
            e.roles?.rebounder && e.roles.rebounder === prev.roles.shooter &&
            /tip|putback/i.test(prev.source.typeText)) {
          current.indices.splice(-1, 0, index);
          reordered.push(index);
          continue;
        }
        // A dead-ball team rebound after a turnover or a completed trip
        // with a missed first free throw cannot start a new possession.
        if (detail.teamOnly && (prev.kind === K.TURNOVER ||
            (prev.kind === K.FREE_THROW && prev.detail.made && !current &&
             before?.kind === K.FREE_THROW && before.teamId === teamId &&
             before.period === period && before.gameElapsedSec === gameElapsedSec &&
             !before.detail.made && /1 of 2/.test(before.source.typeText) && /2 of 2/.test(prev.source.typeText)))) {
          deadBalls.push(index);
          continue;
        }
      }
    }
    const attempt = kind === K.FREE_THROW && /(\d+) of (\d+)/i.exec(e.source.typeText);
    const andOne = pendingMake && kind === K.FREE_THROW && current.teamId === teamId &&
      pendingMake.gameElapsedSec === gameElapsedSec && (!attempt || attempt[2] === "1");
    if (pendingMake && !andOne) finish("basket");
    pendingMake = null;
    if (kind === K.REBOUND && !detail.offensive) {
      if (current) {
        if (current.teamId === teamId) flag("rebound_side");
        current.indices.push(index);
        finish("rebound");
      }
      continue;
    }
    if (current && teamId !== current.teamId) {
      flag("implicit_change");
      finish("unresolved");
    }
    if (kind === K.REBOUND && !current) flag("orphan_offensive_rebound");
    current ??= { teamId, period, indices: [], points: 0 };
    current.indices.push(index);
    current.points += detail.points ?? 0;
    if (kind === K.TURNOVER) finish("turnover");
    if (kind === K.FIELD_GOAL && detail.made) pendingMake = e;
    if (kind === K.FREE_THROW) {
      if (!attempt && !andOne) flag("unknown_ft");
      if (detail.made && (andOne || (attempt && attempt[1] === attempt[2]))) finish("free_throw");
    }
  }
  finish(pendingMake ? "basket" : "period");
  for (const team of Object.values(teams)) {
    const total = possessions.filter((p) => p.teamId === team.id).reduce((n, p) => n + p.points, 0)
      + separate.reduce((n, i) => n + (events[i].teamId === team.id ? events[i].detail.points : 0), 0);
    if (total !== team.finalScore) issues.push({ code: "point_balance", teamId: team.id });
  }
  return { possessions, separate, issues, deadBalls, reordered };
}
