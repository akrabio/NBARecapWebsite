import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BASKET,
  COURT_BOUNDS,
  distanceFromBasket,
  ESPN_SENTINELS,
  isSentinel,
  toCourtFeet,
} from "@/lib/player/coords";

const load = (id) => JSON.parse(readFileSync(new URL(`./fixtures/replay/${id}.json`, import.meta.url), "utf8"));

describe("isSentinel", () => {
  it("flags ESPN placeholders, missing and non-finite coordinates", () => {
    expect(isSentinel({ x: -214748340, y: -214748365 })).toBe(true);
    expect(isSentinel({ x: -999999999, y: 3 })).toBe(true);
    expect(isSentinel(null)).toBe(true);
    expect(isSentinel(undefined)).toBe(true);
    expect(isSentinel({ x: Number.NaN, y: 0 })).toBe(true);
    expect(isSentinel({ x: "11", y: 21 })).toBe(true);
    expect(isSentinel({ x: 11, y: 21 })).toBe(false);
    expect(isSentinel({ x: 0, y: 0 })).toBe(false);
  });
});

describe("toCourtFeet", () => {
  it("drops sentinels", () => {
    for (const s of ESPN_SENTINELS) expect(toCourtFeet(s)).toBeNull();
    expect(toCourtFeet(null)).toBeNull();
  });

  it("returns null outside the court", () => {
    expect(toCourtFeet({ x: -1, y: 10 })).toBeNull();
    expect(toCourtFeet({ x: 51, y: 10 })).toBeNull();
    expect(toCourtFeet({ x: 25, y: -6 })).toBeNull(); // behind the baseline
    expect(toCourtFeet({ x: 25, y: 89 })).toBeNull(); // past the far baseline
  });

  it("maps the ESPN rim origin to the basket and keeps the edges", () => {
    expect(toCourtFeet({ x: 25, y: 0 })).toEqual(BASKET);
    expect(toCourtFeet({ x: 0, y: -5 })).toEqual({ x: 0, y: 0.25 });
    expect(toCourtFeet({ x: 50, y: 88 })).toEqual({ x: 50, y: 93.25 });
    expect(COURT_BOUNDS).toMatchObject({ minX: 0, maxX: 50, minY: 0, maxY: 94 });
  });

  it("puts the fixture's stated 24-foot three where the text says", () => {
    // 401810062: "Egor Demin makes 24-foot three point jumper" at {x: 11, y: 21}.
    const play = load("401810062").plays.find((p) => p.id === "4018100627");
    const court = toCourtFeet(play.coordinate);
    expect(court).toEqual({ x: 11, y: 26.25 });
    const d = distanceFromBasket(court);
    expect(d).toBeGreaterThanOrEqual(24);
    expect(d).toBeLessThan(26);
  });
});
