// app/api/xfg/[gameId]/route.js — team xFG and expected score for the recap
// card (docs/xfg-ui-plan.md §3.3). Outcomes and cache headers come from
// lib/xfg/game.js. The model is imported here, on the server, and nowhere in
// client code.
import { getLeagueAverages } from "@/lib/player/league";
import { getXfgResponse } from "@/lib/xfg/game";
import model from "@/lib/xfg/model.json";

export async function GET(request, { params }) {
  const { gameId } = await params;
  const { status, headers, body } = await getXfgResponse(gameId, {
    model,
    getLeagueFt: async (year) => (await getLeagueAverages(year)).ft,
  });
  return Response.json(body, { status, headers });
}
