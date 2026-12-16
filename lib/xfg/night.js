// The home page's "קליעה מול הצפי" (shooting against expectation). Built
// only from the small xFG summary saved on each recap (`xfg`, see
// toXfgSummary), never computed on page load. No Next.js imports, so the
// nightly script (scripts/warm-xfg.mjs) can use it too.

/** Bump with the fields below; old summaries are rebuilt. */
export const XFG_SUMMARY_VERSION = 1;

const pick = (t) => ({
  score: t.score,
  xScore: t.xScore,
  diff: t.diff,
  fgm: t.fgm,
  fga: t.fga,
  fgPct: t.fgPct,
  xfgPct: t.xfgPct,
});

/**
 * The saved form of getGameXfg's result: { v, model, away, home }, or
 * { v, model, hidden } when the game's xFG is hidden (still final, so it
 * isn't retried). null for a game that isn't over.
 */
export function toXfgSummary(result) {
  if (!result || result.hidden === "live") return null;
  const base = { v: XFG_SUMMARY_VERSION, model: result.modelVersion || null };
  if (result.hidden || !result.teams?.away || !result.teams?.home) return { ...base, hidden: result.hidden || "no_teams" };
  return { ...base, away: pick(result.teams.away), home: pick(result.teams.home) };
}

/** Whether a recap needs its summary (re)built for this model. */
export const needsXfgSummary = (game, modelVersion) =>
  Boolean(game.espn_game_id) && (game.xfg?.v !== XFG_SUMMARY_VERSION || game.xfg?.model !== modelVersion);

const MAX_ROWS = 5;
// A gap under this many points isn't a story
const MIN_GAP = 6;

/**
 * → { teams: [{ team, diff, fgPct, xfgPct }], unlucky: [team] } or null when
 * any game of the night has no summary yet (never half a night).
 * `unlucky`: losers whose shots were worth more than the winner's.
 */
export function nightShooting(games) {
  if (!games.length || games.some((g) => !g.xfg || g.xfg.v !== XFG_SUMMARY_VERSION)) return null;
  const rows = [];
  const unlucky = [];
  for (const game of games) {
    const { away, home } = game.xfg;
    if (!away || !home) continue;
    rows.push({ team: game.away_team, ...away }, { team: game.home_team, ...home });
    const homeWon = game.home_score > game.away_score;
    const [winner, loser, loserTeam] = homeWon ? [home, away, game.away_team] : [away, home, game.home_team];
    if (loser.xScore > winner.xScore + 1) unlucky.push(loserTeam);
  }
  const notable = rows.filter((r) => Math.abs(r.diff) >= MIN_GAP).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const teams = notable
    .slice(0, MAX_ROWS)
    .sort((a, b) => b.diff - a.diff)
    .map(({ team, diff, fgPct, xfgPct }) => ({ team, diff: Math.round(diff), fgPct, xfgPct }));
  return teams.length ? { teams, unlucky } : null;
}
