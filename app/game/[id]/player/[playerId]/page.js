import { PlayerImpact } from "@/components/player/GameImpact";
import { notFound, redirect } from "next/navigation";
import PlayerGameView from "@/components/player/PlayerGameView";
import GameGone, { goneGameDate } from "@/components/game/GameGone";
import PlayerMissing from "@/components/player/PlayerMissing";
import { TeamPickerProvider } from "@/components/games/TeamPicker";
import { NavigationProvider } from "@/components/NavigationProvider";
import { teamShortHe } from "@/components/player/teams";
import { getGameById } from "@/lib/games";
import { getLeagueAverages } from "@/lib/player/league";
import { isPlayerId, loadPlayerGame, loadSummary, praLine, resultLine } from "@/lib/player/page-data";

// One player's game (docs/player-page-plan.md §3). The page reads no cookies,
// headers or search params, so it is generated statically on first request
// (an empty generateStaticParams: nothing at build time) and regenerated in
// the background on the same period as the ESPN summary it is built from
// (SUMMARY_REVALIDATE in lib/espn.js; segment config must be a literal).
export const revalidate = 21600;

export async function generateStaticParams() {
  return [];
}

function statLine(data) {
  const { line } = data;
  const result = resultLine(data);
  if (!line) return `לא שיחק במשחק · ${result}`;
  return [praLine(line), `${line.fgm ?? 0}/${line.fga ?? 0} מהשדה`, `${line.min ?? 0} דק׳`, result].join(" · ");
}

export async function generateMetadata({ params }) {
  const { id, playerId } = await params;
  const fallback = { title: "השחקן לא נמצא · סיכומי NBA", robots: { index: false } };
  if (!isPlayerId(playerId)) return fallback;
  const game = await getGameById(id);
  if (!game?.espn_game_id) return fallback;
  const data = await loadPlayerGame(game.espn_game_id, playerId).catch(() => null);
  if (!data) return fallback;

  const name = data.player.name;
  const opponent = teamShortHe(data.opponent.name);
  // Hebrew first, so right-to-left previews don't open with the Latin name
  const title = data.line
    ? `${data.line.pts ?? 0} נק׳ מול ${opponent}: ${name} · סיכומי NBA`
    : `לא שיחק מול ${opponent}: ${name} · סיכומי NBA`;
  const description = statLine(data);
  return {
    title,
    description,
    // ~26 thin pages per game; the game page stays the canonical content.
    robots: { index: false },
    alternates: { canonical: `/game/${game.id}/player/${playerId}` },
    openGraph: { title, description, type: "article", locale: "he_IL" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function PlayerGamePage({ params }) {
  const { id, playerId } = await params;
  const game = await getGameById(id);
  if (!game) {
    const gone = goneGameDate(id);
    if (gone) return <GameGone date={gone} />;
    notFound();
  }

  // Legacy ESPN-id links resolve to the canonical Mongo id URL.
  if (game.id !== id) redirect(`/game/${game.id}/player/${playerId}`);

  if (!isPlayerId(playerId)) notFound();
  // No ESPN id yet means the lookup failed or timed out: worth a retry, not a 404.
  if (!game.espn_game_id) throw new Error(`No ESPN id yet for game ${game.id}`);

  // The season year is in the summary header, so the league totals (cached a
  // day, never throws) are fetched alongside the player build. ESPN failures
  // throw to the error page ("נסו שוב").
  const summary = await loadSummary(game.espn_game_id);
  if (!summary) throw new Error(`ESPN has no summary for game ${game.espn_game_id}`);
  const [data, league] = await Promise.all([
    loadPlayerGame(game.espn_game_id, playerId),
    getLeagueAverages(summary?.header?.season?.year),
  ]);

  // Only the compact payload (lib/player/build.js) and league references reach the client.
  return (
    <NavigationProvider>
      <TeamPickerProvider favorite={null}>
        {data?.final ? (
          <PlayerGameView key={playerId} data={{ ...data, league }} gameId={game.id}
            impact={process.env.EGI_DISPLAY === "1" && data.line?.min > 0 && !data.player.didNotPlay
              ? <PlayerImpact key={game.id + playerId} gameId={game.id} playerId={playerId} />
              : null} />
        ) : (
          // Not in this game's box score (or, rarely, the game isn't over)
          <PlayerMissing game={game} />
        )}
      </TeamPickerProvider>
    </NavigationProvider>
  );
}
