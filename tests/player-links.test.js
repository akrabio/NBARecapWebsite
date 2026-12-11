import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildPlayerIndex, findPlayerId, normalizeName } from "@/components/game/playerLinks";

const summary = JSON.parse(readFileSync(new URL("./fixtures/replay/401810062.json", import.meta.url), "utf8"));
const team = (i) => summary.boxscore.players[i];
const athlete = (i, j = 0) => team(i).statistics[0].athletes[j].athlete;

describe("normalizeName", () => {
  it("ignores case, accents, punctuation and suffixes", () => {
    expect(normalizeName("Nikola Jokić")).toBe("nikola jokic");
    expect(normalizeName("Jaren Jackson Jr.")).toBe("jaren jackson");
    expect(normalizeName("Shai Gilgeous-Alexander")).toBe("shai gilgeous alexander");
    expect(normalizeName("De'Aaron Fox")).toBe("deaaron fox");
    expect(normalizeName("Gary Trent Jr")).toBe("gary trent");
  });
});

describe("findPlayerId", () => {
  const index = buildPlayerIndex(summary.boxscore);

  it("finds a box-score player by the recap's name, within the team", () => {
    const a = athlete(0);
    expect(findPlayerId(index, team(0).team.displayName, a.displayName)).toBe(a.id);
    expect(findPlayerId(index, team(0).team.displayName, a.displayName.toUpperCase())).toBe(a.id);
  });

  it("accepts an initial-and-last-name form", () => {
    const a = athlete(1, 2);
    const [first, ...rest] = a.displayName.split(" ");
    expect(findPlayerId(index, team(1).team.displayName, `${first[0]}. ${rest.join(" ")}`)).toBe(a.id);
  });

  it("searches both teams when the team name doesn't match", () => {
    const a = athlete(1);
    expect(findPlayerId(index, "Unknown Team", a.displayName)).toBe(a.id);
  });

  it("returns null when it isn't sure", () => {
    expect(findPlayerId(index, team(0).team.displayName, "Nobody Here")).toBeNull();
    expect(findPlayerId(null, "x", "y")).toBeNull();
    expect(findPlayerId(index, "x", "")).toBeNull();
  });

  it("drops an ambiguous initial-and-last-name form", () => {
    const box = { players: [{ team: { displayName: "T" }, statistics: [{ athletes: [
      { athlete: { id: "1", displayName: "Jalen Williams" } },
      { athlete: { id: "2", displayName: "Jaylin Williams" } },
    ] }] }] };
    const idx = buildPlayerIndex(box);
    expect(findPlayerId(idx, "T", "J. Williams")).toBeNull();
    expect(findPlayerId(idx, "T", "Jaylin Williams")).toBe("2");
  });
});
