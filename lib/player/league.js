// League-average reference values for the player page.
//
// TS%, eFG% and AST/TO come from ESPN's season team totals (getLeagueAverages), fetched
// per season and cached for a day. The constants below are the FALLBACK values,
// used when that request fails, times out or returns something unusable.
//
// Fallback season: NBA 2025-26 regular season, approximate league averages.
// Source: NBA.com/stats league dashboards (shooting by zone, advanced team totals)
// and Basketball-Reference league averages, rounded.
// Dated: 2026-12-01. Refresh once a season.
//
// Zone FG% is always the constant below (ESPN has no league zone splits): check it
// against NBA.com's league shooting-by-zone splits once a season.
//
// Units match lib/player/metrics.js: shooting values are fractions, USG% is a percentage.

export const LEAGUE_SEASON = "2025-26";
export const LEAGUE_UPDATED = "2026-12-01";

/** FG% by zone. Keys match the payload's zones[].key (rim: 2PA under 8 ft; mid: other 2PA). */
export const LEAGUE_ZONE_FG = Object.freeze({
  rim: 0.63,
  mid: 0.42,
  corner3: 0.385,
  ab3: 0.355,
});

/** True shooting %, fraction (fallback). */
export const LEAGUE_TS = 0.578;

/** Effective FG %, fraction (fallback). */
export const LEAGUE_EFG = 0.545;

/** Assists per turnover, league-wide (fallback). */
export const LEAGUE_AST_TO = 1.94; // 2025-26, from ESPN team totals

/** Free-throw %, fraction (fallback): 45,224 of 57,768 in ESPN's 2025-26 team totals. */
export const LEAGUE_FT = 0.783;

/** Usage rate, percentage: the average by definition (five players share 100%). */
export const LEAGUE_USG = 20;

const BYTEAM_URL = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam";
const LEAGUE_REVALIDATE = 24 * 60 * 60;
export const LEAGUE_TIMEOUT_MS = 5000;
const NBA_TEAMS = 30;
const OWN_SPLIT = "0"; // team categories also carry the opponents' split ("900")

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * League TS%, eFG%, AST/TO and FT% from ESPN's season team totals (statistics/byteam), summing
 * every team's own offensive totals. Pure. Null when fewer than 30 teams carry
 * complete totals or the result is not a sane fraction.
 * FT% is null when the payload has no free throws made (the other values don't need it).
 * @returns {{ ts: number, efg: number, astTo: number, ft: number|null, teams: number } | null}
 */
export function computeLeagueShooting(byteamJson) {
  const names = (byteamJson?.categories || []).find((c) => c?.name === "offensive" && Array.isArray(c.names))?.names;
  if (!names) return null;
  const keys = ["points", "fieldGoalsMade", "fieldGoalsAttempted", "threePointFieldGoalsMade", "freeThrowsAttempted", "assists", "turnovers"];
  const idx = keys.map((k) => names.indexOf(k));
  if (idx.some((i) => i < 0)) return null;

  const ftmAt = names.indexOf("freeThrowsMade");
  const sum = keys.map(() => 0);
  let ftm = ftmAt < 0 ? NaN : 0;
  let teams = 0;
  for (const team of byteamJson?.teams || []) {
    const own = (team?.categories || []).find((c) => c?.name === "offensive" && String(c.splitId ?? OWN_SPLIT) === OWN_SPLIT);
    const values = idx.map((i) => own?.values?.[i]);
    if (!values.every(isNum)) continue;
    values.forEach((v, i) => (sum[i] += v));
    ftm += isNum(own.values[ftmAt]) ? own.values[ftmAt] : NaN;
    teams += 1;
  }
  if (teams < NBA_TEAMS) return null;

  const [pts, fgm, fga, tpm, fta, ast, tov] = sum;
  if (!(fga > 0) || !(tov > 0)) return null;
  const ts = pts / (2 * (fga + 0.44 * fta));
  const efg = (fgm + 0.5 * tpm) / fga;
  const astTo = ast / tov;
  if (!(ts > 0 && ts < 1 && efg > 0 && efg < 1 && astTo > 0 && astTo < 10)) return null;
  const ft = fta > 0 && ftm / fta > 0.5 && ftm / fta < 1 ? ftm / fta : null;
  return { ts, efg, astTo, ft, teams };
}

function fallback(season) {
  return { ts: LEAGUE_TS, efg: LEAGUE_EFG, astTo: LEAGUE_AST_TO, ft: LEAGUE_FT, usg: LEAGUE_USG, zones: LEAGUE_ZONE_FG, source: "fallback", season };
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("ESPN league totals timed out")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function fetchByteam(season) {
  const url = `${BYTEAM_URL}?season=${season}&seasontype=2`;
  const response = await fetch(url, { next: { revalidate: LEAGUE_REVALIDATE } });
  if (!response.ok) throw new Error(`ESPN league totals request failed: ${response.status}`);
  return response.json();
}

/**
 * League reference values for one ESPN season year (e.g. 2026 = 2025-26). Never
 * throws: any failure falls back to the constants above (source "fallback").
 * @param {number|string} season
 * @param {{ timeoutMs?: number }} [options]
 */
export async function getLeagueAverages(season, { timeoutMs = LEAGUE_TIMEOUT_MS } = {}) {
  const year = /^\d{4}$/.test(String(season ?? "")) ? Number(season) : null;
  if (year === null) return fallback(null);
  try {
    // The race leaves a slow fetch running so it can still fill the data cache.
    const json = await withTimeout(fetchByteam(year), timeoutMs);
    const shooting = computeLeagueShooting(json);
    if (!shooting) return fallback(year);
    return { ts: shooting.ts, efg: shooting.efg, astTo: shooting.astTo, ft: shooting.ft ?? LEAGUE_FT, usg: LEAGUE_USG, zones: LEAGUE_ZONE_FG, source: "espn", season: year };
  } catch (error) {
    console.warn(`League averages unavailable for ${year}: ${error?.message || error}`);
    return fallback(year);
  }
}

/** ESPN season year → "2025-26". Falls back to the constants' season. */
export function seasonLabel(year) {
  return Number.isInteger(year) ? `${year - 1}-${String(year % 100).padStart(2, "0")}` : LEAGUE_SEASON;
}
