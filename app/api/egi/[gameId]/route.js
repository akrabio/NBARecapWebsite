import { ObjectId } from "mongodb";
import { getMongoClient, DB_NAME, COLLECTIONS } from "@/lib/mongodb";
import { serializeGame } from "@/lib/games";
import { getGameImpact } from "@/lib/egi/server/read";

// Keep the player page's ISR cache independent of late score corrections.
const headers = { "Cache-Control": "private, no-store" };
const missing = () => new Response(null, { status: 204, headers });

export async function GET(request, { params }) {
  const { gameId } = await params;
  const playerId = new URL(request.url).searchParams.get("player");
  if (process.env.EGI_DISPLAY !== "1" || !/^[a-f\d]{24}$/i.test(gameId) || !/^[1-9]\d{0,11}$/.test(playerId))
    return missing();
  try {
    // A read-only lookup. Never resolve missing IDs or initiate a provider request.
    const db = (await getMongoClient()).db(DB_NAME);
    const recap = await db.collection(COLLECTIONS.GAME_RECAPS).findOne(
      { _id: new ObjectId(gameId) },
      { timeoutMS: 1500, projection: {
        date: 1, espn_game_id: 1, game_status: 1, home_team: 1, away_team: 1, home_score: 1, away_score: 1,
      } },
    );
    if (!recap) return missing();
    const impact = await getGameImpact(serializeGame(recap), playerId);
    return impact ? Response.json(impact, { headers }) : missing();
  } catch (error) {
    console.warn("EGI recap unavailable", error.name);
    return missing();
  }
}
