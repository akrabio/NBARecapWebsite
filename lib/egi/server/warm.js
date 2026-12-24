// Nightly writer called from the summary pipeline. The website only reads verified results.
import { buildReport, leagueDay } from "./feeds.js";
import { manifest, version } from "./score.js";
import { storeNight } from "./private-store.js";
import { DB_NAME, COLLECTIONS, getMongoClient } from "../../mongodb.js";

const hour = 3600000;

export function needsRefresh(saved, game, now = Date.now()) {
  if (!saved || saved.manifest !== manifest || String(saved.recapId) !== String(game.id)) return true;
  if (game.nba_game_id && saved.current?.v2?.nba !== game.nba_game_id) return true;
  for (const side of ["home", "away"]) {
    const team = saved.current?.teams?.[side];
    if (
      game[side + "_team"] &&
      (team?.name !== game[side + "_team"] || team?.score !== Number(game[side + "_score"]))
    )
      return true;
  }
  const checked = new Date(saved.checkedAt).getTime();
  const elapsed = now - checked;
  if (!Number.isFinite(elapsed) || elapsed < 0) return true;
  // Check for late revisions after the first morning. Retry unresolved records more often.
  const late = Date.parse(game.date + "T12:00:00Z") + 48 * hour;
  if (checked >= late) return false;
  return elapsed >= (saved.current?.v2?.hold ? 3 : 12) * hour;
}

export function emptyCounts() {
  return { cached: 0, matched: 0, scored: 0, held: 0, recovered: 0, written: 0, failed: 0 };
}

async function warmDay(day, games, write, force) {
  const db = (await getMongoClient()).db(DB_NAME);
  const recaps = db.collection(COLLECTIONS.GAME_RECAPS);
  const scores = db.collection(COLLECTIONS.EGI_PRIVATE);
  const keys = games.map((g) => version + "/" + g.espn_game_id);
  const saved = await scores
    .find(
      { _id: { $in: keys } },
      {
        projection: {
          manifest: 1,
          recapId: 1,
          checkedAt: 1,
          "current.v2.hold": 1,
          "current.v2.nba": 1,
          "current.teams": 1,
        },
      },
    )
    .toArray();
  const pending = games.filter(
    (g, i) =>
      force ||
      needsRefresh(
        saved.find((s) => s._id === keys[i]),
        g,
      ),
  );
  const counts = emptyCounts();
  counts.cached = games.length - pending.length;
  if (!pending.length) return counts;

  function failure(game, stage, error) {
    counts.failed++;
    // Provider errors can include full URLs or payloads. Log only known codes and error types.
    const reason = error.code === "manifest_conflict" ? error.code : error.name;
    console.error(JSON.stringify({ day, id: game.espn_game_id, stage, reason }));
  }

  let league;
  try {
    league = await leagueDay(day);
  } catch (error) {
    for (const game of pending) failure(game, "league", error);
    return counts;
  }
  for (const game of pending) {
    const id = String(game.espn_game_id);
    let stage = "score";
    try {
      const report = await buildReport(day, id, league);
      const row = report.games[id];
      if (game.nba_game_id && row.v2.nba !== game.nba_game_id) {
        failure(game, "identity", { name: "nba_id_mismatch" });
        continue;
      }
      stage = "store";
      const result = await storeNight({ recaps, scores, report, day, manifest, write });
      if (result.pending.length) {
        failure(game, stage, { name: "recap_changed" });
        continue;
      }
      if (result.superseded) {
        counts.cached++;
        continue;
      }
      counts.matched++;
      counts.written += result.written;
      if (row.status === "recovered") counts.recovered++;
      else if (row.v2.hold) counts.held++;
      else counts.scored++;
    } catch (error) {
      failure(game, stage, error);
    }
  }
  return counts;
}

// A scoring error on any day fails the run, and so does a missing recap on the
// requested night. One still missing from an earlier day is only reported (it
// stays in the journal), so it can't mask the result of every later night.
export function runFailed(night, refresh) {
  return Boolean(night.unmatched) || [night, ...refresh].some((day) => day.failed > 0);
}

export function supportedDay(day) {
  return day >= "2026-12-17" && day < "2027-07-01";
}

export async function warmPrivateGames(games, { write = false, force = false } = {}) {
  const eligible = games.filter(
    (g) =>
      supportedDay(g.date) &&
      /^\d+$/.test(g.espn_game_id) &&
      g.home_score > 0 &&
      g.away_score > 0 &&
      (!g.game_status || g.game_status === "final"),
  );
  const results = [];
  for (const [day, rows] of Map.groupBy(eligible, (g) => g.date))
    results.push(await warmDay(day, rows, write, force));
  return results;
}

// Contract with NBADailySummary/utils/egi.py. A failed upstream game must not
// silently count as a successful night or match an unrelated recap.
export function reconcileNight(date, recaps, expected) {
  if (expected && (expected.date !== date || !Array.isArray(expected.games))) throw Error("Wrong EGI schedule");
  const games = [],
    pending = [],
    skipped = [];
  const scheduled = expected?.games ?? recaps;
  const ids = new Set(),
    pairs = new Set();
  for (const item of scheduled) {
    const id = expected ? item.nba_game_id : (item.espn_game_id ?? String(item._id));
    if (expected) {
      if (typeof id !== "string" || !/^\d{10}$/.test(id) || ids.has(id))
        throw Error("Invalid or duplicate scheduled ID");
      ids.add(id);
      if (!/^00226/.test(id) || item.recap === "not_final") {
        skipped.push({ id, reason: !/^00226/.test(id) ? "out_of_scope" : "not_final" });
        continue;
      }
      const pair = JSON.stringify([item.home_team, item.away_team]);
      if (!item.home_team || !item.away_team || item.home_team === item.away_team || pairs.has(pair))
        throw Error("Invalid or duplicate scheduled matchup");
      pairs.add(pair);
      if (item.recap !== "recap") {
        pending.push({ id, reason: "upstream_failure" });
        continue;
      }
    }
    const matches = expected
      ? recaps.filter((r) => r.home_team === item.home_team && r.away_team === item.away_team)
      : [item];
    const doc = matches[0];
    let reason;
    if (!doc) reason = "missing_recap";
    else if (matches.length > 1) reason = "duplicate_recap";
    else if (!doc.espn_game_id) reason = "missing_espn_id";
    else if (recaps.filter((r) => String(r.espn_game_id) === String(doc.espn_game_id)).length > 1)
      reason = "duplicate_espn_id";
    else if (
      !/^\d{1,12}$/.test(doc.espn_game_id) ||
      !(doc.home_score > 0 && doc.away_score > 0) ||
      (doc.game_status && doc.game_status !== "final")
    )
      reason = "invalid_recap";
    if (reason) {
      pending.push({ id, reason });
      continue;
    }
    games.push({ ...doc, id: String(doc._id), nba_game_id: item.nba_game_id });
  }
  return { games, pending, skipped };
}
