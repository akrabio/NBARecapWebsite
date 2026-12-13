// Server-only data for the player page and its share image: one player's
// game built from the cached ESPN summary, with xFG scored on the server.
import { cache } from "react";
import { teamShortHe } from "@/components/player/teams";
import { fetchEspnSummary } from "@/lib/espn";
import { buildPlayerGame } from "@/lib/player/build";
import { playerXfg } from "@/lib/xfg/player";
import { scoreGame } from "@/lib/xfg/score";
import model from "@/lib/xfg/model.json";

export const isPlayerId = (id) => /^\d{1,12}$/.test(id || "");

// Shared within one render. The summary fetch is in the data cache, so only
// the build runs per render.
export const loadSummary = cache((espnGameId) => fetchEspnSummary(espnGameId));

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

// → the player's game, null when ESPN has no such game or the player isn't
// in its box score. Throws when ESPN fails (the page shows "try again").
export const loadPlayerGame = cache(async (espnGameId, playerId) => {
  const summary = await loadSummary(espnGameId);
  if (!summary) return null;
  const data = buildPlayerGame(summary, playerId);
  return data ? { ...data, xfg: data.final ? scoreForPlayer(summary, data) : null } : null;
});

// "ווריורס 116:106 קאבלירס": winner first, the way the recaps write scores
export function resultLine({ team, opponent }) {
  const [w, l] = (team.score ?? 0) >= (opponent.score ?? 0) ? [team, opponent] : [opponent, team];
  return `${teamShortHe(w.name)} ${w.score ?? ""}:${l.score ?? ""} ${teamShortHe(l.name)}`;
}

// "27 נק׳ · 7 ריב׳ · 9 אס׳"
export const praLine = (line) => `${line.pts ?? 0} נק׳ · ${line.reb ?? 0} ריב׳ · ${line.ast ?? 0} אס׳`;
