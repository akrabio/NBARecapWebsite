// Shared ESPN access for the xFG scripts: season windows, polite fetching,
// and a gzipped JSON disk cache under ml/data/ (gitignored, never committed).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DATA = join(ROOT, "ml", "data");

const SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=";
const SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=";
const USER_AGENT = "nba-recap-xfg/1.0";

/** Summary keys kept on disk (`format` is needed by normalizeGame). */
export const KEPT_KEYS = ["header", "boxscore", "plays", "format"];

/** ESPN season types: 2 regular season, 3 playoffs, 5 play-in. */
export const SEASON_TYPES = Object.freeze({ regular: 2, playoffs: 3, playIn: 5 });

// Windows are generous; the scoreboard's season.year/type does the filtering.
export const SEASONS = {
  "2021-22": { year: 2022, start: "2021-10-19", end: "2022-06-17" },
  "2022-23": { year: 2023, start: "2022-10-18", end: "2023-06-13" },
  "2023-24": { year: 2024, start: "2023-10-24", end: "2024-06-18" },
  "2024-25": { year: 2025, start: "2024-10-22", end: "2025-06-23" },
  "2025-26": { year: 2026, start: "2025-10-21", end: "2026-06-21" },
  "2026-27": { year: 2027, start: "2026-10-20", end: "2027-06-21" },
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ymd = (d) => d.toISOString().slice(0, 10).replaceAll("-", "");
export const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

/** Season window as Date objects, with the end clipped to yesterday. */
export function seasonWindow(key) {
  const s = SEASONS[key];
  if (!s) throw new Error(`unknown season ${key} (known: ${Object.keys(SEASONS).join(", ")})`);
  const start = new Date(`${s.start}T12:00:00Z`);
  const end = new Date(Math.min(new Date(`${s.end}T12:00:00Z`).getTime(), addDays(new Date(), -1).getTime()));
  return { ...s, start, end };
}

/**
 * A fetcher that keeps at least `spacingMs` between its own requests and
 * backs off on 429 / 5xx. Give each worker its own fetcher.
 */
export function makeFetcher({ spacingMs = 500, retries = 5 } = {}) {
  let last = 0;
  const f = async (url) => {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const wait = last + spacingMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      f.requests++;
      let res;
      try {
        res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
      } catch (err) {
        if (attempt === retries) throw err;
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      if (res.ok) return res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      throw new Error(`HTTP ${res.status} ${url}`);
    }
    throw new Error(`gave up on ${url}`);
  };
  f.requests = 0;
  return f;
}

export function readGz(file) {
  return JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
}

export function writeGz(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, gzipSync(JSON.stringify(data)));
}

/**
 * Scoreboard events for one date, trimmed to what selection needs. Cached
 * under ml/data/scoreboard/ once every event on the date is completed, so
 * reruns are free and recent dates are refetched until they settle.
 */
export async function scoreboard(fetchJson, date) {
  const file = join(DATA, "scoreboard", `${ymd(date)}.json.gz`);
  if (existsSync(file)) return readGz(file);
  const j = await fetchJson(SCOREBOARD + ymd(date));
  const events = (j.events ?? []).map((e) => ({
    id: e.id,
    season: e.season,
    status: e.competitions?.[0]?.status?.type,
    name: e.shortName,
  }));
  if (events.every((e) => e.status?.completed)) writeGz(file, events);
  return events;
}

/** Raw summary projected to KEPT_KEYS (not cached; callers decide where it goes). */
export async function fetchSummary(fetchJson, id) {
  const j = await fetchJson(SUMMARY + id);
  return Object.fromEntries(KEPT_KEYS.filter((k) => k in j).map((k) => [k, j[k]]));
}
