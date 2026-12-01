import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildPlayerGame, countsInBox, CORNER3_MAX_Y, MAP_CROP_FT, RIM_RADIUS_FT } from "@/lib/player/build";
import { athleteLine } from "@/lib/player/metrics";
import { distanceFromBasket } from "@/lib/player/coords";

const manifest = JSON.parse(readFileSync(new URL("./fixtures/replay/manifest.json", import.meta.url), "utf8"));
const FIXTURE_IDS = Object.keys(manifest.fixtures);
const cache = {};
const load = (id) => (cache[id] ??= JSON.parse(readFileSync(new URL(`./fixtures/replay/${id}.json`, import.meta.url), "utf8")));
const clone = (id) => structuredClone(load(id));

/** Every box-score entry: { teamId, statistics, entry }. */
const boxEntries = (summary) =>
  summary.boxscore.players.flatMap((g) => g.statistics[0].athletes.map((entry) => ({ teamId: g.team.id, statistics: g.statistics[0], entry })));

// Missed end-of-period heaves: in the play-by-play, not in ESPN's box FGA
// (docs/player-page-shot-coordinates.md). They stay listed with heave: true.
const MISSED_HEAVES = [
  ["401810791", "4595400"], ["401810791", "5124612"], ["401810798", "4709138"],
  ["401810799", "4433287"], ["401810799", "4683021"], ["401909290", "4683766"],
  ["401909293", "4277813"], ["401909294", "3945274"], ["401909294", "4433137"],
  ["401909931", "4431893"], ["401909968", "4066354"], ["401909970", "4065733"],
];

// Box 3PA disagrees with the play-by-play shot value (FGA/FGM still match):
// Ronald Holland II has six "three point" attempts in the plays, 5 3PA in the box.
const TPA_DISCREPANCIES = [["401810792", "4683771"]];

// A block whose ESPN participants list names the wrong player, so the normalizer
// drops the blocker role (role_text_conflict): Porter Jr. on Barrett, 401810062.
const BLOCKS_UNATTRIBUTED = { 401810062: 1 };

