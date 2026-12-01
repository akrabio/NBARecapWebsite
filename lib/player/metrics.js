// Player metrics for the box-score player page. Pure, zero imports, browser-safe.
// The stat line always comes from ESPN's boxscore.players[].statistics[0]
// (the same rows BoxScore.jsx renders); play-by-play is never used to rebuild it.
//
// Units: trueShooting, effectiveFg and pointsShare return fractions (0.612);
// usageRate returns a percentage (24.3), per the plan's formula. Every ratio
// returns null when its denominator is zero or an input is missing.

/**
 * @typedef {Object} StatLine
 * @property {number|null} min  minutes played
 * @property {number|null} pts
 * @property {number|null} fgm
 * @property {number|null} fga
 * @property {number|null} tpm  three-pointers made
 * @property {number|null} tpa  three-pointers attempted
 * @property {number|null} ftm
 * @property {number|null} fta
 * @property {number|null} oreb
 * @property {number|null} dreb
 * @property {number|null} reb
 * @property {number|null} ast
 * @property {number|null} stl
 * @property {number|null} blk
 * @property {number|null} to   turnovers
 * @property {number|null} pf
 * @property {number|null} pm   plus/minus
 */

const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const ratio = (num, den) => (isNum(num) && isNum(den) && den !== 0 ? num / den : null);

/**
 * Parse an ESPN "MIN" cell. The box sends whole minutes ("34"); "34:12" is
 * also accepted (→ 34.2). Returns null for "", "--" or anything unparsable.
 * @param {string|number|null|undefined} value
 * @returns {number|null}
 */
export function parseMinutes(value) {
  if (isNum(value)) return value;
  const s = String(value ?? "").trim();
  let m = s.match(/^(\d+)$/);
  if (m) return Number(m[1]);
  m = s.match(/^(\d+):([0-5]\d)$/);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  return null;
}

/** "12" → 12, "+7" → 7, "-11" → -11; "", "--" → null. */
function parseInteger(value) {
  const m = String(value ?? "").trim().match(/^([+-]?)(\d+)$/);
  if (!m) return null;
  return m[1] === "-" ? -Number(m[2]) : Number(m[2]);
}

/** "8-17" → [8, 17]; anything else → [null, null]. */
function parseMadeAttempted(value) {
  const m = String(value ?? "").trim().match(/^(\d+)-(\d+)$/);
  return m ? [Number(m[1]), Number(m[2])] : [null, null];
}

/**
 * Turn one ESPN box row into a StatLine.
 *
 * @param {string[]} stats  `athletes[i].stats` (or `statistics[0].totals`), aligned with `names`
 * @param {string[]} names  column abbreviations: `statistics[0].names`, falling back to `.labels`
 *   (["MIN","PTS","FG","3PT","FT","REB","AST","TO","STL","BLK","OREB","DREB","PF","+/-"]).
 *   Columns are looked up by name, never by position.
 * @returns {StatLine|null} null for a DNP row (empty `stats`)
 */
export function parseBoxLine(stats, names) {
  if (!Array.isArray(stats) || stats.length === 0 || !Array.isArray(names)) return null;
  const cell = (name) => {
    const i = names.indexOf(name);
    return i === -1 ? undefined : stats[i];
  };
  const [fgm, fga] = parseMadeAttempted(cell("FG"));
  const [tpm, tpa] = parseMadeAttempted(cell("3PT"));
  const [ftm, fta] = parseMadeAttempted(cell("FT"));
  return {
    min: parseMinutes(cell("MIN")),
    pts: parseInteger(cell("PTS")),
    fgm,
    fga,
    tpm,
    tpa,
    ftm,
    fta,
    oreb: parseInteger(cell("OREB")),
    dreb: parseInteger(cell("DREB")),
    reb: parseInteger(cell("REB")),
    ast: parseInteger(cell("AST")),
    stl: parseInteger(cell("STL")),
    blk: parseInteger(cell("BLK")),
    to: parseInteger(cell("TO")),
    pf: parseInteger(cell("PF")),
    pm: parseInteger(cell("+/-")),
  };
}

/** Column names of an ESPN `statistics[0]` block (`names`, or `labels` in trimmed fixtures). */
export function boxColumnNames(statistics) {
  return statistics?.names || statistics?.labels || [];
}

/**
 * True when an `athletes[]` entry did not play: `didNotPlay` is set or `stats` is empty
 * (the same test BoxScore.jsx uses for its "לא שיחקו" list).
 * @param {{ didNotPlay?: boolean, stats?: string[] }} entry
 */
export function didNotPlay(entry) {
  return Boolean(entry?.didNotPlay) || !entry?.stats?.length;
}

