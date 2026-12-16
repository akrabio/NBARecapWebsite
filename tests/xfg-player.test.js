import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPlayerGame } from "@/lib/player/build";
import { BINS, binOf, playerScoring, playerXfg } from "@/lib/xfg/player";
import { scoreGame } from "@/lib/xfg/score";
import model from "@/lib/xfg/model.json";

const dir = new URL("./fixtures/replay/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf8"));
const load = (id) => JSON.parse(readFileSync(new URL(manifest.fixtures[id].file, dir), "utf8"));

const summary = load("401810062");
const scored = scoreGame(summary, model);
const shooters = [...new Set(scored.shots.map((s) => s.shooterId).filter(Boolean))];

describe("playerScoring", () => {
  const xfg = { fgPts: 20, xFgPts: 18.4 };
  const line = { pts: 25, ftm: 5, fta: 6 };

  it("compares total points with expected field goals and season-rate free throws", () => {
    expect(playerScoring(xfg, line, 85, 0.78)).toEqual({ expected: 23.5, difference: 1.5 });
  });

  it("uses league FT% only when the season percentage is missing", () => {
    expect(playerScoring(xfg, line, null, 0.78).expected).toBeCloseTo(23.08);
    expect(playerScoring(xfg, line, 0, 0.78).expected).toBe(18.4);
  });

  it("does not infer zero attempts from a missing box score entry", () => {
    expect(playerScoring(xfg, { ...line, ftm: null, fta: null }, 85, 0.78)).toBeNull();
  });

  it("keeps unlocated makes neutral and needs no season history without attempts", () => {
    const result = playerScoring(xfg, { pts: 23, ftm: 0, fta: 0 }, undefined, 0.78);
    expect(result.expected).toBeCloseTo(21.4);
    expect(result.difference).toBeCloseTo(1.6);
  });
});

describe("playerXfg", () => {
  it("covers every located shot, and the bins add up to the listed shots", () => {
    let checked = 0;
    for (const id of shooters) {
      const data = buildPlayerGame(summary, id);
      const x = playerXfg(scored, data);
      if (!x) continue;
      checked++;
      const located = data.shots.filter((s) => s.location);
      for (const s of located) expect(typeof x.byPlayId[s.playId], s.playId).toBe("number");
      expect(x.bins.map((b) => b.key)).toEqual(BINS);
      expect(x.bins.reduce((a, b) => a + b.att, 0)).toBe(Object.keys(x.byPlayId).length);
      expect(x.bins.reduce((a, b) => a + b.expected, 0)).toBeCloseTo(Object.values(x.byPlayId).reduce((a, v) => a + v, 0), 9);
      expect(x.shotMaking).toBeCloseTo(x.fgPts - x.xFgPts, 9);
      expect(x.fga).toBe(data.coverage.fgaBox);
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("agrees with scoreGame's per-player totals", () => {
    const id = shooters[0];
    const x = playerXfg(scored, buildPlayerGame(summary, id));
    expect(x.xFgPts).toBeCloseTo(scored.players[id].xpts, 9);
    expect(x.fgPts).toBe(scored.players[id].fgPts);
  });

  it("is null for a live game, a player without attempts, or missing locations", () => {
    const id = shooters[0];
    const data = buildPlayerGame(summary, id);
    expect(playerXfg(scored, { ...data, final: false })).toBeNull();
    expect(playerXfg(scored, { ...data, shots: [] })).toBeNull();
    expect(playerXfg(scored, { ...data, coverage: { ...data.coverage, fgaBox: data.coverage.fgaBox + 2 } })).toBeNull();
    expect(playerXfg(null, data)).toBeNull();
  });

  it("bins by expected points per shot, so the value counts", () => {
    expect(binOf(0.4, 3)).toBe("good"); // 1.2 points
    expect(binOf(0.4, 2)).toBe("poor"); // 0.8
    expect(binOf(0.5, 2)).toBe("ok"); // 1.0
    expect(binOf(0.58, 2)).toBe("good"); // 1.16
    expect(binOf(0.37, 3)).toBe("good"); // 1.11
    expect(binOf(0.36, 3)).toBe("ok"); // 1.08
    expect(binOf(0.56, 2)).toBe("good"); // 1.12
    expect(binOf(0.54, 2)).toBe("ok"); // 1.08
    expect(binOf(0.33, 3)).toBe("ok"); // 0.99
    expect(binOf(0.31, 3)).toBe("poor"); // 0.93
    expect(binOf(0.6, null)).toBe("good"); // unknown value counts as a two
  });
});

// The model (≈700 KB) and the scorer stay on the server.
describe("xFG bundle guard", () => {
  const root = new URL("../", import.meta.url).pathname;
  const files = (d) =>
    readdirSync(join(root, d), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(d, e.name)) : /\.(jsx?|mjs)$/.test(e.name) ? [join(d, e.name)] : []
    );

  it("no client module imports the model or the scorer", () => {
    const clientish = ["components", "app", "utils", "lib"].flatMap(files).filter((f) => {
      const src = readFileSync(join(root, f), "utf8");
      return /^\s*["']use client["']/m.test(src) || f.startsWith("components");
    });
    expect(clientish.length).toBeGreaterThan(10);
    for (const f of clientish) {
      const src = readFileSync(join(root, f), "utf8");
      expect(src, f).not.toMatch(/xfg\/model\.json|xfg\/score|xfg\/game/);
    }
  });
});
