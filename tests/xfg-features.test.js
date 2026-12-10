import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeGame } from "@/lib/replay/normalize";
import { EVENT_KINDS } from "@/lib/replay/types";
import {
  BASE_FEATURES,
  FORBIDDEN_COLUMNS,
  angleOf,
  extractShots,
  isHeave,
  shotFamily,
  threeByGeometry,
  vectorize,
  zoneOf,
} from "@/lib/xfg/features";

const dir = new URL("./fixtures/replay/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf8"));
const load = (id) => JSON.parse(readFileSync(new URL(manifest.fixtures[id].file, dir), "utf8"));
const ids = Object.keys(manifest.fixtures);

const oneHot = (row, prefix) => Object.keys(row).filter((k) => k.startsWith(prefix) && row[k] === 1);

describe("extractShots over the replay fixtures", () => {
  const games = ids.map((id) => ({ id, summary: load(id) }));

  it("emits one row per field-goal attempt, or a counted drop", () => {
    for (const { id, summary } of games) {
      const fga = normalizeGame(summary).events.filter((e) => e.kind === EVENT_KINDS.FIELD_GOAL).length;
      const { shots, issues } = extractShots(summary);
      const dropped = ["no_raw_play", "no_coordinates", "no_team", "no_clock"].reduce((a, k) => a + (issues[k] ?? 0), 0);
      expect(shots.length + dropped, id).toBe(fga);
    }
  });

  it("gives every row every base feature as a finite number, and exactly one zone, family and possession start", () => {
    for (const { summary } of games)
      for (const row of extractShots(summary).shots) {
        for (const f of BASE_FEATURES) expect(Number.isFinite(row[f]), f).toBe(true);
        expect(oneHot(row, "zone_")).toHaveLength(1);
        expect(oneHot(row, "fam_")).toHaveLength(1);
        expect(oneHot(row, "possStart_")).toHaveLength(1);
        expect(row.isThree).toBe(row.value === 3 ? 1 : 0);
      }
  });

  it("never uses a column that encodes the result as a feature", () => {
    for (const col of FORBIDDEN_COLUMNS) expect(BASE_FEATURES).not.toContain(col);
    expect(BASE_FEATURES.some((f) => /assist|block|score|and.?one/i.test(f))).toBe(false);
  });

  it("flags every ESPN heave (type 282) and the made heaves ESPN labels as jump shots", () => {
    const rows = games.flatMap(({ summary }) => extractShots(summary).shots);
    for (const r of rows.filter((r) => r.typeId === "282")) expect(r.heave, r.sourcePlayId).toBe(1);
    // Doncic 62-ft bank shot at the buzzer: ESPN type 122 "Jump Shot Bank".
    const doncic = rows.find((r) => r.sourcePlayId === "401909294400");
    expect(doncic).toMatchObject({ typeId: "122", made: 1, heave: 1 });
    // ESPN's own heave 62 ft out with 2.3 s left: inside the rule.
    expect(rows.find((r) => r.sourcePlayId === "401909294574")).toMatchObject({ typeId: "282", made: 0, heave: 1 });
  });
});

