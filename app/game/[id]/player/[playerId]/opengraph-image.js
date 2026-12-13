// Share image for a player's game (WhatsApp/X/Facebook previews): the
// headshot, the name, the line, the score and the site name. Sharing stays a
// link (the user's choice), so this is what a shared player looks like.
import sharp from "sharp";
import { ImageResponse } from "next/og";
import { getGameById } from "@/lib/games";
import { espnHeadshotUrl } from "@/lib/player/headshot";
import { isPlayerId, loadPlayerGame, praLine, resultLine } from "@/lib/player/page-data";
import { OG, loadFont, ogCache, visualRtl } from "@/lib/og";

export const alt = "השורה של השחקן במשחק";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The headshot as a small PNG data URL (ESPN's are 1040×760), or null
async function headshot(id) {
  try {
    const response = await fetch(espnHeadshotUrl(id), { next: { revalidate: 86400 * 7 } });
    if (!response.ok) return null;
    const png = await sharp(Buffer.from(await response.arrayBuffer())).resize({ width: 620 }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

async function plainCard() {
  const brand = visualRtl("סיכומי NBA בעברית");
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "center", background: OG.bg }}>
        <div style={{ fontSize: 80, fontWeight: 800, color: OG.brand }}>{brand}</div>
      </div>
    ),
    { ...size, fonts: [{ name: "Open Sans", data: await loadFont(brand, 800), weight: 800 }] }
  );
}

export default async function Image({ params }) {
  const { id, playerId } = await params;
  const game = isPlayerId(playerId) ? await getGameById(id) : null;
  const data = game?.espn_game_id ? await loadPlayerGame(game.espn_game_id, playerId).catch(() => null) : null;
  if (!data?.line) return plainCard();

  const name = data.player.name;
  const line = visualRtl(praLine(data.line));
  const shooting = visualRtl(`${data.line.fgm ?? 0}/${data.line.fga ?? 0} מהשדה · ${data.line.min ?? 0} דק׳`);
  const result = visualRtl(resultLine(data));
  const brand = visualRtl("סיכומי NBA");
  const text = [name, line, shooting, result, brand, "0123456789:/·"].join("");
  const [photo, bold, regular] = await Promise.all([headshot(playerId), loadFont(text, 800), loadFont(text, 400)]);

  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: OG.bg, fontFamily: "Open Sans" }}>
        {/* Left: the headshot, standing on the bottom edge */}
        <div style={{ display: "flex", width: 520, alignItems: "flex-end", justifyContent: "center" }}>
          {photo && <img alt="" src={photo} width={520} height={380} style={{ objectFit: "contain" }} />}
        </div>
        {/* Right: what happened, right-aligned like the site */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            alignItems: "flex-end",
            justifyContent: "space-between",
            padding: "52px 64px 52px 24px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, fontWeight: 800, color: OG.ink }}>
            {brand}
            <div style={{ display: "flex", width: 34, height: 34, borderRadius: 999, background: OG.brand }} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ fontSize: name.length > 18 ? 60 : 72, fontWeight: 800, color: OG.ink, lineHeight: 1.05, textAlign: "right" }}>
              {name}
            </div>
            <div style={{ marginTop: 22, fontSize: 52, fontWeight: 800, color: OG.brand }}>{line}</div>
            <div style={{ marginTop: 10, fontSize: 32, fontWeight: 400, color: OG.subtle }}>{shooting}</div>
          </div>
          <div style={{ display: "flex", fontSize: 36, fontWeight: 800, color: OG.ink }}>{result}</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Open Sans", data: bold, weight: 800 },
        { name: "Open Sans", data: regular, weight: 400 },
      ],
      headers: ogCache(Boolean(data.final)),
    }
  );
}
