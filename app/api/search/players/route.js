// Players for the search sheet (see getSearchPlayers). Small (a few hundred
// rows for two weeks of recaps) and the same for everyone, so it's cached at
// the CDN and refreshed after each night's recaps come in.
import { getSearchPlayers } from "@/lib/games";

export async function GET() {
  const players = await getSearchPlayers();
  return Response.json(
    { players },
    { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" } }
  );
}
