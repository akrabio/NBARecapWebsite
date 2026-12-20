import { createHash } from "node:crypto";
import { fetchEspnSummary, isEspnId } from "../../espn.js";
import { compareFinal } from "./transfer.js";
import { manifest, version } from "./score.js";

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const codes = { WSH: "WAS", GS: "GSW", NY: "NYK", NO: "NOP", SA: "SAS", UTAH: "UTA", PHO: "PHX" };
const api = "https://stats.nba.com/stats/";
const cdn = "https://cdn.nba.com/static/json/liveData/";
async function request(url) {
  try {
    return await fetchJson(url);
  } catch (err) {
    if (err.name !== "TimeoutError" && !err.cause?.code) throw err;
    return fetchJson(url);
  }
}

async function fetchJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Referer: "https://www.nba.com/",
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36",
    },
  });
  if (!response.ok) throw Error("NBA data unavailable " + response.status);
  return response.json();
}

export async function leagueDay(day) {
  const [year, month, d] = day.split("-");
  const date = [month, d, year].join("/");
  const params = new URLSearchParams({
    Counter: "0",
    DateFrom: date,
    DateTo: date,
    Direction: "ASC",
    LeagueID: "00",
    PlayerOrTeam: "P",
    Season: "2026-27",
    SeasonType: "Regular Season",
    Sorter: "DATE",
  });
  const { headers, rowSet } = (await request(api + "leaguegamelog?" + params)).resultSets[0];
  return rowSet
    .map((row) => Object.fromEntries(headers.map((key, i) => [key, row[i]])))
    .filter((p) => p.GAME_DATE === day && /^00226\d{5}$/.test(p.GAME_ID));
}

export function matchLeague(teams, rows) {
  const games = Map.groupBy(rows, (r) => r.GAME_ID);
  const hits = [...games.values()].filter((group) => {
    const totals = new Map();
    for (const r of group) totals.set(r.TEAM_ABBREVIATION, (totals.get(r.TEAM_ABBREVIATION) ?? 0) + r.PTS);
    return (
      totals.size === 2 &&
      teams.length === 2 &&
      teams.every((t) => {
        const code = t.team.abbreviation;
        return totals.get(codes[code] ?? code) === Number(t.score);
      })
    );
  });
  return hits.length === 1 ? hits[0] : null;
}

export async function buildReport(day, id, rows) {
  if (!isEspnId(id) || day < "2026-12-17" || day >= "2027-07-01") throw Error("Unsupported EGI game");
  const started = new Date().toISOString();
  const summary = await fetchEspnSummary(id);
  const c = summary?.header?.competitions?.[0];
  if (
    !c?.status?.type?.completed ||
    summary.header.id !== id ||
    summary.header.season.type !== 2 ||
    summary.header.season.year !== 2027 ||
    [summary.header.gameNote, ...(c.notes ?? []).map((n) => n.headline)].some((note) =>
      /all.star|cup\s*-\s*final$|cup championship/i.test(note),
    )
  )
    throw Error("Unsupported final");
  const league = matchLeague(c.competitors, rows);
  if (!league) throw Error("No unique official game");
  const nba = league[0].GAME_ID;
  const [box, feed] = await Promise.all(
    ["boxscore", "playbyplay"].map(
      async (kind) => (await request(cdn + kind + "/" + kind + "_" + nba + ".json")).game,
    ),
  );
  if (box.gameId !== nba || feed.gameId !== nba) throw Error("Provider ID mismatch");
  const { v2, status, stats, proposal, replacement, reason } = await compareFinal(
    summary,
    box,
    feed,
    league,
    async () => (await request(api + "playbyplayv3?EndPeriod=0&GameID=" + nba + "&StartPeriod=0")).game,
  );
  const teams = Object.fromEntries(
    c.competitors.map((t) => [t.homeAway, { name: t.team.displayName, score: Number(t.score) }]),
  );
  const common = { nba, date: c.date, espnHash: hash(summary), leagueHash: hash(league) };
  const result = {
    tip: c.date,
    teams,
    status,
    v2: { ...common, ...v2, boxHash: hash(box), playHash: hash(feed) },
  };
  if (stats) result.statsHash = hash(stats);
  if (reason) result.reason = reason;
  if (replacement) {
    result.change = proposal.change;
    result.replacement = {
      ...common,
      ...replacement,
      boxHash: hash(proposal.box),
      playHash: hash(proposal.feed),
    };
  }
  return {
    model: version,
    manifest,
    private: true,
    started,
    day,
    games: { [id]: result },
    counts: { total: 1, v2: Number(!v2.hold), corrected: Number(!v2.hold || !!replacement) },
  };
}
