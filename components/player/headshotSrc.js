// Client-safe helpers for the resized headshot route (app/api/headshot/[athleteId]).
// The server (lib/player/headshot.js) imports HEADSHOT_WIDTHS from here, so the
// widths the client asks for and the widths the route accepts cannot drift.

/** Widths the route will render; anything else is a 400. */
export const HEADSHOT_WIDTHS = Object.freeze([96, 192, 860]);

/** Width for the player-page hero. Also used to preload on tap, so the cache key matches. */
export const HERO_HEADSHOT_WIDTH = 860;

const ESPN_HEADSHOT = /^https:\/\/a\.espncdn\.com\/i\/headshots\/nba\/players\/full\/(\d{1,12})\.png$/;

/** Smallest allowed width ≥ 2× the CSS size (the largest when none is). */
export function headshotWidth(cssPx) {
  const want = Math.ceil(Number(cssPx) * 2) || 0;
  return HEADSHOT_WIDTHS.find((w) => w >= want) ?? HEADSHOT_WIDTHS[HEADSHOT_WIDTHS.length - 1];
}

/**
 * Maps an ESPN headshot URL (as in the payload) or an athlete id to
 * `/api/headshot/{id}?w={width}`. Any other URL is returned unchanged; an
 * empty value gives null.
 * @param {string|number|null|undefined} srcOrId
 * @param {number} width  one of HEADSHOT_WIDTHS
 */
export function headshotSrc(srcOrId, width) {
  if (srcOrId == null || srcOrId === "") return null;
  const value = String(srcOrId);
  const id = /^\d{1,12}$/.test(value) ? value : ESPN_HEADSHOT.exec(value)?.[1];
  if (!id) return value;
  const w = HEADSHOT_WIDTHS.includes(width) ? width : HERO_HEADSHOT_WIDTH;
  return `/api/headshot/${id}?w=${w}`;
}
