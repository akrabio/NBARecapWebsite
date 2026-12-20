import { getGameImpact } from "@/lib/egi/server/read";
import ImpactHighlights from "@/components/game/ImpactHighlights";
import { notFound, redirect } from "next/navigation";
import GameView from "@/components/game/GameView";
import GameGone, { goneGameDate } from "@/components/game/GameGone";
import { TeamPickerProvider } from "@/components/games/TeamPicker";
import { NavigationProvider } from "@/components/NavigationProvider";
import { readFavorite } from "@/lib/favorite-server";
import { getGameById, getGameMedia } from "@/lib/games";
import { getSnippet } from "@/lib/recap";
import { nbaEnToHe, nbaShortHe } from "@/utils/consts";
import { matchupText } from "@/utils/gameUtils";

const shortName = (team) => nbaShortHe[team] || nbaEnToHe[team] || team;

export async function generateMetadata({ params }) {
  const { id } = await params;
  const game = await getGameById(id);
  if (!game) return { title: "המשחק לא נמצא · סיכומי NBA", robots: { index: false } };

  const title = `${matchupText(game, shortName)} · סיכומי NBA`;
  const description = (getSnippet(game.content) || "").slice(0, 200);
  return {
    title,
    description,
    alternates: { canonical: `/game/${game.id}` },
    openGraph: { title, description, type: "article", locale: "he_IL" },
    twitter: { card: "summary_large_image", title, description },
  };
}

// Only the recap and stats tabs can be opened from the URL; never the
// replay, which keeps direct replay opens spoiler-free.
const URL_TABS = new Set(["recap", "box"]);

export default async function GamePage({ params, searchParams }) {
  const { id } = await params;
  const { tab } = await searchParams;
  const initialTab = URL_TABS.has(tab) ? tab : undefined;
  const game = await getGameById(id);
  if (!game) {
    // An expired recap (kept two weeks): say so, with the date
    const gone = goneGameDate(id);
    if (gone) return <GameGone date={gone} />;
    notFound();
  }

  // Legacy ESPN-id links resolve to the canonical Mongo id URL.
  if (game.id !== id) redirect(`/game/${game.id}${initialTab ? `?tab=${initialTab}` : ""}`);

  const [{ favorite }, media, impact] = await Promise.all([
    readFavorite(), getGameMedia(game), getGameImpact(game),
  ]);

  return (
    <NavigationProvider>
      <TeamPickerProvider favorite={favorite}>
        <GameView key={game.id} game={game} media={media} initialTab={initialTab}
          impactHighlights={impact && <ImpactHighlights rows={impact.rows} />} />
      </TeamPickerProvider>
    </NavigationProvider>
  );
}