/**
 * StatLine for one `athletes[]` entry of a `boxscore.players[].statistics[0]` block.
 * @param {{ names?: string[], labels?: string[] }} statistics
 * @param {{ didNotPlay?: boolean, stats?: string[] }} entry
 * @returns {StatLine|null} null when the player did not play
 */
export function athleteLine(statistics, entry) {
  if (didNotPlay(entry)) return null;
  return parseBoxLine(entry.stats, boxColumnNames(statistics));
}

/**
 * Team totals for USG% from a `statistics[0]` block: the `totals` row, with `min`
 * (blank in ESPN's totals) filled from the sum of the player rows.
 * @param {{ names?: string[], labels?: string[], totals?: string[], athletes?: object[] }} statistics
 * @returns {StatLine|null}
 */
export function teamTotalsLine(statistics) {
  const names = boxColumnNames(statistics);
  const lines = (statistics?.athletes || []).map((a) => athleteLine(statistics, a)).filter(Boolean);
  const totals = parseBoxLine(statistics?.totals, names) || sumLines(lines);
  if (!totals) return null;
  if (totals.min == null) {
    const mins = lines.map((l) => l.min).filter(isNum);
    totals.min = mins.length ? mins.reduce((a, b) => a + b, 0) : null;
  }
  return totals;
}

/** Field-wise sum of StatLines (nulls count as 0; a field is null only if null in every line). */
export function sumLines(lines) {
  if (!lines?.length) return null;
  const out = {};
  for (const key of Object.keys(lines[0])) {
    const vals = lines.map((l) => l[key]).filter(isNum);
    out[key] = vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  }
  return out;
}

/**
 * True shooting: PTS / (2 × (FGA + 0.44 × FTA)). Fraction.
 * @param {Pick<StatLine,"pts"|"fga"|"fta">} line
 * @returns {number|null}
 */
export function trueShooting({ pts, fga, fta } = {}) {
  if (!isNum(fga) || !isNum(fta)) return null;
  return ratio(pts, 2 * (fga + 0.44 * fta));
}

/**
 * Effective FG: (FGM + 0.5 × 3PM) / FGA. Fraction.
 * @param {Pick<StatLine,"fgm"|"tpm"|"fga">} line
 * @returns {number|null}
 */
export function effectiveFg({ fgm, tpm, fga } = {}) {
  if (!isNum(fgm) || !isNum(tpm)) return null;
  return ratio(fgm + 0.5 * tpm, fga);
}

/**
 * Usage rate (percentage):
 * 100 × (FGA + 0.44 × FTA + TOV) × (TmMIN / 5) / (MIN × (TmFGA + 0.44 × TmFTA + TmTOV)).
 * `team.min` is total team minutes (≈240 in regulation), e.g. from teamTotalsLine.
 * @param {Pick<StatLine,"min"|"fga"|"fta"|"to">} player
 * @param {Pick<StatLine,"min"|"fga"|"fta"|"to">} team
 * @returns {number|null}
 */
export function usageRate(player = {}, team = {}) {
  const vals = [player.min, player.fga, player.fta, player.to, team.min, team.fga, team.fta, team.to];
  if (!vals.every(isNum)) return null;
  const num = 100 * (player.fga + 0.44 * player.fta + player.to) * (team.min / 5);
  const den = player.min * (team.fga + 0.44 * team.fta + team.to);
  return ratio(num, den);
}

/**
 * Hollinger Game Score:
 * PTS + 0.4×FGM − 0.7×FGA − 0.4×(FTA−FTM) + 0.7×ORB + 0.3×DRB + STL + 0.7×AST + 0.7×BLK − 0.4×PF − TOV.
 * Missing fields count as 0; returns null when the line itself is missing. Unrounded.
 * @param {StatLine|null} line
 * @returns {number|null}
 */
export function gameScore(line) {
  if (!line) return null;
  const v = (k) => (isNum(line[k]) ? line[k] : 0);
  return (
    v("pts") +
    0.4 * v("fgm") -
    0.7 * v("fga") -
    0.4 * (v("fta") - v("ftm")) +
    0.7 * v("oreb") +
    0.3 * v("dreb") +
    v("stl") +
    0.7 * v("ast") +
    0.7 * v("blk") -
    0.4 * v("pf") -
    v("to")
  );
}

/**
 * Assist-to-turnover ratio: AST / TOV. Null with zero turnovers.
 * @param {Pick<StatLine,"ast"|"to">} line
 * @returns {number|null}
 */
export function astToRatio({ ast, to } = {}) {
  return ratio(ast, to);
}

/**
 * Share of the team's points: PTS / team PTS. Fraction.
 * @param {number|null} pts
 * @param {number|null} teamPts
 * @returns {number|null}
 */
export function pointsShare(pts, teamPts) {
  return ratio(pts, teamPts);
}