describe("buildPlayerGame basics", () => {
  it("returns null when the athlete is not in the box score", () => {
    expect(buildPlayerGame(load("401810062"), "999999999")).toBeNull();
    expect(buildPlayerGame(load("401810062"), null)).toBeNull();
    expect(buildPlayerGame({}, "1")).toBeNull();
  });

  it("accepts a numeric id and fills header fields", () => {
    const p = buildPlayerGame(load("401810798"), 4709138);
    expect(p.player).toMatchObject({ id: "4709138", name: "Brandin Podziemski", shortName: "B. Podziemski", teamId: "9", starter: true, didNotPlay: false });
    expect(p.player.headshot).toMatch(/^https:\/\//);
    expect(p.espnGameId).toBe("401810798");
    expect(p.final).toBe(true);
    expect(p.season).toEqual({ year: 2026, type: 2 });
    expect(p.gameDate).toBe("2026-03-11T02:00:00.000Z");
    expect(p.team).toMatchObject({ id: "9", abbr: "GS", name: "Golden State Warriors", side: "home", score: 124, periods: [30, 21, 32, 35, 6] });
    expect(p.team.color).toMatch(/^oklch\(/);
    expect(p.opponent).toEqual({ id: "4", abbr: "CHI", name: "Chicago Bulls", score: 130 });
  });

  it("is plain JSON", () => {
    const p = buildPlayerGame(load("401810798"), "4709138");
    expect(JSON.parse(JSON.stringify(p))).toEqual(p);
  });
});

describe.each(FIXTURE_IDS)("fixture %s", (id) => {
  const summary = load(id);
  const entries = boxEntries(summary);
  const built = entries.map(({ entry }) => buildPlayerGame(summary, entry.athlete.id));

  it("copies the box line exactly", () => {
    entries.forEach(({ statistics, entry }, i) => {
      expect(built[i].line).toEqual(athleteLine(statistics, entry));
    });
  });

  it("reconciles listed shots with box FGM/FGA/3PM/3PA (missed heaves excluded)", () => {
    for (const p of built) {
      if (!p.line) continue;
      const listed = p.shots.filter(countsInBox);
      const tag = `${id} ${p.player.id}`;
      expect(listed.length, tag).toBe(p.line.fga);
      expect(listed.filter((s) => s.made).length, tag).toBe(p.line.fgm);
      expect(listed.filter((s) => s.value === 3 && s.made).length, tag).toBe(p.line.tpm);
      const tpa = listed.filter((s) => s.value === 3).length;
      if (TPA_DISCREPANCIES.some(([g, a]) => g === id && a === p.player.id)) expect(tpa, tag).toBe(p.line.tpa + 1);
      else expect(tpa, tag).toBe(p.line.tpa);
      expect(p.coverage, tag).toMatchObject({ shotsListed: p.line.fga, fgaBox: p.line.fga, mismatch: false });
    }
  });

  it("sums period points to the box line and team periods to the score", () => {
    for (const p of built) {
      expect(p.periods.map((x) => x.teamPts).reduce((a, b) => a + b, 0)).toBe(p.team.score);
      if (!p.line) continue;
      expect(p.periods.reduce((a, x) => a + x.pts, 0), `${id} ${p.player.id}`).toBe(p.line.pts);
    }
  });

  it("builds zones from located shots and keeps paint points within the line", () => {
    for (const p of built) {
      if (!p.line) continue;
      const located = p.shots.filter((s) => countsInBox(s) && s.location);
      expect(p.zones.map((z) => z.key)).toEqual(["rim", "mid", "corner3", "ab3"]);
      expect(p.zones.reduce((a, z) => a + z.att, 0)).toBe(located.length);
      expect(p.zones.reduce((a, z) => a + z.made, 0)).toBe(located.filter((s) => s.made).length);
      const byKey = Object.fromEntries(p.zones.map((z) => [z.key, z]));
      expect(byKey.rim.att + byKey.mid.att).toBe(located.filter((s) => s.value === 2).length);
      expect(byKey.rim.att).toBe(located.filter((s) => s.value === 2 && distanceFromBasket(s.location) < RIM_RADIUS_FT).length);
      expect(byKey.corner3.att).toBe(located.filter((s) => s.value === 3 && s.location.y < CORNER3_MAX_Y).length);
      expect(p.advanced.paintPts).toBeLessThanOrEqual(p.line.pts);
      expect(p.advanced.paintPts % 2).toBe(0);
    }
  });

  it("counts blocked misses against the box score's blocks", () => {
    const blocked = built.flatMap((p) => p.shots.filter((s) => s.blocker));
    expect(blocked.every((s) => !s.made && s.blocker.id && s.blocker.name)).toBe(true);
    const blk = built.reduce((a, p) => a + (p.line?.blk ?? 0), 0);
    expect(blocked.length).toBe(blk - (BLOCKS_UNATTRIBUTED[id] ?? 0));
  });

  it("ranks Game Score within the team and lists everyone else who played", () => {
    for (const p of built) {
      if (!p.line) continue;
      const mates = built.filter((q) => q.line && q.player.teamId === p.player.teamId);
      expect(p.advanced.gmscTeamRank).toBe(1 + mates.filter((q) => q.advanced.gmsc > p.advanced.gmsc).length);
      expect(p.others.some((o) => o.id === p.player.id)).toBe(false);
      expect(p.others).toHaveLength(built.filter((q) => q.line).length - 1);
      const g = p.others.map((o) => o.gmsc);
      expect(g).toEqual([...g].sort((a, b) => b - a));
    }
  });

  it("flags shots beyond the map crop instead of dropping them", () => {
    for (const p of built) {
      for (const s of p.shots) {
        // Long non-heave threes (29-41 ft) can land just past the crop too.
        expect(s.offMap).toBe(Boolean(s.location && s.location.y > MAP_CROP_FT));
      }
      expect(p.coverage.shotsPlotted).toBe(p.shots.filter((s) => s.location && !s.offMap).length);
    }
  });
});

describe("heaves", () => {
  it.each(MISSED_HEAVES)("%s %s lists the missed heave but leaves it out of coverage", (id, athleteId) => {
    const p = buildPlayerGame(load(id), athleteId);
    const heaves = p.shots.filter((s) => s.heave && !s.made);
    expect(heaves.length).toBeGreaterThanOrEqual(1);
    expect(p.shots).toHaveLength(p.line.fga + heaves.length);
    expect(heaves.every((s) => s.value === 3 && s.location && s.typeLabel === "שלשה")).toBe(true);
    expect(p.coverage.mismatch).toBe(false);
  });

  it("keeps a heave beyond the crop located but off the map", () => {
    const p = buildPlayerGame(load("401909294"), "3945274");
    const heave = p.shots.find((s) => s.heave);
    expect(heave.location.y).toBeGreaterThan(MAP_CROP_FT);
    expect(heave.offMap).toBe(true);
    expect(p.coverage.shotsPlotted).toBe(p.shots.filter((s) => !s.offMap).length);
    expect(p.coverage.shotsPlotted).toBeLessThan(p.shots.length);
  });
});

describe("shot fields", () => {
  it("carries text, type, Hebrew label, clock and assister", () => {
    const p = buildPlayerGame(load("401810798"), "4709138");
    const s = p.shots.find((x) => x.playId === "401810798180");
    expect(s).toEqual({
      playId: "401810798180",
      period: 2,
      clock: "11:31",
      clockSec: 691,
      made: true,
      value: 2,
      type: "Running Layup Shot",
      typeLabel: "לייאפ",
      text: "Brandin Podziemski makes running layup (Draymond Green assists)",
      distanceFt: 2.8,
      assister: { id: "6589", name: "Draymond Green" },
      blocker: null,
      heave: false,
      location: { x: 27, y: 7.25 },
      offMap: false,
    });
    const made = p.shots.filter((x) => x.made);
    expect(p.advanced.assistedPct).toBeCloseTo(made.filter((x) => x.assister).length / made.length, 3);
  });
});

describe("overtime (Chicago at Golden State, 401810798)", () => {
  it("includes OT in periods with header team points", () => {
    const p = buildPlayerGame(load("401810798"), "4711294"); // Matas Buzelis, CHI
    expect(p.periods).toHaveLength(5);
    expect(p.periods[4]).toMatchObject({ period: 5, label: "הארכה", teamPts: 12 });
    expect(p.periods.map((x) => x.teamPts)).toEqual([26, 31, 32, 29, 12]);
    const ot = boxEntries(load("401810798"))
      .map(({ entry }) => buildPlayerGame(load("401810798"), entry.athlete.id))
      .filter((q) => q.line && q.periods[4].pts > 0);
    expect(ot.length).toBeGreaterThan(0);
  });
});

describe("did not play", () => {
  it("returns the player with an empty game", () => {
    const p = buildPlayerGame(load("401810062"), "4023"); // Garrett Temple, coach's decision
    expect(p.player).toMatchObject({ name: "Garrett Temple", didNotPlay: true });
    expect(p.line).toBeNull();
    expect(p.shots).toEqual([]);
    expect(p.stints).toBeNull();
    expect(Object.values(p.advanced).every((v) => v === null)).toBe(true);
    expect(p.zones.every((z) => z.att === 0)).toBe(true);
    expect(p.coverage).toEqual({ shotsListed: 0, shotsPlotted: 0, fgaBox: null, mismatch: false });
    expect(p.periods).toHaveLength(4);
    expect(p.others.every((o) => o.id !== "4023")).toBe(true);
  });
});

describe("Minnesota at New Orleans (401909293, replay score anomaly)", () => {
  it("still lists and plots every shot", () => {
    expect(manifest.fixtures["401909293"].playsFinalScoreMatchesHeader).toBe(false);
    const summary = load("401909293");
    for (const { entry } of boxEntries(summary)) {
      const p = buildPlayerGame(summary, entry.athlete.id);
      if (!p.line) continue;
      expect(p.coverage.mismatch).toBe(false);
      expect(p.shots.every((s) => s.location)).toBe(true);
      expect(p.coverage.shotsPlotted).toBe(p.shots.filter((s) => !s.offMap).length);
    }
  });
});

describe("coordinates", () => {
  const ID = "401810798";
  const ATHLETE = "4709138";
  const shotPlays = (summary) => summary.plays.filter((pl) => pl.shootingPlay && pl.pointsAttempted >= 2 && pl.participants?.[0]?.athlete?.id === ATHLETE);

  it("drops sentinels and out-of-range values to location: null but keeps the shot", () => {
    const summary = clone(ID);
    const [a, b] = shotPlays(summary);
    a.coordinate = { x: -214748340, y: -214748365 };
    b.coordinate = { x: 60, y: 10 };
    const p = buildPlayerGame(summary, ATHLETE);
    for (const id of [a.id, b.id]) {
      const s = p.shots.find((x) => x.playId === id);
      expect(s.location).toBeNull();
      expect(s.distanceFt).toBeNull();
      expect(s.offMap).toBe(false);
    }
    expect(p.coverage.shotsListed).toBe(p.line.fga);
    expect(p.coverage.mismatch).toBe(false);
    expect(p.coverage.shotsPlotted).toBe(buildPlayerGame(load(ID), ATHLETE).coverage.shotsPlotted - 2);
  });

  it("keeps shots at the same spot as separate entries", () => {
    const summary = clone(ID);
    const [a, b] = shotPlays(summary);
    b.coordinate = { ...a.coordinate };
    const p = buildPlayerGame(summary, ATHLETE);
    const same = p.shots.filter((s) => s.location && s.location.x === a.coordinate.x && s.location.y === a.coordinate.y + 5.25);
    expect(same.length).toBeGreaterThanOrEqual(2);
    expect(p.shots).toHaveLength(buildPlayerGame(load(ID), ATHLETE).shots.length);
  });

  it("lists an ambiguous play id (conflicting duplicate) without a location", () => {
    const summary = clone(ID);
    const [a] = shotPlays(summary);
    const i = summary.plays.indexOf(a);
    summary.plays.splice(i + 1, 0, { ...a, sequenceNumber: `${a.sequenceNumber}9`, coordinate: { x: 1, y: 1 } });
    const p = buildPlayerGame(summary, ATHLETE);
    const dupes = p.shots.filter((s) => s.playId === a.id);
    expect(dupes).toHaveLength(2);
    expect(dupes.every((s) => s.location === null)).toBe(true);
    expect(p.coverage.mismatch).toBe(true);
  });
});
