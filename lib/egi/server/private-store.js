// One private versioned record per ESPN final.
import assert from "node:assert/strict";

const dayOf = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
const hash = /^[0-9a-f]{64}$/;

function checkScores(row) {
  if (row.hold !== null) {
    assert(typeof row.hold === "string" && row.hold && !("players" in row));
    return;
  }
  assert(["espn", "nba"].includes(row.source) && /^00226\d{5}$/.test(row.nba));
  for (const key of ["espnHash", "boxHash", "playHash"]) assert(hash.test(row[key]));
  assert(Object.keys(row.players).length > 0);
  for (const [id, line] of Object.entries(row.players)) {
    assert(
      /^[1-9]\d*$/.test(id) && Number.isFinite(line.score) && Number.isFinite(line.minutes) && line.minutes > 0,
    );
  }
}

function validateReport(report, day, manifest) {
  assert(report.private === true && report.day === day && report.model === "egi-v2-transfer-v1");
  assert(report.manifest === manifest && hash.test(manifest));
  assert(Number.isFinite(Date.parse(report.started)));
  let v2 = 0,
    recovered = 0;
  for (const [eid, game] of Object.entries(report.games)) {
    assert(/^\d+$/.test(eid) && dayOf.format(new Date(game.tip)) === day);
    for (const side of ["home", "away"]) {
      const team = game.teams[side];
      assert(team.name && Number.isInteger(team.score) && team.score > 0);
    }
    assert(game.teams.home.score !== game.teams.away.score);
    checkScores(game.v2);
    if (game.v2.hold === null) {
      v2++;
      assert.equal(game.status, "unchanged");
    }
    assert(
      ["unchanged", "stats_unavailable", "no_unique_transfer", "failed_checks", "recovered"].includes(
        game.status,
      ),
    );
    if (game.status === "recovered") {
      assert(["site_box_conflict", "league_box_conflict"].includes(game.v2.hold));
      assert(game.change.kind === "transfer" && hash.test(game.statsHash));
      const row = game.replacement;
      checkScores(row);
      assert(
        row.hold === null &&
          row.source === "nba" &&
          row.nba === game.v2.nba &&
          row.espnHash === game.v2.espnHash,
      );
      recovered++;
    } else assert(!("replacement" in game));
  }
  assert.deepEqual(report.counts, { total: Object.keys(report.games).length, v2, corrected: v2 + recovered });
}

export async function storeNight({ recaps, scores, report, day, manifest, write = false }) {
  validateReport(report, day, manifest);
  const docs = await recaps
    .find(
      { date: day },
      {
        projection: {
          espn_game_id: 1,
          home_team: 1,
          away_team: 1,
          home_score: 1,
          away_score: 1,
          game_status: 1,
        },
      },
    )
    .toArray();
  const started = new Date(report.started);
  const operations = [],
    pending = [];
  for (const [eid, game] of Object.entries(report.games)) {
    const matches = docs.filter((d) => String(d.espn_game_id) === eid);
    const doc = matches[0];
    if (
      matches.length !== 1 ||
      (doc.game_status && doc.game_status !== "final") ||
      !["home", "away"].every(
        (side) =>
          doc[side + "_team"] === game.teams[side].name &&
          Number(doc[side + "_score"]) === game.teams[side].score,
      )
    ) {
      pending.push(eid);
      continue;
    }
    const key = report.model + "/" + eid;
    const update = {
      $setOnInsert: { first: game, firstAt: started },
      $set: {
        recapId: doc._id,
        espn_game_id: eid,
        date: day,
        private: true,
        version: report.model,
        manifest,
        checkedAt: started,
        current: game,
      },
    };
    operations.push({
      updateOne: { filter: { _id: key, manifest, checkedAt: { $lte: started } }, update, upsert: true },
    });
  }
  // The guarded upsert collides on _id if another run has already saved a
  // newer result. Only a confirmed newer record with the same identity wins.
  let written = 0,
    superseded = 0;
  if (write && operations.length) {
    try {
      const result = await scores.bulkWrite(operations, { ordered: false });
      written = result.matchedCount + result.upsertedCount;
      if (written !== operations.length) throw Error("Unconfirmed EGI write");
    } catch (error) {
      if (error.code !== 11000 || operations.length !== 1) throw error;
      const { filter, update } = operations[0].updateOne;
      const saved = await scores.findOne(
        { _id: filter._id },
        { projection: { manifest: 1, checkedAt: 1, recapId: 1 } },
      );
      if (saved && saved.manifest !== manifest)
        throw Object.assign(Error("EGI manifest conflict"), { code: "manifest_conflict" });
      if (!saved || String(saved.recapId) !== String(update.$set.recapId) || !(saved.checkedAt > started))
        throw error;
      superseded++;
    }
  }
  return { day, write, matched: operations.length - superseded, written, superseded, pending };
}
