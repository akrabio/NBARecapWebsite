// How many games ESPN's scoreboard has for a night, to tell readers when
// recaps are still coming (DESIGN review §5). Never blocks the page: a slow
// or failed ESPN answer means null, and the note is left out.
import { shiftDateKey, todayKey } from "@/lib/dates";

const SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=";
const TIMEOUT_MS = 1500;

// → { total, finished } for the night of `date` (a US date key), or null
export async function getScoreboardCount(date) {
  // Recent nights change while games finish; older ones are settled
  const recent = date >= shiftDateKey(todayKey(), -2);
  try {
    const response = await fetch(SCOREBOARD_URL + date.replace(/-/g, ""), {
      next: { revalidate: recent ? 600 : 86400 },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const events = (await response.json()).events || [];
    // Postponed games never get a recap
    const played = events.filter((e) => e.status?.type?.name !== "STATUS_POSTPONED");
    return { total: played.length, finished: played.filter((e) => e.status?.type?.completed).length };
  } catch {
    return null;
  }
}
