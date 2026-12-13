import { describe, expect, it } from "vitest";
import { getStandouts, namedCounts, standingsMoves } from "@/utils/nightBrief";
import { nightShooting, toXfgSummary, XFG_SUMMARY_VERSION } from "@/lib/xfg/night";

const story = (extra) => ({ periods: 4, wp: [0.5, 0.5], top_players: {}, lead_changes: 3, ...extra });
const game = (id, away, home, away_score, home_score, extra = {}) => ({
  id,
  away_team: away,
  home_team: home,
  away_score,
  home_score,
  title: "",
  content: "",
  ...extra,
});

// Hornets came back from 23 down, at 3% win probability
const comeback = game("a", "Charlotte Hornets", "Washington Wizards", 96, 90, {
  story: story({ max_lead: { home: 23, away: 8 }, winner_min_wp: 0.03, winner_min_wp_at: 1500 }),
});
const mitchell = game("b", "Golden State Warriors", "Cleveland Cavaliers", 116, 106, {
  story: story({
    max_lead: { home: 13, away: 12 },
    winner_min_wp: 0.4,
    top_players: { home: [{ id: "3908809", name: "Donovan Mitchell", pts: 38, reb: 4, ast: 4, fg: "15-25", tp: "6-10" }] },
  }),
});
const blowout = game("c", "Milwaukee Bucks", "Memphis Grizzlies", 103, 136, {
  story: story({ max_lead: { home: 35, away: 2 }, winner_min_wp: 0.8 }),
});

describe("namedCounts", () => {
  it("names the winners of each kind of game", () => {
    expect(namedCounts([comeback, mitchell, blowout])).toEqual([
      { label: "מהפך", teams: "הורנטס" },
      { label: "דריסה", teams: "גריזליס" },
    ]);
  });
});

describe("getStandouts", () => {
  it("picks the comeback, the top scorer and the blowout, each with its number", () => {
    const rows = getStandouts([comeback, mitchell, blowout]);
    expect(rows.map((r) => r.key)).toEqual(["comeback", "performance", "blowout"]);
    expect(rows[0]).toMatchObject({ gameId: "a", value: "3%", unit: "בשפל", title: "הורנטס חזרו מפיגור 23" });
    expect(rows[1]).toMatchObject({ name: "Donovan Mitchell", title: "קלע 38 בהפסד", value: "38", pic: { player: "3908809" } });
    expect(rows[1].line).toBe("15/25 מהשדה ו־6/10 לשלוש, 116:106 לווריורס.");
    expect(rows[2]).toMatchObject({ title: "גריזליס דרסו את באקס", value: "+33", line: "136:103, עם יתרון של 35 בשיא." });
  });
});

describe("standingsMoves", () => {
  const standings = {
    "Miami Heat": { conf: "E", rank: 2, prevRank: 3, w: 16, l: 8, streak: "W2" },
    "Boston Celtics": { conf: "E", rank: 3, prevRank: 2, w: 15, l: 9, streak: "L1" },
    "Philadelphia 76ers": { conf: "E", rank: 1, prevRank: 1, w: 18, l: 8, streak: "L3" },
  };
  const night = [
    game("d", "New York Knicks", "Miami Heat", 98, 104),
    game("e", "Orlando Magic", "Philadelphia 76ers", 118, 100),
  ];

  it("lists moves first, with who was passed, then long streaks", () => {
    expect(standingsMoves(night, standings)).toEqual([
      { team: "Miami Heat", move: 1, title: "היט עלו למקום 2 במזרח", sub: "עקפו את סלטיקס · 2 ניצחונות ברצף" },
      { team: "Philadelphia 76ers", move: 0, title: "76'רס: 3 הפסדים ברצף", sub: "מקום 1 במזרח" },
    ]);
  });
});

describe("nightShooting", () => {
  const xfg = (away, home) => ({ v: XFG_SUMMARY_VERSION, away, home });
  const side = (score, xScore, fgPct, xfgPct) => ({ score, xScore, diff: score - xScore, fgPct, xfgPct });

  it("waits for the whole night", () => {
    expect(nightShooting([{ ...mitchell, xfg: xfg(side(116, 103, 0.54, 0.46), side(106, 118, 0.48, 0.5)) }, blowout])).toBeNull();
  });

  it("ranks the biggest gaps and names losers who had the better shots", () => {
    const out = nightShooting([
      { ...mitchell, xfg: xfg(side(116, 103, 0.54, 0.46), side(106, 118, 0.48, 0.5)) },
      { ...blowout, xfg: xfg(side(103, 101, 0.45, 0.45), side(136, 117, 0.56, 0.47)) },
    ]);
    expect(out.teams.map((t) => [t.team, t.diff])).toEqual([
      ["Memphis Grizzlies", 19],
      ["Golden State Warriors", 13],
      ["Cleveland Cavaliers", -12],
    ]);
    expect(out.unlucky).toEqual(["Cleveland Cavaliers"]);
  });

  it("saves hidden games as final, and skips live ones", () => {
    expect(toXfgSummary({ hidden: "live" })).toBeNull();
    expect(toXfgSummary({ hidden: "coverage", modelVersion: "m1" })).toEqual({ v: XFG_SUMMARY_VERSION, model: "m1", hidden: "coverage" });
  });
});
