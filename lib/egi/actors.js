import { EVENT_KINDS as K } from "../replay/types.js";

// Preserve separate attacking and defending perspectives. A missing actor
// stays unassigned. Never infer who defended a shot from the other four.
export function actionRoles(event) {
  const { kind, roles, detail } = event;
  switch (kind) {
    case K.FIELD_GOAL:
      return { component: "shooting", actor: roles.shooter, passer: detail.made ? roles.assister : null,
        defender: roles.blocker, defense: "block" };
    case K.FREE_THROW:
      return { component: "free_throw", actor: roles.shooter };
    case K.TURNOVER:
      return { component: "turnover", actor: roles.turnoverBy, defender: roles.stealer, defense: "steal" };
    case K.REBOUND:
      return detail.offensive ? { component: "oreb", actor: roles.rebounder }
        : { defense: "dreb", defender: roles.rebounder };
    default:
      throw new Error("Unexpected ledger event " + kind);
  }
}

// Use the foul lineup on FTs. Drop mixed possessions rather than putting
// a rebound or a subsequent shot on a player who left during the trip.
export function possessionLineup(game, timeline, possession) {
  const home = game.teams.home.id;
  const away = game.teams.away.id;
  let ids;
  for (const index of possession.indices) {
    let anchor = index;
    if (game.events[index].kind === K.FREE_THROW) {
      const ft = game.events[index];
      while (anchor >= 0) {
        const e = game.events[anchor];
        if (e.period !== ft.period || e.clockRemainingSec !== ft.clockRemainingSec) return null;
        if (e.kind === K.FOUL) break;
        if (![K.FREE_THROW, K.SUBSTITUTION, K.REVIEW, K.TIMEOUT, K.REBOUND].includes(e.kind)) return null;
        anchor--;
      }
      if (anchor < 0) return null;
    }
    const teams = timeline.states[anchor].teams;
    if (!teams[home].valid || !teams[away].valid) return null;
    const five = (team) => [...teams[team].onCourt].sort();
    const lineup = [...five(home), ...five(away)];
    if (teams[home].onCourt.length !== 5 || teams[away].onCourt.length !== 5 ||
        new Set(lineup).size !== 10 || (ids && ids.some((id, i) => id !== lineup[i]))) return null;
    ids = lineup;
  }
  return ids;
}

// Link only the first regular attempt of a shooting-foul trip. The shooter
// is our proxy for who drew it unless ESPN explicitly identifies another
// player. Do not infer bonus, technical, flagrant, or intentional-foul credit.
export function shootingFoul(game, index) {
  const ft = game.events[index];
  if (ft.kind !== K.FREE_THROW || ft.detail.ftKind !== "regular" ||
      !/\b1 of [23]\b/.test(ft.source.typeText) || !ft.roles.shooter) return null;
  for (let i = index - 1; i >= 0; i--) {
    const e = game.events[i];
    if (e.period !== ft.period || e.clockRemainingSec !== ft.clockRemainingSec) break;
    if ([K.SUBSTITUTION, K.TIMEOUT, K.REVIEW].includes(e.kind)) continue;
    if (e.kind !== K.FOUL || e.source.typeId !== "44" || !e.teamId || e.teamId === ft.teamId ||
        !e.roles.fouler || (e.roles.fouled && e.roles.fouled !== ft.roles.shooter)) return null;
    return e.roles.fouler;
  }
  return null;
}

// Count the ten players actually on the floor at each recorded player
// rebound. This is exposure to a miss, not evidence of a contested board.
export function reboundExposure(game, timeline, possessions) {
  const counts = new Map();
  let boards = 0;
  for (const p of possessions) {
    for (const index of p.indices) {
      const e = game.events[index];
      if (e.kind !== K.REBOUND || !e.roles.rebounder) continue;
      const units = timeline.states[index].teams;
      const sides = Object.values(game.teams).map(({ id }) => units[id]);
      if (sides.some((u) => !u?.valid || u.onCourt.length !== 5) ||
          new Set(sides.flatMap((u) => u.onCourt)).size !== 10 ||
          !units[e.teamId]?.onCourt.includes(e.roles.rebounder) ||
          (e.teamId === p.teamId) !== e.detail.offensive) {
        throw new Error(`Invalid rebound lineup in ${game.espnGameId} at ${index}`);
      }
      for (const { id } of Object.values(game.teams)) {
        for (const pid of units[id].onCourt) {
          const row = counts.get(pid) ?? { off: 0, def: 0 };
          row[id === p.teamId ? "off" : "def"]++;
          counts.set(pid, row);
        }
      }
      boards++;
    }
  }
  return { counts, boards };
}
