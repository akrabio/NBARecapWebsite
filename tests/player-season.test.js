import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeSeasonAverages, parseSeasonParams } from "@/lib/player/season";

// Brandon Ingram, 2025-26 (ESPN game log; `links` stripped to keep it small).
const GAMELOG = JSON.parse(readFileSync(new URL("./fixtures/player/gamelog-3913176-2026.json", import.meta.url), "utf8"));
const GAME_ID = "401810062"; // TOR @ BKN, tests/fixtures/replay/401810062.json
const GAME_DATE = "2025-11-12T00:30Z";

describe("computeSeasonAverages (real game-log fixture)", () => {
  it("averages regular-season games before the date, excluding the current game", () => {
    expect(computeSeasonAverages(GAMELOG, { type: 2, before: GAME_ID, date: GAME_DATE })).toEqual({
      gp: 10, pts: 21, reb: 6.3, ast: 4, stl: 0.8, blk: 0.6, to: 2.7, pf: 3, min: 33.2, fgPct: 51, tpPct: 31.7, ftPct: 90.2, fullRegularSeason: false,
    });
  });

  it("excludes the current game even when the date would include it", () => {
    const later = computeSeasonAverages(GAMELOG, { type: 2, before: GAME_ID, date: "2025-11-12T06:00Z" });
    expect(later.gp).toBe(10);
    const withIt = computeSeasonAverages(GAMELOG, { type: 2, before: "1", date: "2025-11-12T06:00Z" });
    expect(withIt.gp).toBe(11);
  });

  it("returns { gp: 0 } for the first game of the season", () => {
    expect(computeSeasonAverages(GAMELOG, { type: 2, before: "401809935", date: "2025-10-22T23:30Z" })).toEqual({ gp: 0, fullRegularSeason: false });
  });

  it("uses the full regular season for a playoff game, skipping All-Star games and postseason/preseason", () => {
    // Matches ESPN's own regular-season averages row (77 GP; 79 listed incl. 2 All-Star games).
    expect(computeSeasonAverages(GAMELOG, { type: 3, before: "401869380", date: "2026-04-29T23:30Z" })).toEqual({
      gp: 77, pts: 21.5, reb: 5.6, ast: 3.7, stl: 0.8, blk: 0.7, to: 2.4, pf: 1.9, min: 33.8, fgPct: 47.7, tpPct: 38.2, ftPct: 82, fullRegularSeason: true,
    });
  });

  it("computes percentages from totals, not by averaging per-game percentages", () => {
    const log = {
      names: GAMELOG.names,
      events: { 1: { gameDate: "2025-10-01T00:00Z" }, 2: { gameDate: "2025-10-02T00:00Z" } },
      seasonTypes: [{
        displayName: "2025-26 Regular Season",
        categories: [{ events: [
          { eventId: "1", stats: ["30", "1-1", "100.0", "0-0", "0.0", "1-1", "100.0", "1", "1", "0", "0", "0", "0", "3"] },
          { eventId: "2", stats: ["30", "1-9", "11.1", "1-3", "33.3", "0-3", "0.0", "2", "2", "0", "0", "0", "0", "3"] },
        ] }],
      }],
    };
    const r = computeSeasonAverages(log, { type: 2, before: "9", date: "2025-11-01T00:00Z" });
    expect(r.fgPct).toBe(20); // 2/10, not (100 + 11.1) / 2
    expect(r.tpPct).toBe(33.3);
    expect(r.ftPct).toBe(25);
    expect(r).toMatchObject({ gp: 2, pts: 3, reb: 1.5, ast: 1.5, min: 30 });
  });

  it("returns null percentages with no attempts and gp 0 for unusable logs", () => {
    const log = {
      names: GAMELOG.names,
      events: { 1: { gameDate: "2025-10-01T00:00Z" } },
      seasonTypes: [{ displayName: "Regular Season", categories: [{ events: [{ eventId: "1", stats: ["5", "0-0", "0", "0-0", "0", "0-0", "0", "0", "0", "0", "0", "0", "0", "0"] }] }] }],
    };
    expect(computeSeasonAverages(log, { type: 2, before: "9", date: "2025-11-01T00:00Z" })).toMatchObject({ gp: 1, fgPct: null, tpPct: null, ftPct: null });
    expect(computeSeasonAverages({}, { type: 2 })).toEqual({ gp: 0, fullRegularSeason: false });
    expect(computeSeasonAverages(null, { type: 3 })).toEqual({ gp: 0, fullRegularSeason: true });
  });
});

describe("parseSeasonParams", () => {
  const ok = { athleteId: "3913176", season: "2026", type: "2", before: GAME_ID, date: GAME_DATE };
  it("accepts valid params", () => {
    expect(parseSeasonParams(ok)).toEqual({ ...ok, type: 2 });
    expect(parseSeasonParams({ ...ok, type: "3" }).type).toBe(3);
  });
  it.each([
    ["athleteId", "abc"], ["season", "26"], ["season", null], ["type", "1"], ["type", "4"], ["type", null],
    ["before", "x1"], ["before", null], ["date", "not-a-date"], ["date", null],
  ])("rejects %s=%s", (key, value) => {
    expect(parseSeasonParams({ ...ok, [key]: value })).toBeNull();
  });
});
