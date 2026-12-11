// Player season averages for the box-score player page (docs/player-page-plan.md §6).
//
// `getSeasonAverages(params, deps)` turns untrusted query values into
// `{ status, headers, body }` for `GET /api/player-season/[athleteId]`, in the
// same thin-route/service shape as lib/replay/service.js: no Next.js imports,
// so tests drive it with a mocked fetch.
//
// Source: ESPN's athlete game log, which lists every game of a season grouped
// by season type (`seasonTypes[].categories[].events[]`, each `{ eventId,
// stats[] }` with stats in the order of the top-level `names`) plus an
// `events{}` map keyed by event id carrying `gameDate` and `eventNote`.
// Season types carry no numeric id, only a display name such as
// "2025-26 Regular Season", so the regular season is matched by name.
//
// Outcomes:
//   200 averages / { gp: 0 } → FINISHED_GAME_CACHE (prior games never change)
//   400 invalid params       → no-store
//   404 ESPN 4xx             → no-store
//   502 ESPN 5xx / bad JSON  → no-store
//   504 timeout              → no-store

import { FINISHED_GAME_CACHE, isEspnId } from "../espn.js";

const GAMELOG_URL = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/";
const GAMELOG_REVALIDATE = 6 * 60 * 60;

/** Upstream wait before answering 504 (the fetch is left to finish and fill Next's data cache). */
export const SEASON_UPSTREAM_TIMEOUT_MS = 5000;

const REGULAR_SEASON = 2;
const POSTSEASON = 3;

// Games listed under the regular season that do not count toward its stats.
const NON_COUNTING_NOTE = /all-star|nba cup\s*-\s*(final|championship)/i;

const ERRORS = Object.freeze({
  invalid_params: { status: 400, message: "Invalid athlete, season, type, game or date" },
  not_found: { status: 404, message: "Player game log not found" },
  upstream_failed: { status: 502, message: "Player data source is unavailable" },
  upstream_timeout: { status: 504, message: "Player data source timed out" },
});

function errorResponse(code) {
  const { status, message } = ERRORS[code];
  return { status, headers: { "Cache-Control": "no-store" }, body: { error: code, message } };
}

class UpstreamTimeout extends Error {}

