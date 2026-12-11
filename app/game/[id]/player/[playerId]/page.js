import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import PlayerGameView from "@/components/player/PlayerGameView";
import { teamShortHe } from "@/components/player/teams";
import { fetchEspnSummary } from "@/lib/espn";
import { getGameById } from "@/lib/games";
import { buildPlayerGame } from "@/lib/player/build";
import { getLeagueAverages } from "@/lib/player/league";
import { playerXfg } from "@/lib/xfg/player";
import { scoreGame } from "@/lib/xfg/score";
import model from "@/lib/xfg/model.json";

// One player's game (docs/player-page-plan.md §3). The page reads no cookies,
// headers or search params, so it is generated statically on first request
// (an empty generateStaticParams: nothing at build time) and regenerated in
// the background on the same period as the ESPN summary it is built from
// (SUMMARY_REVALIDATE in lib/espn.js; segment config must be a literal).
export const revalidate = 21600;

export async function generateStaticParams() {
  return [];
}

const isPlayerId = (id) => /^\d{1,12}$/.test(id || "");

// Shared by generateMetadata and the page within one render. The summary
// fetch is in the data cache, so only the build runs per render.
const loadSummary = cache((espnGameId) => fetchEspnSummary(espnGameId));

// The xFG model runs here, on the server; only its numbers reach the client.
// A scoring failure hides the xFG pieces rather than the page.
function scoreForPlayer(summary, data) {
  try {
    return playerXfg(scoreGame(summary, model), data);
  } catch (error) {
    console.error(`[xfg] player scoring failed: ${error?.message || error}`);
    return null;
  }
}

const loadPlayerGame = cache(async (espnGameId, playerId) => {
  const summary = await loadSummary(espnGameId);
  if (!summary) return null;
  const data = buildPlayerGame(summary, playerId);
  return data ? { ...data, xfg: data.final ? scoreForPlayer(summary, data) : null } : null;
});

function statLine(data) {
  const { line, team, opponent } = data;
  const result = `${teamShortHe(team.name)} ${team.score ?? ""}–${opponent.score ?? ""} ${teamShortHe(opponent.name)}`;
  if (!line) return `לא שיחק במשחק · ${result}`;
  return [
    `${line.pts ?? 0} נק׳, ${line.reb ?? 0} ריב׳, ${line.ast ?? 0} אס׳`,
    `${line.fgm ?? 0}/${line.fga ?? 0} מהשדה`,
    `${line.min ?? 0} דק׳`,
    result,
  ].join(" · ");
}

export async function generateMetadata({ params }) {
  const { id, playerId } = await params;
  const fallback = { title: "השחקן לא נמצא · סיכומי NBA", robots: { index: false } };
  if (!isPlayerId(playerId)) return fallback;
  const game = await getGameById(id);
  if (!game?.espn_game_id) return fallback;
  const data = await loadPlayerGame(game.espn_game_id, playerId);
  if (!data) return fallback;

  const name = data.player.name;
  const opponent = teamShortHe(data.opponent.name);
  const title = data.line
    ? `${name} · ${data.line.pts ?? 0} נק׳ מול ${opponent} · סיכומי NBA`
    : `${name} · לא שיחק מול ${opponent} · סיכומי NBA`;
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
  if (!game) notFound();

  // Legacy ESPN-id links resolve to the canonical Mongo id URL.
  if (game.id !== id) redirect(`/game/${game.id}/player/${playerId}`);

  if (!isPlayerId(playerId)) notFound();
  if (!game.espn_game_id) notFound();

  // The season year is in the summary header, so the league totals (cached a
  // day, never throws) are fetched alongside the player build.
  const summary = await loadSummary(game.espn_game_id);
  const [data, league] = await Promise.all([
    loadPlayerGame(game.espn_game_id, playerId),
    getLeagueAverages(summary?.header?.season?.year),
  ]);
  // Not in the box score, or the game isn't over (recaps are written after
  // the final buzzer, so this is rare).
  if (!data || !data.final) notFound();

  // Only the compact payload (lib/player/build.js) and league references reach the client.
  return <PlayerGameView key={playerId} data={{ ...data, league }} gameId={game.id} />;
}
