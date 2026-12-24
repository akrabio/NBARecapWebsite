// One stdout JSON object per invocation. The requested night's counts are at
// the top level. Recent corrections and catch-up work are reported separately.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { getMongoClient, DB_NAME, COLLECTIONS } from "../lib/mongodb.js";
import { emptyCounts, reconcileNight, runFailed, supportedDay, warmPrivateGames } from "../lib/egi/server/warm.js";

const journal = new URL("../ml/data/egi/nightly.json", import.meta.url);
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const shift = (date, days) =>
  new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
const valid = (day) => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && shift(day, 0) === day;

function saveJournal(state) {
  mkdirSync(new URL("./", journal), { recursive: true });
  const tmp = new URL("nightly.json.tmp", journal);
  writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  renameSync(tmp, journal);
}

async function processDay(recaps, day, expected, options) {
  const counts = {
    day,
    scheduled: expected?.games.length ?? null,
    recaps: 0,
    eligible: 0,
    unmatched: 0,
    notFinal: 0,
    outOfScope: 0,
    ...emptyCounts(),
  };
  let stage = "recaps";
  try {
    const docs = await recaps
      .find(
        { date: day },
        {
          projection: {
            espn_game_id: 1,
            date: 1,
            home_team: 1,
            away_team: 1,
            home_score: 1,
            away_score: 1,
            game_status: 1,
          },
        },
      )
      .toArray();
    counts.recaps = docs.length;
    stage = "schedule";
    const { games, pending, skipped } = reconcileNight(day, docs, expected);
    counts.eligible = games.length;
    counts.unmatched = pending.length;
    counts.notFinal = skipped.filter((r) => r.reason === "not_final").length;
    counts.outOfScope = skipped.length - counts.notFinal;
    for (const issue of pending) console.error(JSON.stringify({ day, stage, ...issue }));
    stage = "scoring";
    const [result] = await warmPrivateGames(games, options);
    Object.assign(counts, result);
  } catch (error) {
    counts.failed = counts.eligible || 1;
    console.error(JSON.stringify({ day, stage, reason: error.name }));
  }
  return counts;
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      write: { type: "boolean" },
      "dry-run": { type: "boolean" },
      expected: { type: "string" },
      force: { type: "boolean" },
    },
  });
  const [date] = positionals;
  if (
    positionals.length !== 1 ||
    !valid(date) ||
    (values.write && values["dry-run"]) ||
    (values.expected !== undefined && (!values.expected || values.force))
  )
    throw Error("Expected date [--dry-run|--write] [--expected file.json|--force]");
  const expected = values.expected ? read(values.expected) : null;
  if (values.expected && (!expected || expected.date !== date || !Array.isArray(expected.games)))
    throw Error("Invalid schedule");
  // Validate the complete handoff before starting any work, including retries.
  if (expected) reconcileNight(date, [], expected);
  const write = !!values.write;
  const options = { write, force: !!values.force };
  const flag = write ? "--write" : "--dry-run";
  if (!supportedDay(date)) {
    console.log(
      JSON.stringify({
        day: date,
        flag,
        status: "out_of_scope",
        ok: true,
        refresh: [],
        scheduled: expected?.games.length ?? null,
        ...emptyCounts(),
      }),
    );
    return;
  }

  // Only the locked summary launcher advances the journal. A manual backfill or
  // a dry run must never cause a later scheduled write to skip a date.
  const persist = expected && write;
  const state = expected && existsSync(journal) ? read(journal) : { last: date, pending: {} };
  if (!valid(state.last) || !supportedDay(state.last) || !Object.keys(state.pending).every(valid))
    throw Error("Invalid EGI journal");
  const days = new Set([date]);
  if (expected) {
    for (const offset of [-1, -2]) days.add(shift(date, offset));
    for (let day = shift(state.last, 1); day < date; day = shift(day, 1)) days.add(day);
    for (const day of Object.keys(state.pending)) if (day <= date) days.add(day);
  }
  const work = [...days].filter(supportedDay);
  if (persist) {
    if (date > state.last) state.last = date;
    // Preserve expected identities across retries. A failed upstream game can
    // clear only when a unique, matching final recap has actually appeared.
    for (const day of work) state.pending[day] ??= null;
    state.pending[date] = {
      date,
      games: expected.games.map(({ nba_game_id, home_team, away_team }) => ({
        nba_game_id,
        home_team,
        away_team,
        recap: "recap",
      })),
    };
    saveJournal(state);
  }
  const client = await getMongoClient();
  const results = [];
  try {
    const recaps = client.db(DB_NAME).collection(COLLECTIONS.GAME_RECAPS);
    for (const day of work) {
      const result = await processDay(recaps, day, day === date ? expected : state.pending[day], options);
      results.push(result);
      if (persist && !result.failed && !result.unmatched && !result.notFinal) {
        delete state.pending[day];
        saveJournal(state);
      }
    }
  } finally {
    await client.close();
  }
  const [night, ...refresh] = results;
  if (runFailed(night, refresh)) process.exitCode = 1;
  console.log(JSON.stringify({ ...night, flag, ok: !process.exitCode, refresh }));
}

main().catch((error) => {
  process.exitCode = 1;
  console.log(JSON.stringify({ day: process.argv[2], ok: false, failed: 1, error: error.name }));
  console.error("EGI invocation failed", error.name);
});
