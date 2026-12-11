import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { xfgVerdict } from "@/components/game/xfgVerdict";
import { FINISHED_GAME_CACHE } from "@/lib/espn";
import { LEAGUE_FT } from "@/lib/player/league";
import { computeSeasonTotals } from "@/lib/player/season";
import { boxLines, fetchSeasonFt, getGameXfg, getXfgResponse, shrinkFtRate } from "@/lib/xfg/game";
import model from "@/lib/xfg/model.json";

const dir = new URL("./fixtures/replay/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf8"));
const load = (id) => JSON.parse(readFileSync(new URL(manifest.fixtures[id].file, dir), "utf8"));
const GAMELOG = JSON.parse(readFileSync(new URL("./fixtures/player/gamelog-3913176-2026.json", import.meta.url), "utf8"));

const noSeason = async (ids) => new Map(ids.map((id) => [id, null]));
const competitor = (s, side) => s.header.competitions[0].competitors.find((c) => c.homeAway === side);

describe("shrinkFtRate", () => {
  it("pulls small samples to the league rate", () => {
    expect(shrinkFtRate(2, 2, 0.78, 30)).toBeCloseTo((2 + 30 * 0.78) / 32, 12); // ≈ 0.794
    expect(shrinkFtRate(0, 0, 0.78)).toBeCloseTo(0.78, 12);
    expect(shrinkFtRate(undefined, undefined, 0.78)).toBeCloseTo(0.78, 12);
  });

  it("keeps a large sample near the shooter's own rate", () => {
    expect(Math.abs(shrinkFtRate(200, 250, 0.78) - 0.8)).toBeLessThan(0.01);
    expect(Math.abs(shrinkFtRate(150, 250, 0.78) - 0.6)).toBeLessThan(0.025);
  });
});

describe("boxLines", () => {
  it("reads each team's FG and each free-throw shooter from the box score", () => {
    const s = load("401810062");
    const box = boxLines(s);
    expect(box.size).toBe(2);
    const home = box.get(String(competitor(s, "home").id));
    expect(home.fga).toBeGreaterThan(60);
    expect(home.players.every((p) => p.fta > 0 && p.ftm <= p.fta)).toBe(true);
    expect(home.players.reduce((a, p) => a + p.fta, 0)).toBe(home.fta);
  });
});

describe("getGameXfg over the replay fixtures", () => {
  const ids = readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.replace(".json", ""));

  it("adds up: actual score = FG points + FT points + unlocated makes, and xScore = xFG + xFT + the same", async () => {
    for (const id of ids) {
      const s = load(id);
      const r = await getGameXfg(s, { model, fetchFt: noSeason });
      expect(r.hidden, id).toBeUndefined();
      for (const side of ["away", "home"]) {
        const t = r.teams[side];
        expect(t.score, id).toBe(Number(competitor(s, side).score));
        const unlocated = t.score - t.fgPts - t.ftPts;
        expect(unlocated).toBeGreaterThanOrEqual(0);
        expect(t.xScore).toBeCloseTo(t.xFgPts + t.xFtPts + unlocated, 2);
        expect(t.diff).toBeCloseTo(t.score - t.xScore, 2);
        expect(t.xFtPts).toBeCloseTo(t.fta * LEAGUE_FT, 2); // every shooter on the league rate here
        expect(t.xfgPct).toBeGreaterThan(0.3);
        expect(t.xfgPct).toBeLessThan(0.65);
      }
    }
  });

  it("uses each shooter's season rate when the game log has one", async () => {
    const s = load("401810062");
    const rich = async (ids) => new Map(ids.map((id) => [id, { ftm: 450, fta: 500 }])); // 90%
    const r = await getGameXfg(s, { model, fetchFt: rich });
    const base = await getGameXfg(s, { model, fetchFt: noSeason });
    expect(r.teams.home.xFtPts).toBeGreaterThan(base.teams.home.xFtPts);
    expect(r.teams.home.ftRates.league).toBe(0);
    expect(base.teams.home.ftRates.season).toBe(0);
  });

  it("passes the season, game id and date to the FT lookup", async () => {
    const s = load("401810062");
    const fetchFt = vi.fn(noSeason);
    await getGameXfg(s, { model, fetchFt });
    const [ids, ctx] = fetchFt.mock.calls[0];
    expect(ids.length).toBeGreaterThan(4);
    expect(ctx).toMatchObject({ seasonYear: s.header.season.year, seasonType: s.header.season.type, eventId: "401810062" });
    expect(Date.parse(ctx.date)).not.toBeNaN();
  });

  it("hides a live game", async () => {
    const s = load("401810062");
    s.header.competitions[0].status.type.completed = false;
    expect(await getGameXfg(s, { model, fetchFt: noSeason })).toEqual({ hidden: "live" });
  });

  it("hides a game when too many shots have no location", async () => {
    const s = load("401810062");
    let n = 0;
    for (const p of s.plays) if (p.shootingPlay && p.pointsAttempted > 1 && n++ < 12) delete p.coordinate;
    expect(await getGameXfg(s, { model, fetchFt: noSeason })).toEqual({ hidden: "coverage" });
  });

  it("hides a game whose score doesn't reconcile with its shots", async () => {
    const s = load("401810062");
    competitor(s, "home").score = "180";
    expect(await getGameXfg(s, { model, fetchFt: noSeason })).toEqual({ hidden: "score_mismatch" });
  });
});

