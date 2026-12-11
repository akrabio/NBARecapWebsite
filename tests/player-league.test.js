import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeZones, zoneTone } from "@/components/player/format";
import {
  LEAGUE_AST_TO,
  LEAGUE_EFG,
  LEAGUE_FT,
  LEAGUE_TS,
  LEAGUE_ZONE_FG,
  computeLeagueShooting,
  getLeagueAverages,
  seasonLabel,
} from "@/lib/player/league";

// ESPN statistics/byteam, 2025-26 regular season, trimmed to the own offensive split.
const BYTEAM = JSON.parse(readFileSync(new URL("./fixtures/player/league-byteam-2026.json", import.meta.url), "utf8"));

describe("computeLeagueShooting (real byteam fixture)", () => {
  it("sums all 30 teams' totals", () => {
    // Hand check: summed totals are PTS 284395, FGM 103227, FGA 219160, 3PM 32717, FTA 57768.
    // TS = 284395 / (2 × (219160 + 0.44 × 57768)) = 284395 / 489149.84 = 0.58140
    // eFG = (103227 + 16358.5) / 219160 = 0.54565
    const result = computeLeagueShooting(BYTEAM);
    expect(result.teams).toBe(30);
    expect(result.ts).toBeCloseTo(0.5814, 4);
    expect(result.efg).toBeCloseTo(0.54565, 4);
    expect(result.astTo).toBeCloseTo(1.938, 3);
    // FT% = 45224 / 57768
    expect(result.ft).toBeCloseTo(0.78286, 4);
  });

  it("returns null with fewer than 30 teams", () => {
    expect(computeLeagueShooting({ ...BYTEAM, teams: BYTEAM.teams.slice(0, 29) })).toBeNull();
  });

  it("returns null when a team's totals are missing", () => {
    const teams = BYTEAM.teams.map((t, i) => (i === 3 ? { ...t, categories: [] } : t));
    expect(computeLeagueShooting({ ...BYTEAM, teams })).toBeNull();
  });

  it("returns null for malformed input", () => {
    expect(computeLeagueShooting(null)).toBeNull();
    expect(computeLeagueShooting({})).toBeNull();
    expect(computeLeagueShooting({ ...BYTEAM, categories: [] })).toBeNull();
  });
});

describe("getLeagueAverages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => {});

  it("uses ESPN totals when the fetch succeeds", async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => BYTEAM }));
    vi.stubGlobal("fetch", fetch);
    const league = await getLeagueAverages(2026);
    expect(league.source).toBe("espn");
    expect(league.season).toBe(2026);
    expect(league.ts).toBeCloseTo(0.5814, 4);
    expect(league.ft).toBeCloseTo(0.78286, 4);
    expect(league.usg).toBe(20);
    expect(league.zones).toBe(LEAGUE_ZONE_FG);
    expect(fetch.mock.calls[0][0]).toContain("season=2026&seasontype=2");
    expect(fetch.mock.calls[0][1]).toEqual({ next: { revalidate: 86400 } });
  });

  it.each([
    ["a rejected fetch", async () => { throw new Error("network down"); }],
    ["an HTTP error", async () => ({ ok: false, status: 503, json: async () => ({}) })],
    ["malformed JSON", async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("bad json"); } })],
    ["an incomplete payload", async () => ({ ok: true, status: 200, json: async () => ({ teams: [] }) })],
  ])("falls back to the constants on %s", async (_, impl) => {
    quiet();
    vi.stubGlobal("fetch", vi.fn(impl));
    await expect(getLeagueAverages(2026)).resolves.toEqual({
      ts: LEAGUE_TS, efg: LEAGUE_EFG, astTo: LEAGUE_AST_TO, ft: LEAGUE_FT, usg: 20, zones: LEAGUE_ZONE_FG, source: "fallback", season: 2026,
    });
  });

  it("falls back on timeout", async () => {
    quiet();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const league = await getLeagueAverages(2026, { timeoutMs: 10 });
    expect(league.source).toBe("fallback");
  });

  it("rejects a season that is not 4 digits without fetching", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const season of [null, undefined, "26", "2026&x=1", 20260]) {
      expect((await getLeagueAverages(season)).source).toBe("fallback");
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("league values threaded to the zone tones", () => {
  it("tones against the passed zones, defaulting to the constants", () => {
    expect(zoneTone("mid", 5, 10)).toBe("hot"); // 0.50 vs 0.42
    expect(zoneTone("mid", 5, 10, { ...LEAGUE_ZONE_FG, mid: 0.5 })).toBe("avg");
    const zones = normalizeZones([{ key: "mid", made: 5, att: 10 }], { ...LEAGUE_ZONE_FG, mid: 0.6 });
    expect(zones.find((z) => z.key === "mid").tone).toBe("cold");
  });

  it("labels seasons", () => {
    expect(seasonLabel(2026)).toBe("2025-26");
    expect(seasonLabel(null)).toBe("2025-26");
  });
});
