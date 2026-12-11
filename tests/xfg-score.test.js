import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeGame } from "@/lib/replay/normalize";
import { EVENT_KINDS } from "@/lib/replay/types";
import { FEATURE_VERSION, vectorize } from "@/lib/xfg/features";
import { predictRaw, predictXfg, scoreGame, shotXfg } from "@/lib/xfg/score";
import model from "@/lib/xfg/model.json";
import golden from "./fixtures/xfg/golden.json";

const dir = new URL("./fixtures/replay/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf8"));
const load = (id) => JSON.parse(readFileSync(new URL(manifest.fixtures[id].file, dir), "utf8"));

const goldenRows = golden.rows.map((r) => Object.fromEntries(golden.columns.map((c, i) => [c, r[i]])));

describe("model.json", () => {
  it("matches the feature extractor and golden file", () => {
    expect(model.featureVersion).toBe(FEATURE_VERSION);
    expect(golden.modelVersion).toBe(model.version);
    expect(model.typeIds).not.toContain("282");
    expect(model.heaveXfg).toBeGreaterThan(0);
    expect(model.heaveXfg).toBeLessThan(0.15);
  });
});

describe("JS scorer vs LightGBM (golden rows)", () => {
  it("reproduces LightGBM's raw predictions within 1e-9", () => {
    let worst = 0;
    goldenRows.forEach((row, i) => {
      const p = predictRaw(vectorize(row, model.features, model.typeIds), model);
      worst = Math.max(worst, Math.abs(p - golden.raw[i]));
    });
    expect(worst).toBeLessThan(1e-9);
  });

  it("reproduces the calibrated xFG within 1e-9", () => {
    goldenRows.forEach((row, i) => {
      expect(Math.abs(predictXfg(vectorize(row, model.features, model.typeIds), model) - golden.xfg[i])).toBeLessThan(1e-9);
    });
  });
});

describe("scoreGame on replay fixtures", () => {
  const ids = Object.keys(manifest.fixtures);

  it("gives every field-goal attempt an xFG in (0, 1)", () => {
    for (const id of ids) {
      const summary = load(id);
      const fga = normalizeGame(summary).events.filter((e) => e.kind === EVENT_KINDS.FIELD_GOAL).length;
      const result = scoreGame(summary, model);
      expect(result.shots.length, id).toBe(fga);
      for (const s of result.shots) {
        expect(s.xfg).toBeGreaterThan(0);
        expect(s.xfg).toBeLessThan(1);
        expect(s.xpts).toBeCloseTo(s.xfg * s.value, 12);
        if (s.heave) expect(s.xfg).toBe(model.heaveXfg);
      }
    }
  });

  it("adds up per team and per player", () => {
    const result = scoreGame(load("401810062"), model);
    const teamIds = Object.keys(result.teams);
    expect(teamIds).toHaveLength(2);
    for (const t of teamIds) {
      const mine = result.shots.filter((s) => s.teamId === t);
      const team = result.teams[t];
      expect(team.fga).toBe(mine.length);
      expect(team.xpts).toBeCloseTo(mine.reduce((a, s) => a + s.xpts, 0), 9);
      expect(team.fgPts).toBe(mine.reduce((a, s) => a + (s.made ? s.value : 0), 0));
      expect(team.shotMaking).toBeCloseTo(team.fgPts - team.xpts, 9);
    }
    const playerFga = Object.values(result.players).reduce((a, p) => a + p.fga, 0);
    expect(playerFga).toBe(result.shots.filter((s) => s.shooterId).length);
  });

  it("refuses a model built on another feature version", () => {
    expect(() => scoreGame(load("401810062"), { ...model, featureVersion: FEATURE_VERSION + 1 })).toThrow(/feature version/);
  });

  it("scores heaves as the constant", () => {
    expect(shotXfg({ heave: 1 }, model)).toBe(model.heaveXfg);
  });
});
