import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  astToRatio,
  athleteLine,
  didNotPlay,
  effectiveFg,
  gameScore,
  parseBoxLine,
  parseMinutes,
  pointsShare,
  teamTotalsLine,
  trueShooting,
  usageRate,
} from "@/lib/player/metrics";

const fixture = (id) => JSON.parse(readFileSync(new URL(`./fixtures/replay/${id}.json`, import.meta.url), "utf8"));

// Brandon Ingram, TOR, fixture 401810062: "33,25,8-17,1-6,8-9,5,4,0,1,1,0,5,1,-1"
const INGRAM = {
  min: 33, pts: 25, fgm: 8, fga: 17, tpm: 1, tpa: 6, ftm: 8, fta: 9,
  oreb: 0, dreb: 5, reb: 5, ast: 4, stl: 1, blk: 1, to: 0, pf: 1, pm: -1,
};
const ZERO = {
  min: 2, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0,
  oreb: 0, dreb: 1, reb: 1, ast: 0, stl: 0, blk: 0, to: 0, pf: 1, pm: 0,
};

describe("parseMinutes", () => {
  it("parses whole minutes and mm:ss", () => {
    expect(parseMinutes("34")).toBe(34);
    expect(parseMinutes("34:12")).toBeCloseTo(34.2, 10);
    expect(parseMinutes(12)).toBe(12);
  });
  it("returns null for blanks", () => {
    expect(parseMinutes("")).toBeNull();
    expect(parseMinutes("--")).toBeNull();
    expect(parseMinutes(undefined)).toBeNull();
  });
});

describe("box row parsing", () => {
  const stats = fixture("401810062").boxscore.players[0].statistics[0];

  it("parses a real fixture row by column name", () => {
    const ingram = stats.athletes.find((a) => a.athlete.id === "3913176");
    expect(athleteLine(stats, ingram)).toEqual(INGRAM);
  });

  it("keeps the sign of +/-", () => {
    const names = stats.names;
    const row = ["29", "13", "6-21", "0-7", "1-1", "4", "6", "1", "0", "0", "3", "1", "2", "+7"];
    expect(parseBoxLine(row, names).pm).toBe(7);
    row[13] = "-11";
    expect(parseBoxLine(row, names).pm).toBe(-11);
    row[13] = "0";
    expect(parseBoxLine(row, names).pm).toBe(0);
  });

  it("does not depend on column order and falls back to labels", () => {
    const line = athleteLine({ labels: ["PTS", "FG", "MIN"] }, { stats: ["10", "4-9", "21"] });
    expect(line).toMatchObject({ min: 21, pts: 10, fgm: 4, fga: 9, tpm: null, pm: null });
  });

  it("returns null for DNP rows", () => {
    const dnp = stats.athletes.find((a) => a.didNotPlay);
    expect(dnp.stats).toEqual([]);
    expect(didNotPlay(dnp)).toBe(true);
    expect(athleteLine(stats, dnp)).toBeNull();
    expect(didNotPlay({ didNotPlay: false, stats: [] })).toBe(true);
    expect(parseBoxLine([], stats.names)).toBeNull();
  });

  it("builds team totals with minutes summed from players", () => {
    const team = teamTotalsLine(stats);
    expect(team).toMatchObject({ pts: 119, fgm: 45, fga: 91, tpm: 9, tpa: 35, ftm: 20, fta: 25, to: 8, pm: null });
    expect(team.min).toBe(242);
  });
});

describe("formulas", () => {
  it("true shooting", () => {
    expect(trueShooting(INGRAM)).toBeCloseTo(25 / 41.92, 10);
    expect(trueShooting(ZERO)).toBeNull();
  });

  it("effective FG", () => {
    expect(effectiveFg(INGRAM)).toBeCloseTo(0.5, 10);
    expect(effectiveFg(ZERO)).toBeNull();
  });

  it("usage rate", () => {
    const team = { min: 242, fga: 91, fta: 25, to: 8 };
    // 100 × 20.96 × 48.4 / (33 × 110)
    expect(usageRate(INGRAM, team)).toBeCloseTo(101446.4 / 3630, 8);
    expect(usageRate(ZERO, team)).toBe(0);
    expect(usageRate({ ...ZERO, min: 0 }, team)).toBeNull();
    expect(usageRate(INGRAM, { min: 240, fga: 0, fta: 0, to: 0 })).toBeNull();
    expect(usageRate(INGRAM, {})).toBeNull();
  });

  it("game score", () => {
    // 25 + 3.2 − 11.9 − 0.4 + 0 + 1.5 + 1 + 2.8 + 0.7 − 0.4 − 0
    expect(gameScore(INGRAM)).toBeCloseTo(21.5, 10);
    // 0.3 × 1 − 0.4 × 1
    expect(gameScore(ZERO)).toBeCloseTo(-0.1, 10);
    expect(gameScore(null)).toBeNull();
  });

  it("assist-to-turnover", () => {
    expect(astToRatio(INGRAM)).toBeNull();
    expect(astToRatio({ ast: 6, to: 4 })).toBe(1.5);
    expect(astToRatio({ ast: 0, to: 2 })).toBe(0);
  });

  it("points share", () => {
    expect(pointsShare(25, 119)).toBeCloseTo(25 / 119, 10);
    expect(pointsShare(0, 119)).toBe(0);
    expect(pointsShare(10, 0)).toBeNull();
  });
});
