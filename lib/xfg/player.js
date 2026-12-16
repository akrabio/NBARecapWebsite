// One player's xFG for the player page (docs/xfg-ui-plan.md §3.4, §4.2). Pure.
// Joins scoreGame's shots onto buildPlayerGame's by ESPN play id; the page
// sends only these numbers to the client, never the model.

/**
 * Shot-quality bins by expected points per shot (xFG × 2 or 3), so a 37% three
 * (1.11) is a good shot and a 40% two (0.8) a poor one. Good starts at about the
 * league-average shot (1.09 on 2026-27). Fixed across players and seasons, not
 * a balanced split; on 2026-27 shots: about 45% good, 26% okay, 29% poor.
 */
export const QUALITY_GOOD_MIN = 1.1;
export const QUALITY_POOR_MAX = 0.95;
export const BINS = Object.freeze(["good", "ok", "poor"]);

/** @param {number} xfg make probability  @param {2|3|null} value  (unknown → 2) */
export const binOf = (xfg, value) => {
  const xpts = xfg * (value === 3 ? 3 : 2);
  return xpts >= QUALITY_GOOD_MIN ? "good" : xpts >= QUALITY_POOR_MAX ? "ok" : "poor";
};

// Season FT% is on a 0–100 scale. The league fallback is already a fraction.
export function playerScoring(xfg, line, seasonFtPct, leagueFt) {
  if (![line.pts, line.ftm, line.fta].every(Number.isFinite)) return null;
  const rate = Number.isFinite(seasonFtPct) ? seasonFtPct / 100 : leagueFt;
  // As on the team card, credit unlocated makes equally on both sides.
  const unlocated = Math.max(0, line.pts - line.ftm - xfg.fgPts);
  const expected = xfg.xFgPts + line.fta * rate + unlocated;
  return { expected, difference: line.pts - expected };
}

// ESPN's box FGA leaves out missed heaves (lib/player/build.js countsInBox).
const countsInBox = (s) => !(s.heave && !s.made);

/**
 * @param {ReturnType<import("./score.js").scoreGame>} scored  scoreGame for the same summary
 * @param {{ final: boolean, line: object|null, shots: object[], coverage: { fgaBox: number|null } }} data  buildPlayerGame
 * @returns {null | {
 *   fga: number, fgm: number, fgPct: number, xfgPct: number, fgPts: number, xFgPts: number, shotMaking: number,
 *   bins: { key: "good"|"ok"|"poor", att: number, made: number, expected: number }[],
 *   byPlayId: Record<string, number>,
 * }}
 *   null for a live game, a player without attempts, or too many attempts without a location.
 */
export function playerXfg(scored, data) {
  if (!scored || !data?.final || !data.line || !data.shots?.length) return null;
  const xfgById = new Map(scored.shots.map((s) => [s.sourcePlayId, s.xfg]));
  const shots = data.shots.filter((s) => xfgById.has(s.playId));
  const counted = shots.filter(countsInBox);
  const fgaBox = data.coverage?.fgaBox ?? data.shots.filter(countsInBox).length;
  if (!counted.length || !fgaBox) return null;

  // Gate: at most one attempt, and at most 10%, without a usable location.
  const missing = fgaBox - counted.length;
  if (missing > 1 || (missing > 0 && missing / fgaBox > 0.1)) return null;

  const byPlayId = {};
  const bins = Object.fromEntries(BINS.map((key) => [key, { key, att: 0, made: 0, expected: 0 }]));
  let fgPts = 0;
  let xFgPts = 0;
  for (const s of shots) {
    const xfg = xfgById.get(s.playId);
    byPlayId[s.playId] = xfg;
    fgPts += s.made ? s.value ?? 0 : 0;
    xFgPts += xfg * (s.value ?? 0);
    const b = bins[binOf(xfg, s.value)];
    b.att++;
    b.made += s.made ? 1 : 0;
    b.expected += xfg;
  }
  const fgm = counted.filter((s) => s.made).length;
  return {
    fga: counted.length,
    fgm,
    fgPct: fgm / counted.length,
    xfgPct: counted.reduce((a, s) => a + xfgById.get(s.playId), 0) / counted.length,
    fgPts,
    xFgPts,
    shotMaking: fgPts - xFgPts,
    bins: BINS.map((k) => bins[k]),
    byPlayId,
  };
}
