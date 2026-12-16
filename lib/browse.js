// Data for the home page: one night's games (or a team's recent games).
import { getEarliestGameDate, getGamesByDate, getLatestGameDate, getRecentGamesByTeam, getStandings } from "@/lib/games";
import { getNextGame } from "@/lib/schedule";
import { getScoreboardCount } from "@/lib/scoreboard";
import { parseDateKey, shiftDateKey } from "@/lib/dates";
import { getNightSummary, orderByStory } from "@/utils/gameStory";
import { getStandouts, standingsMoves } from "@/utils/nightBrief";
import { nightShooting } from "@/lib/xfg/night";

// The team schedule is the current season's, so "next game" only makes sense
// for recent nights.
const NEXT_GAME_DAYS = 7;
const FORM_GAMES = 5;
// Recaps are kept two weeks; the pager stops there.
const KEEP_DAYS = 14;

// The pager's neighbours: the nearest nights that have games. The newest
// night is "/", so the link readers share for "last night" stays short.
async function pagerLinks(date, today) {
  const [prev, next, latest] = await Promise.all([
    getLatestGameDate({ before: date }),
    getEarliestGameDate({ after: date, onOrBefore: today }),
    getLatestGameDate({ onOrBefore: today }),
  ]);
  const href = (key) => (key === latest ? "/" : `/?date=${key}`);
  return {
    prevHref: prev && prev >= shiftDateKey(today, -KEEP_DAYS) ? href(prev) : null,
    nextHref: next ? href(next) : null,
  };
}

// Recaps are written once a night (08:00–09:30 Israel time). When the default
// view is still on an older night and ESPN already has finished games after
// it, say so: { count } for the note above the list.
async function pendingNight(latest, today) {
  // Only right after the latest night (never across an offseason)
  if (latest < shiftDateKey(today, -3)) return null;
  for (let key = shiftDateKey(latest, 1); key <= today; key = shiftDateKey(key, 1)) {
    const board = await getScoreboardCount(key);
    if (board?.finished) return { count: board.finished };
    if (!board) return null;
  }
  return null;
}

// The night's recaps while the job is still running: { done, total }
async function nightProgress(date, done, today) {
  if (date < shiftDateKey(today, -2)) return null;
  const board = await getScoreboardCount(date);
  return board && board.total > done ? { done, total: board.total } : null;
}

export async function getBrowseData({ date: dateParam, team, favorite, today }) {
  if (team) {
    const games = await getRecentGamesByTeam(team, 5);
    return { mode: "team", team, date: null, games, ordered: games };
  }

  // Default to the latest day that has recaps, so the offseason never opens on an empty page.
  // Future dates have nothing to show, so they're treated like no date.
  const validDate = parseDateKey(dateParam) && dateParam <= today;
  const date = validDate ? dateParam : (await getLatestGameDate({ onOrBefore: today })) || today;
  const [games, pager, pending] = await Promise.all([
    getGamesByDate(date),
    pagerLinks(date, today),
    validDate ? null : pendingNight(date, today),
  ]);

  if (games.length === 0) {
    // A direct link to a night with no recaps: were there games at all?
    const [previousDate, board] = await Promise.all([getLatestGameDate({ before: date }), getScoreboardCount(date)]);
    return { mode: "date", date, pager, ordered: [], previousDate, missing: Boolean(board?.total) };
  }

  // "My team" goes first: its game that day, its recent form and next game.
  const favoriteGame = favorite ? games.find((g) => g.home_team === favorite || g.away_team === favorite) : null;
  const [standings, favoriteRecent, nextGame, progress] = await Promise.all([
    getStandings(date),
    favorite ? getRecentGamesByTeam(favorite, FORM_GAMES, { onOrBefore: date }) : [],
    // undefined = not looked up (an old night), null = nothing scheduled
    favorite && date >= shiftDateKey(today, -NEXT_GAME_DAYS) ? getNextGame(favorite, date) : undefined,
    nightProgress(date, games.length, today),
  ]);
  const others = orderByStory(games.filter((g) => g !== favoriteGame));

  return {
    mode: "date",
    date,
    pager,
    pending,
    progress,
    favoriteGame,
    favoriteRecent,
    favoriteStanding: (favorite && standings[favorite]) || null,
    standings: Object.keys(standings).length ? standings : null,
    nextGame,
    summary: getNightSummary(games, { favorite }),
    standouts: getStandouts(games, { standings }),
    moves: standingsMoves(games, standings),
    // Only with the whole night in: never half a night
    shooting: progress ? null : nightShooting(games),
    others,
    ordered: [favoriteGame, ...others].filter(Boolean),
  };
}
