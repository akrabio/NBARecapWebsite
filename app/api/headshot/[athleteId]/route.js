// app/api/headshot/[athleteId]/route.js — ESPN headshot resized to WebP.
// Outcomes and cache headers come from lib/player/headshot.js.
import { getHeadshot } from "@/lib/player/headshot";

// sharp needs Node.
export const runtime = "nodejs";

export async function GET(request, { params }) {
  const { athleteId } = await params;
  const w = new URL(request.url).searchParams.get("w");
  const { status, headers, body } = await getHeadshot({ athleteId, w });
  if (Buffer.isBuffer(body)) return new Response(new Uint8Array(body), { status, headers });
  return Response.json(body, { status, headers });
}