describe("hand-labelled plays (401810062, BKN vs TOR)", () => {
  const rows = new Map(extractShots(load("401810062")).shots.map((r) => [r.sourcePlayId, r]));
  const at = (id) => {
    const r = rows.get(id);
    if (!r) throw new Error(`no row ${id}`);
    return r;
  };

  it("steal at 4:55, three at 4:38: live-ball turnover, 17 s", () => {
    const r = at("40181006284");
    expect(oneHot(r, "possStart_")).toEqual(["possStart_liveTurnover"]);
    expect(r.secSincePossStart).toBe(17);
    expect(r.margin).toBe(-6); // TOR (away) trailed 12-18 before the shot
    expect(r.home).toBe(0);
    expect(r.putback).toBe(0);
  });

  it("miss at 8:30, defensive rebound at 8:25, shot at 8:17: dreb, 13 s (from the miss)", () => {
    const r = at("40181006239");
    expect(oneHot(r, "possStart_")).toEqual(["possStart_dreb"]);
    expect(r.secSincePossStart).toBe(13);
  });

  it("miss at 1:23, offensive rebound and tip-in at 1:19: putback, 10 s used at the miss + 4 s, start kept", () => {
    const r = at("401810062132");
    expect(r.putback).toBe(1);
    expect(r.secSincePossStart).toBe(14);
    expect(oneHot(r, "possStart_")).toEqual(["possStart_oppMake"]); // BKN's last free throw went in
    expect(r.fam_tip).toBe(1);
  });

  it("first shot of the 3rd quarter at 11:47: period start, 13 s", () => {
    const r = at("401810062325");
    expect(oneHot(r, "possStart_")).toEqual(["possStart_periodStart"]);
    expect(r.secSincePossStart).toBe(13);
    expect(r.period).toBe(3);
  });

  it("shot-clock turnover at 2:34, shot at 2:27: dead ball, 7 s", () => {
    const r = at("401810062116");
    expect(oneHot(r, "possStart_")).toEqual(["possStart_deadBall"]);
    expect(r.secSincePossStart).toBe(7);
  });
});

describe("geometry and families", () => {
  it("mirrors the angle left to right", () => {
    for (const [d, y] of [[3, 5.25], [10, 12], [22, 4], [15, 30]]) expect(angleOf({ x: 25 - d, y })).toBeCloseTo(angleOf({ x: 25 + d, y }), 12);
    expect(angleOf({ x: 25, y: 20 })).toBe(0);
    expect(angleOf({ x: 3, y: 5.25 })).toBeCloseTo(90, 9);
  });

  it("labels threes by geometry when ESPN gives no value", () => {
    expect(threeByGeometry({ x: 25, y: 5.25 + 24 })).toBe(true);
    expect(threeByGeometry({ x: 25, y: 5.25 + 22 })).toBe(false);
    expect(threeByGeometry({ x: 2, y: 6 })).toBe(true); // corner
    expect(threeByGeometry({ x: 5, y: 6 })).toBe(false);
  });

  it("splits two-pointers into rim, paint and mid", () => {
    expect(zoneOf({ x: 25, y: 8 }, false)).toBe("rim");
    expect(zoneOf({ x: 25, y: 16 }, false)).toBe("paint");
    expect(zoneOf({ x: 10, y: 16 }, false)).toBe("mid");
    expect(zoneOf({ x: 1, y: 6 }, true)).toBe("corner3");
    expect(zoneOf({ x: 25, y: 31 }, true)).toBe("ab3");
  });

  it("detects heaves by distance and clock only", () => {
    expect(isHeave(62, 2.3)).toBe(true);
    expect(isHeave(38, 0)).toBe(true);
    expect(isHeave(35, 0)).toBe(false);
    expect(isHeave(48, 430)).toBe(false);
  });

  it("maps types to families, with a text fallback for unknown ids", () => {
    expect(shotFamily("110", "Driving Layup Shot")).toBe("drivingLayup");
    expect(shotFamily("138", "Putback Dunk Shot")).toBe("tip");
    expect(shotFamily("999", "Driving Reverse Finger Roll Layup")).toBe("drivingLayup");
    expect(shotFamily("999", "Running Alley Oop Dunk")).toBe("alleyOop");
    expect(shotFamily("999", "Something New")).toBe("jumper");
  });
});

describe("vectorize", () => {
  it("one-hots the type id against the frozen list and rejects non-finite values", () => {
    const row = { typeId: "110", dist: 3 };
    expect(vectorize(row, ["dist", "type_92", "type_110", "type_other"], ["92", "110"])).toEqual([3, 0, 1, 0]);
    expect(vectorize({ ...row, typeId: "555" }, ["type_92", "type_other"], ["92", "110"])).toEqual([0, 1]);
    expect(() => vectorize({ dist: NaN }, ["dist"], [])).toThrow();
  });
});
