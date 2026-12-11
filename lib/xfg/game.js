// Team expected score for the recap card (docs/xfg-ui-plan.md §3.1–3.3).
//
// `getGameXfg(summary, deps)` is pure apart from the injected free-throw rate
// fetch; `getXfgResponse(gameId, deps)` turns a route param into
// `{ status, headers, body }` for GET /api/xfg/[gameId], in the same
// thin-route/service shape as lib/player/season.js. No Next.js imports, and
// the model is passed in: only server modules import lib/xfg/model.json.
//
// Expected score = expected FG points (the model) + expected FT points (this
// game's FTA × each shooter's season FT% before the game, shrunk toward the
// league rate) + the points of any made field goals ESPN gave no location for
// (counted at face value, so they move neither side).

import { FINISHED_GAME_CACHE, fetchEspnSummary, isEspnId } from "../espn.js";
import { LEAGUE_FT } from "../player/league.js";
import { computeSeasonTotals, fetchEspnGamelog } from "../player/season.js";
import { scoreGame } from "./score.js";

/** Prior weight, in attempts, of the league FT% in a shooter's rate. */
export const FT_PRIOR_ATTEMPTS = 30;
/** Hide the card when more than this share of a team's box FGA has no usable location. */
export const MAX_MISSING_FGA_SHARE = 0.05;
const FT_FETCH_CONCURRENCY = 4;
const FT_FETCH_TIMEOUT_MS = 5000;

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const round = (v, digits = 3) => (isNum(v) ? Math.round(v * 10 ** digits) / 10 ** digits : null);

/** Shrunk FT%: `(ftm + K·league) / (fta + K)`. A 2-for-2 shooter stays near the league rate. */
export function shrinkFtRate(ftm, fta, league = LEAGUE_FT, k = FT_PRIOR_ATTEMPTS) {
  const m = isNum(ftm) && ftm >= 0 ? ftm : 0;
  const a = isNum(fta) && fta >= m ? fta : m;
  return (m + k * league) / (a + k);
}

function madeAttempted(value) {
  const [made, att] = String(value ?? "").split("-").map(Number);
  return Number.isFinite(made) && Number.isFinite(att) ? [made, att] : [0, 0];
}

/**
 * Per-team box lines from the summary: FGM/FGA and each player's FTM/FTA.
 * @returns {Map<string, { fgm: number, fga: number, ftm: number, fta: number, players: { id: string, ftm: number, fta: number }[] }>}
 */
