// app/api/player-season/[athleteId]/route.js — season averages before a game
// (docs/player-page-plan.md §6). Outcomes and cache headers come from
// lib/player/season.js.
import { getSeasonAverages } from "@/lib/player/season";

export async function GET(request, { params }) {
  const { athleteId } = await params;
  const query = new URL(request.url).searchParams;
  const { status, headers, body } = await getSeasonAverages({
    athleteId,
    season: query.get("season"),
    type: query.get("type"),
    before: query.get("before"),
    date: query.get("date"),
  });
  return Response.json(body, { status, headers });
}
