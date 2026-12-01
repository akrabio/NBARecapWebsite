import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildPlayerGame, buildStints } from "@/lib/player/build";
import { normalizeGame } from "@/lib/replay/normalize";
import { lineupTimeline } from "@/lib/replay/lineups";

const manifest = JSON.parse(readFileSync(new URL("./fixtures/replay/manifest.json", import.meta.url), "utf8"));
const FIXTURE_IDS = Object.keys(manifest.fixtures);
const cache = {};
const load = (id) => (cache[id] ??= JSON.parse(readFileSync(new URL(`./fixtures/replay/${id}.json`, import.meta.url), "utf8")));

const playersOf = (summary) =>
  summary.boxscore.players.flatMap((g) => g.statistics[0].athletes.map((a) => buildPlayerGame(summary, a.athlete.id)));

const gameEndSec = (p) => 2880 + 300 * Math.max(0, p.periods.length - 4);

/** Teams whose lineup is invalid at some point (lineup_actor_off_court in these fixtures). */
function invalidTeams(summary) {
  const n = normalizeGame(summary);
  const tl = lineupTimeline(n);
  return [n.teams.home.id, n.teams.away.id].filter((t) => !tl.initial.teams[t].valid || tl.states.some((s) => !s.teams[t].valid));
}

// Players that fail reconciliation although their lineup is valid. Each one is
// a source problem, so the stints are correctly hidden.
const RECONCILE_FAILURES = {
  // Subs logged after a challenge-overturned shooting foul (1st Q 3:23): the
  // box credits the free throw to the incoming player, our rule to the outgoing.
  401810791: ["4397014", "3064230"], // Quentin Grimes, Cameron Payne
  // Play-by-play final score 115-111 vs header 115-109: everyone on court for
  // the phantom points is off by two.
  401909293: "all on court",
};

let withStints = 0;
let played = 0;

describe.each(FIXTURE_IDS)("fixture %s stints", (id) => {
  const summary = load(id);
  const players = playersOf(summary);
  const invalid = invalidTeams(summary);

  it("reconciles minutes and plus/minus, and is ordered and in range", () => {
    for (const p of players) {
      if (!p.line) {
        expect(p.stints).toBeNull();
        continue;
      }
      played += 1;
      if (!p.stints) continue;
      withStints += 1;
      const secs = p.stints.reduce((a, s) => a + s.endSec - s.startSec, 0);
      expect(Math.abs(secs / 60 - p.line.min)).toBeLessThanOrEqual(1);
      expect(p.stints.reduce((a, s) => a + s.plusMinus, 0)).toBe(p.line.pm);
      let last = -1;
      for (const s of p.stints) {
        expect(s.startSec).toBeGreaterThan(last);
        expect(s.endSec).toBeGreaterThanOrEqual(s.startSec);
        expect(s.endSec).toBeLessThanOrEqual(gameEndSec(p));
        last = s.endSec;
      }
      if (p.player.starter) expect(p.stints[0].startSec).toBe(0);
    }
  });

  it("is null for every player on a team whose lineup goes invalid", () => {
    for (const p of players) if (invalid.includes(p.player.teamId)) expect(p.stints).toBeNull();
  });

  it("is non-null for valid lineups except known source problems", () => {
    const known = RECONCILE_FAILURES[id];
    const failures = players.filter((p) => p.line && !p.stints && !invalid.includes(p.player.teamId)).map((p) => p.player.id);
    if (known === "all on court") return;
    expect(failures.sort()).toEqual([...(known ?? [])].sort());
  });
});

describe("stints coverage", () => {
  it("covers most players across the fixtures", () => {
    // 270 of 316 players who played (34 on 3 invalid-lineup teams, 12 source problems).
    expect(played).toBe(316);
    expect(withStints).toBe(270);
  });
});

describe("buildStints", () => {
  const summary = load("401810798");
  const n = normalizeGame(summary);

  it("ends a stint at the end of overtime for a player on court at the final horn", () => {
    const p = buildPlayerGame(summary, "4711294"); // Matas Buzelis, CHI
    expect(p.stints).not.toBeNull();
    expect(p.stints.at(-1).endSec).toBe(3180);
  });

  it("returns null when minutes or plus/minus don't reconcile", () => {
    const p = buildPlayerGame(summary, "4711294");
    expect(buildStints(n, "4711294", "4", p.line)).toEqual(p.stints);
    expect(buildStints(n, "4711294", "4", { ...p.line, pm: p.line.pm + 1 })).toBeNull();
    expect(buildStints(n, "4711294", "4", { ...p.line, min: p.line.min + 3 })).toBeNull();
    expect(buildStints(n, "4711294", "4", null)).toBeNull();
  });

  it("returns null when the team's lineup is invalid", () => {
    const broken = structuredClone(summary);
    const chi = broken.boxscore.players.find((g) => g.team.id === "4").statistics[0].athletes;
    chi.find((a) => a.starter).starter = false; // four starters -> lineup_no_starters
    const p = buildPlayerGame(broken, "4711294");
    expect(p.line).not.toBeNull();
    expect(p.stints).toBeNull();
    const gsw = buildPlayerGame(broken, "4709138");
    expect(gsw.stints).toEqual(buildPlayerGame(summary, "4709138").stints);
  });

  it("gives free-throw points to the player on court at the foul, not the sub", () => {
    // 401810062 reconciles for all 23 players only with this rule.
    const players = playersOf(load("401810062")).filter((p) => p.line);
    expect(players.every((p) => p.stints)).toBe(true);
  });
});
