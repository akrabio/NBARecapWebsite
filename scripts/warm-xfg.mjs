// Saves the team xFG summary (lib/xfg/night.js) on a night's recaps, so the
// home page's "קליעה מול הצפי" is ready before the morning readers. Run it
// after the recap pipeline, next to snapshot-standings. One game at a time:
// each game is ~25 ESPN requests (a season game log per free-throw shooter),
// and only games still missing a current summary are fetched, so a rerun
// picks up where a failed one stopped.
//
//   node --env-file=.env.local scripts/warm-xfg.mjs 2026-12-12 [--dry-run]
import { COLLECTIONS, DB_NAME, getMongoClient } from "../lib/mongodb.js";
import { fetchEspnSummary } from "../lib/espn.js";
import { getLeagueAverages } from "../lib/player/league.js";
import { getGameXfg } from "../lib/xfg/game.js";
import { needsXfgSummary, toXfgSummary } from "../lib/xfg/night.js";
import model from "../lib/xfg/model.json" with { type: "json" };

const date = process.argv[2];
const dryRun = process.argv.includes("--dry-run");
if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
  console.error("Usage: warm-xfg.mjs <yyyy-MM-dd> [--dry-run]");
  process.exit(1);
}

const client = await getMongoClient();
const recaps = client.db(DB_NAME).collection(COLLECTIONS.GAME_RECAPS);
const docs = (await recaps.find({ date }, { projection: { espn_game_id: 1, away_team: 1, home_team: 1, xfg: 1 } }).toArray()).filter(
  (doc) => needsXfgSummary(doc, model.version)
);
console.log(`${date}: ${docs.length} recaps need an xFG summary${dryRun ? " (dry run)" : ""}`);

let failed = 0;
for (const doc of docs) {
  const label = `${doc.away_team} @ ${doc.home_team}`;
  try {
    const summary = await fetchEspnSummary(doc.espn_game_id);
    if (!summary) throw new Error("no ESPN summary");
    const leagueFt = (await getLeagueAverages(summary.header?.season?.year)).ft;
    const xfg = toXfgSummary(await getGameXfg(summary, { model, leagueFt }));
    if (!xfg) throw new Error("game not final");
    console.log(`${label}: ${xfg.hidden ? `hidden (${xfg.hidden})` : `${xfg.away.diff} / ${xfg.home.diff}`}`);
    if (!dryRun) await recaps.updateOne({ _id: doc._id }, { $set: { xfg } });
  } catch (error) {
    failed++;
    console.error(`${label}: ${error.message}`);
  }
}
await client.close();
if (failed) process.exitCode = 1;
