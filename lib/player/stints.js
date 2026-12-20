import { gameElapsedSec } from "../replay/normalize.js";
import { lineupTimeline } from "../replay/lineups.js";
import { EVENT_KINDS as K } from "../replay/types.js";

const isNum = Number.isFinite;
const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits;

// Events that don't move the "time of the foul" anchor for free throws.
const FT_TRANSPARENT = new Set([K.SUBSTITUTION, K.FREE_THROW, K.TIMEOUT, K.REVIEW]);

/**
 * On-court stints for one player from the lineup timeline. Null when the
 * team's lineup is invalid at any point or the result fails reconciliation
 * against the box line (minutes within 1, +/- exact).
 *
 * Plus/minus follows the box score's convention (verified on the fixtures):
 * free-throw points count for the five on court at the last event before the
 * free throws that isn't a sub, timeout or review (normally the foul), so a
 * player subbed in at the free throws gets none of them. One known source
 * quirk (401810791, subs logged after a challenge-overturned foul) fails
 * reconciliation and correctly yields null.
 */
export function buildStints(normalized, athleteId, teamId, line, timeline = lineupTimeline(normalized)) {
  if (!line || !normalized?.teams) return null;
  const side = normalized.teams.home.id === teamId ? "home" : normalized.teams.away.id === teamId ? "away" : null;
  if (!side) return null;
  const opp = side === "home" ? "away" : "home";
  const valid = (state) => state?.teams?.[teamId]?.valid === true;
  if (!valid(timeline.initial)) return null;

  const stints = [];
  let on = timeline.initial.teams[teamId].onCourt.includes(athleteId);
  let anchorOn = on; // on court at the foul (see above)
  if (on) stints.push({ startSec: 0, endSec: null, plusMinus: 0 });
  let elapsed = 0;
  let diff = 0;
  let lastPeriod = 1;
  const events = normalized.events;
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const state = timeline.states[i];
    if (!valid(state)) return null;
    if (isNum(event.gameElapsedSec)) elapsed = event.gameElapsedSec;
    if (isNum(event.period)) lastPeriod = Math.max(lastPeriod, event.period);
    const nowOn = state.teams[teamId].onCourt.includes(athleteId);
    if (nowOn && !on) stints.push({ startSec: elapsed, endSec: null, plusMinus: 0 });
    if (!nowOn && on) stints[stints.length - 1].endSec = elapsed;
    on = nowOn;
    if (!FT_TRANSPARENT.has(event.kind)) anchorOn = on;

    const s = event.scoreAfter;
    if (isNum(s?.[side]) && isNum(s?.[opp])) {
      const delta = s[side] - s[opp] - diff;
      diff += delta;
      const credited = event.kind === K.FREE_THROW ? anchorOn : on;
      if (delta && credited && stints.length) stints[stints.length - 1].plusMinus += delta;
    }
  }
  if (on) {
    const end = gameElapsedSec(lastPeriod, 0, normalized.format);
    stints[stints.length - 1].endSec = isNum(end) ? end : elapsed;
  }

  // Out and back in at the same clock (e.g. around free throws) is one stint.
  const merged = [];
  for (const st of stints) {
    const prev = merged[merged.length - 1];
    if (prev && prev.endSec === st.startSec) {
      prev.endSec = st.endSec;
      prev.plusMinus += st.plusMinus;
    } else merged.push({ ...st });
  }
  const out = merged.filter((st) => st.endSec > st.startSec || st.plusMinus !== 0);

  const seconds = out.reduce((a, st) => a + (st.endSec - st.startSec), 0);
  const pm = out.reduce((a, st) => a + st.plusMinus, 0);
  if (!isNum(line.min) || Math.abs(seconds / 60 - line.min) > 1) return null;
  if (!isNum(line.pm) || pm !== line.pm) return null;
  return out.map((st) => ({ startSec: round(st.startSec, 1), endSec: round(st.endSec, 1), plusMinus: st.plusMinus }));
}