function withTimeout(promise, ms) {
  if (!(ms > 0) || !Number.isFinite(ms)) return promise;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new UpstreamTimeout()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Resolves to the game-log JSON, or null when ESPN answers with a 4xx. */
export async function fetchEspnGamelog(athleteId, season) {
  const url = `${GAMELOG_URL}${athleteId}/gamelog?season=${season}`;
  const response = await fetch(url, { next: { revalidate: GAMELOG_REVALIDATE } });
  if (response.status >= 400 && response.status < 500) return null;
  if (!response.ok) throw new Error(`ESPN gamelog request failed: ${response.status}`);
  return response.json();
}

const round1 = (n) => Math.round(n * 10) / 10;
const pct = (made, att) => (att > 0 ? round1((made / att) * 100) : null);

function madeAttempted(value) {
  const [made, att] = String(value ?? "").split("-").map(Number);
  return Number.isFinite(made) && Number.isFinite(att) ? [made, att] : [0, 0];
}

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Pure: season totals from a game log over the games before the current one,
 * under the same rules as computeSeasonAverages (which averages them).
 * Null when the log has no usable regular season.
 *
 * @param {object} gamelog  ESPN game-log JSON
 * @param {{ type: number, before?: string, date?: string }} opts
 * @returns {{ gp: number, min: number, pts: number, reb: number, ast: number, stl: number, blk: number, to: number, pf: number,
 *   fgm: number, fga: number, tpm: number, tpa: number, ftm: number, fta: number } | null}
 */
export function computeSeasonTotals(gamelog, { type, before, date } = {}) {
  const fullRegularSeason = Number(type) === POSTSEASON;
  const names = Array.isArray(gamelog?.names) ? gamelog.names : [];
  const idx = (name) => names.indexOf(name);
  const col = {
    min: idx("minutes"),
    fg: idx("fieldGoalsMade-fieldGoalsAttempted"),
    tp: idx("threePointFieldGoalsMade-threePointFieldGoalsAttempted"),
    ft: idx("freeThrowsMade-freeThrowsAttempted"),
    reb: idx("totalRebounds"),
    ast: idx("assists"),
    stl: idx("steals"),
    blk: idx("blocks"),
    to: idx("turnovers"),
    pf: idx("fouls"),
    pts: idx("points"),
  };
  if (Object.values(col).some((i) => i < 0)) return null;

  const regular = (gamelog.seasonTypes || []).find((st) => /regular season/i.test(st?.displayName || ""));
  if (!regular) return null;

  const cutoff = !fullRegularSeason && date ? Date.parse(date) : NaN;
  const eventsById = gamelog.events || {};
  const seen = new Set();
  const t = { gp: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };

  for (const category of regular.categories || []) {
    for (const event of category?.events || []) {
      const id = String(event?.eventId ?? "");
      if (!id || seen.has(id) || !Array.isArray(event.stats)) continue;
      seen.add(id);
      if (before && id === String(before)) continue;
      const meta = eventsById[id] || {};
      if (NON_COUNTING_NOTE.test(meta.eventNote || "")) continue;
      if (!Number.isNaN(cutoff)) {
        const played = Date.parse(meta.gameDate || "");
        if (Number.isNaN(played) || played >= cutoff) continue;
      }

      const s = event.stats;
      const [fgm, fga] = madeAttempted(s[col.fg]);
      const [tpm, tpa] = madeAttempted(s[col.tp]);
      const [ftm, fta] = madeAttempted(s[col.ft]);
      t.gp += 1;
      t.min += num(s[col.min]);
      t.pts += num(s[col.pts]);
      t.reb += num(s[col.reb]);
      t.ast += num(s[col.ast]);
      t.stl += num(s[col.stl]);
      t.blk += num(s[col.blk]);
      t.to += num(s[col.to]);
      t.pf += num(s[col.pf]);
      t.fgm += fgm;
      t.fga += fga;
      t.tpm += tpm;
      t.tpa += tpa;
      t.ftm += ftm;
      t.fta += fta;
    }
  }

  return t;
}

/**
 * Pure: averages from a game log over the games before the current one.
 * Regular-season game (type 2): regular-season games dated before `date`,
 * never counting `before`. Playoff game (type 3): the full regular season.
 *
 * @param {object} gamelog  ESPN game-log JSON
 * @param {{ type: number, before?: string, date?: string }} opts
 * @returns {{ gp: number, pts?: number, reb?: number, ast?: number, stl?: number, blk?: number, to?: number, pf?: number, fgPct?: number|null, tpPct?: number|null, ftPct?: number|null, min?: number, fullRegularSeason: boolean }}
 */
export function computeSeasonAverages(gamelog, opts = {}) {
  const fullRegularSeason = Number(opts.type) === POSTSEASON;
  const t = computeSeasonTotals(gamelog, opts);
  if (!t || t.gp === 0) return { gp: 0, fullRegularSeason };
  return {
    gp: t.gp,
    pts: round1(t.pts / t.gp),
    reb: round1(t.reb / t.gp),
    ast: round1(t.ast / t.gp),
    stl: round1(t.stl / t.gp),
    blk: round1(t.blk / t.gp),
    to: round1(t.to / t.gp),
    pf: round1(t.pf / t.gp),
    fgPct: pct(t.fgm, t.fga),
    tpPct: pct(t.tpm, t.tpa),
    ftPct: pct(t.ftm, t.fta),
    min: round1(t.min / t.gp),
    fullRegularSeason,
  };
}

/** Validates raw query values; returns normalized params or null. */
export function parseSeasonParams({ athleteId, season, type, before, date } = {}) {
  if (typeof athleteId !== "string" || !isEspnId(athleteId)) return null;
  if (typeof season !== "string" || !/^\d{4}$/.test(season)) return null;
  const typeNum = Number(type);
  if (typeof type !== "string" || (typeNum !== REGULAR_SEASON && typeNum !== POSTSEASON)) return null;
  if (typeof before !== "string" || !isEspnId(before)) return null;
  if (typeof date !== "string" || !date || Number.isNaN(Date.parse(date))) return null;
  return { athleteId, season, type: typeNum, before, date };
}

const logFailure = (label, athleteId, error) => console.error(`[player-season] ${label} for ${athleteId}: ${error?.name || "Error"}`);

/**
 * @param {{ athleteId: string, season: string|null, type: string|null, before: string|null, date: string|null }} raw  untrusted route values
 * @param {{ fetchGamelog?: typeof fetchEspnGamelog, timeoutMs?: number }} [deps]
 * @returns {Promise<{ status: number, headers: Record<string, string>, body: object }>}
 */
export async function getSeasonAverages(raw, { fetchGamelog = fetchEspnGamelog, timeoutMs = SEASON_UPSTREAM_TIMEOUT_MS } = {}) {
  const params = parseSeasonParams(raw);
  if (!params) return errorResponse("invalid_params");

  let gamelog;
  try {
    gamelog = await withTimeout(Promise.resolve().then(() => fetchGamelog(params.athleteId, params.season)), timeoutMs);
  } catch (error) {
    if (error instanceof UpstreamTimeout) {
      logFailure("upstream timeout", params.athleteId, error);
      return errorResponse("upstream_timeout");
    }
    logFailure("upstream failure", params.athleteId, error);
    return errorResponse("upstream_failed");
  }
  if (gamelog == null) return errorResponse("not_found");
  if (typeof gamelog !== "object" || Array.isArray(gamelog)) {
    logFailure("upstream non-object gamelog", params.athleteId, null);
    return errorResponse("upstream_failed");
  }

  return {
    status: 200,
    headers: { ...FINISHED_GAME_CACHE },
    body: computeSeasonAverages(gamelog, params),
  };
}
