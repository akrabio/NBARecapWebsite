// Only server pages consume this module. No first observations or transfer candidates reach the client.
import { getMongoClient, DB_NAME, COLLECTIONS } from "../../mongodb.js";
import { isEspnId } from "../../espn.js";
import { teamShortHe } from "@/components/player/teams";
import model from "./model.json" with { type: "json" };

const eastern = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
const key = (game) => model.version + "/" + game.espn_game_id;

function breakdown(parts, total) {
  if (!parts) return null;
  const grouped = {
    shooting: parts.shooting,
    assist: parts.assist,
    turnover: parts.turnover,
    line: parts.free_throw + parts.drawn,
    boards: parts.oreb + parts.dreb,
    defense: parts.steal + parts.block + parts.committed,
  };
  const values = Object.values(grouped);
  if (!values.every(Number.isFinite) || Math.abs(values.reduce((a, b) => a + b, 0) - total) > 1e-8)
    throw Error("EGI breakdown mismatch");
  return grouped;
}

export function publicImpact(doc, game, playerId, now = Date.now()) {
  const current = doc?.current;
  const v2 = current?.v2;
  if (
    !doc ||
    doc._id !== key(game) ||
    doc.version !== model.version ||
    doc.manifest !== model.manifest ||
    String(doc.recapId) !== game.id ||
    doc.date !== game.date ||
    doc.espn_game_id !== String(game.espn_game_id) ||
    (game.game_status && game.game_status !== "final") ||
    current?.status !== "unchanged" ||
    v2?.hold !== null ||
    !["nba", "espn"].includes(v2.source) ||
    !/^00226\d{5}$/.test(v2.nba) ||
    !v2.players ||
    Array.isArray(v2.players)
  )
    return null;

  const tip = Date.parse(current.tip);
  const checked = new Date(doc.checkedAt).getTime();
  // Allow a nightly refresh plus 12h of slack. A late verification settles a final.
  const settled = Date.parse(game.date + "T12:00:00Z") + 48 * 3600000;
  if (
    !Number.isFinite(tip) ||
    !Number.isFinite(checked) ||
    checked < tip ||
    checked > now ||
    eastern.format(tip) !== game.date ||
    (checked < settled && now - checked > 36 * 3600000)
  )
    return null;
  for (const side of ["home", "away"]) {
    const team = current.teams?.[side];
    if (
      !team?.name ||
      team.name !== game[side + "_team"] ||
      !Number.isInteger(team.score) ||
      team.score <= 0 ||
      team.score !== game[side + "_score"]
    )
      return null;
  }
  if (game.home_score === game.away_score) return null;

  const rows = [];
  const sides = new Set();
  let entry = null;
  for (const [id, p] of Object.entries(v2.players)) {
    if (
      !/^[1-9]\d{0,11}$/.test(id) ||
      !["home", "away"].includes(p?.side) ||
      typeof p.name !== "string" ||
      !p.name.trim() ||
      !Number.isFinite(p.score) ||
      !Number.isFinite(p.minutes) ||
      p.minutes <= 0
    )
      return null;
    sides.add(p.side);
    const { name, score, minutes } = p;
    const parts = breakdown(p.parts, score);
    if (id === playerId) entry = { score, minutes, parts };
    rows.push({
      id,
      name,
      team: teamShortHe(current.teams[p.side].name),
      score,
      minutes,
      href: "/game/" + game.id + "/player/" + id + "#adv",
    });
  }
  if (sides.size !== 2 || (playerId && !entry)) return null;
  return { rows: rows.sort((a, b) => b.score - a.score), entry };
}

export async function getGameImpact(game, playerId) {
  if (
    process.env.EGI_DISPLAY !== "1" ||
    !isEspnId(game.espn_game_id) ||
    game.date < "2026-12-17" ||
    game.date >= "2027-07-01"
  )
    return null;
  try {
    const db = (await getMongoClient()).db(DB_NAME);
    const doc = await db
      .collection(COLLECTIONS.EGI_PRIVATE)
      .findOne(
        { _id: key(game), "current.status": "unchanged", "current.v2.hold": { $type: 10 } },
        {
          timeoutMS: 1500,
          projection: {
            version: 1,
            manifest: 1,
            recapId: 1,
            date: 1,
            espn_game_id: 1,
            checkedAt: 1,
            "current.status": 1,
            "current.tip": 1,
            "current.teams": 1,
            "current.v2.source": 1,
            "current.v2.nba": 1,
            "current.v2.hold": 1,
            "current.v2.players": 1,
          },
        },
      );
    return publicImpact(doc, game, playerId);
  } catch (error) {
    console.warn("EGI unavailable", game.espn_game_id, error.name);
    return null;
  }
}