export function boxLines(summary) {
  const out = new Map();
  for (const team of summary?.boxscore?.players || []) {
    const teamId = String(team?.team?.id ?? "");
    const block = team?.statistics?.[0];
    const keys = block?.keys || block?.names || [];
    const fgAt = keys.indexOf("fieldGoalsMade-fieldGoalsAttempted");
    const ftAt = keys.indexOf("freeThrowsMade-freeThrowsAttempted");
    if (!teamId || fgAt < 0 || ftAt < 0) continue;
    const line = { fgm: 0, fga: 0, ftm: 0, fta: 0, players: [] };
    for (const row of block.athletes || []) {
      const id = String(row?.athlete?.id ?? "");
      if (!id || !Array.isArray(row.stats) || row.didNotPlay) continue;
      const [fgm, fga] = madeAttempted(row.stats[fgAt]);
      const [ftm, fta] = madeAttempted(row.stats[ftAt]);
      line.fgm += fgm;
      line.fga += fga;
      line.ftm += ftm;
      line.fta += fta;
      if (fta > 0) line.players.push({ id, ftm, fta });
    }
    out.set(teamId, line);
  }
  return out;
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Season FT made/attempted before this game, per player, from ESPN's game logs
 * (cached 6 h by fetchEspnGamelog). Never throws: a failed or empty log is null.
 * @returns {Promise<Map<string, { ftm: number, fta: number } | null>>}
 */
export async function fetchSeasonFt(playerIds, { seasonYear, seasonType, eventId, date }, { fetchGamelog = fetchEspnGamelog, timeoutMs = FT_FETCH_TIMEOUT_MS } = {}) {
  const rows = await mapLimit(playerIds, FT_FETCH_CONCURRENCY, async (id) => {
    try {
      const log = await withTimeout(Promise.resolve().then(() => fetchGamelog(id, seasonYear)), timeoutMs);
      const t = computeSeasonTotals(log, { type: seasonType, before: eventId, date });
      return [id, t && t.gp > 0 ? { ftm: t.ftm, fta: t.fta } : null];
    } catch {
      return [id, null];
    }
  });
  return new Map(rows);
}

/**
 * Team xFG and expected score for a finished game, or `{ hidden }` with the reason.
 * @param {object} summary  ESPN summary
 * @param {{ model: object, leagueFt?: number, fetchFt?: typeof fetchSeasonFt }} deps
 */
export async function getGameXfg(summary, { model, leagueFt = LEAGUE_FT, fetchFt = fetchSeasonFt }) {
  const competition = summary?.header?.competitions?.[0];
  if (!competition?.status?.type?.completed) return { hidden: "live" };

  const competitors = competition.competitors || [];
  const box = boxLines(summary);
  const sides = ["away", "home"].map((side) => competitors.find((c) => c?.homeAway === side));
  if (sides.some((c) => !c || !box.has(String(c.id)))) return { hidden: "no_box" };

  const scored = scoreGame(summary, model);

  const ftPlayers = sides.flatMap((c) => box.get(String(c.id)).players.map((p) => p.id));
  const season = await fetchFt(ftPlayers, {
    seasonYear: summary.header?.season?.year,
    seasonType: summary.header?.season?.type,
    eventId: String(summary.header?.id ?? competition.id ?? ""),
    date: competition.date,
  });

  const teams = {};
  for (const [i, side] of ["away", "home"].entries()) {
    const teamId = String(sides[i].id);
    const line = box.get(teamId);
    const shots = scored.shots.filter((s) => s.teamId === teamId);
    // ESPN's box FGA leaves out missed heaves; compare like with like.
    const counted = shots.filter((s) => !(s.heave && !s.made));
    const missing = line.fga - counted.length;
    if (Math.abs(missing) > MAX_MISSING_FGA_SHARE * line.fga) return { hidden: "coverage" };

    const fgPts = shots.reduce((a, s) => a + (s.made ? s.value : 0), 0);
    const xFgPts = shots.reduce((a, s) => a + s.xpts, 0);
    let fromSeason = 0;
    const xFtPts = line.players.reduce((a, p) => {
      const t = season.get(p.id);
      if (t) fromSeason++;
      return a + p.fta * shrinkFtRate(t?.ftm, t?.fta, leagueFt);
    }, 0);

    const score = Number(sides[i].score);
    const unlocated = score - fgPts - line.ftm; // made FGs without a location
    if (!isNum(score) || unlocated < 0 || unlocated > 3 * Math.max(missing, 0)) return { hidden: "score_mismatch" };
    const xScore = xFgPts + xFtPts + unlocated;

    teams[side] = {
      teamId,
      fga: line.fga,
      fgm: line.fgm,
      fgPct: line.fga ? round(line.fgm / line.fga, 4) : null,
      xfgPct: counted.length ? round(counted.reduce((a, s) => a + s.xfg, 0) / counted.length, 4) : null,
      fgPts,
      xFgPts: round(xFgPts),
      fta: line.fta,
      ftPts: line.ftm,
      xFtPts: round(xFtPts),
      score,
      xScore: round(xScore),
      diff: round(score - xScore),
      ftRates: { season: fromSeason, league: line.players.length - fromSeason },
    };
  }
  return { modelVersion: scored.modelVersion, teams };
}

const ERRORS = Object.freeze({
  invalid_params: { status: 400, message: "A numeric ESPN game ID is required" },
  not_found: { status: 404, message: "Game not found" },
  upstream_failed: { status: 502, message: "Game data source is unavailable" },
});

function errorResponse(code) {
  const { status, message } = ERRORS[code];
  return { status, headers: { "Cache-Control": "no-store" }, body: { error: code, message } };
}

/**
 * @param {string} gameId  untrusted route value
 * @param {{ model: object, fetchSummary?: typeof fetchEspnSummary, getLeagueFt?: (seasonYear) => Promise<number>, fetchFt?: typeof fetchSeasonFt }} deps
 * @returns {Promise<{ status: number, headers: Record<string, string>, body: object }>}
 */
export async function getXfgResponse(gameId, { model, fetchSummary = fetchEspnSummary, getLeagueFt = async () => LEAGUE_FT, fetchFt } = {}) {
  if (!isEspnId(gameId)) return errorResponse("invalid_params");
  let summary;
  try {
    summary = await fetchSummary(gameId);
  } catch (error) {
    console.error(`[xfg] summary failed for ${gameId}: ${error?.name || "Error"}`);
    return errorResponse("upstream_failed");
  }
  if (!summary) return errorResponse("not_found");

  const leagueFt = await getLeagueFt(summary.header?.season?.year);
  const body = await getGameXfg(summary, { model, leagueFt, ...(fetchFt ? { fetchFt } : {}) });
  if (body.hidden && body.hidden !== "live") console.warn(`[xfg] ${gameId} hidden: ${body.hidden}`);
  const headers = body.hidden === "live" ? { "Cache-Control": "no-store" } : FINISHED_GAME_CACHE;
  return { status: 200, headers, body };
}