describe("fetchSeasonFt", () => {
  it("totals the season before the game and survives failures", async () => {
    const fetchGamelog = vi.fn(async (id) => {
      if (id === "bad") throw new Error("down");
      return id === "3913176" ? GAMELOG : null;
    });
    const ctx = { seasonYear: 2026, seasonType: 2, eventId: "401810062", date: "2025-11-12T06:00Z" };
    const out = await fetchSeasonFt(["3913176", "bad", "missing"], ctx, { fetchGamelog });
    const t = computeSeasonTotals(GAMELOG, { type: 2, before: "401810062", date: ctx.date });
    expect(out.get("3913176")).toEqual({ ftm: t.ftm, fta: t.fta });
    expect(out.get("bad")).toBeNull();
    expect(out.get("missing")).toBeNull();
  });

  it("gives up on a slow game log", async () => {
    const out = await fetchSeasonFt(["1"], { seasonYear: 2026 }, { fetchGamelog: () => new Promise(() => {}), timeoutMs: 10 });
    expect(out.get("1")).toBeNull();
  });
});

describe("getXfgResponse", () => {
  afterEach(() => vi.restoreAllMocks());

  it("answers a finished game with the team numbers and the finished-game cache", async () => {
    const res = await getXfgResponse("401810062", { model, fetchSummary: async () => load("401810062"), fetchFt: noSeason });
    expect(res.status).toBe(200);
    expect(res.headers).toEqual(FINISHED_GAME_CACHE);
    expect(Object.keys(res.body.teams)).toEqual(["away", "home"]);
    expect(res.body.modelVersion).toBe(model.version);
    expect(JSON.stringify(res.body).length).toBeLessThan(1500);
  });

  it("never caches a live game", async () => {
    const s = load("401810062");
    s.header.competitions[0].status.type.completed = false;
    const res = await getXfgResponse("401810062", { model, fetchSummary: async () => s, fetchFt: noSeason });
    expect(res.body).toEqual({ hidden: "live" });
    expect(res.headers["Cache-Control"]).toBe("no-store");
  });

  it("rejects a bad id, and reports a missing game or a failed upstream", async () => {
    expect((await getXfgResponse("abc", { model })).status).toBe(400);
    expect((await getXfgResponse("1", { model, fetchSummary: async () => null })).status).toBe(404);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await getXfgResponse("1", { model, fetchSummary: async () => { throw new Error("503"); } });
    expect(failed.status).toBe(502);
    expect(failed.headers["Cache-Control"]).toBe("no-store");
  });
});

describe("xfgVerdict", () => {
  const v = (a, h) => xfgVerdict({ name: "סלטיקס", diff: a }, { name: "ניקס", diff: h });

  it("covers each combination", () => {
    expect(v(3.74, -2.1)).toBe("סלטיקס קלעו 3.7 נק׳ מעל הצפוי, ניקס 2.1 נק׳ מתחת לצפוי.");
    expect(v(1.2, -0.4)).toBe("שתי הקבוצות קלעו כצפוי.");
    expect(v(0.3, 6)).toBe("ניקס קלעו 6.0 נק׳ מעל הצפוי, סלטיקס קלעו כצפוי.");
    expect(v(3.7, 2.1)).toBe("שתי הקבוצות קלעו מעל הצפוי: סלטיקס ב־3.7 נק׳, ניקס ב־2.1.");
    expect(v(-3.7, -2.1)).toBe("שתי הקבוצות קלעו מתחת לצפוי: סלטיקס ב־3.7 נק׳, ניקס ב־2.1.");
  });
});
