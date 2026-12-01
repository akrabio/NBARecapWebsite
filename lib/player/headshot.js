// Resized player headshots for `GET /api/headshot/[athleteId]?w=`.
//
// ESPN's full headshots are 1040×760 transparent PNGs (~200 KB). This fetches
// that one fixed URL for a numeric athlete id, resizes it with sharp (no
// upscaling, aspect ratio and alpha kept) and returns WebP (~33 KB at 860 px).
// The client never supplies a URL, so the route cannot be used as an open proxy.
//
// `getHeadshot(params, deps)` turns untrusted route values into
// `{ status, headers, body }` in the thin-route/service shape of
// lib/player/season.js: no Next.js imports, so tests drive it with a mocked fetch.
//
// Outcomes:
//   200 image/webp     → a week in browsers, 30 days at the CDN (+30 days stale)
//   400 invalid params → no-store
//   404 ESPN 4xx       → short public cache (players without a photo stay so)
//   502 ESPN 5xx / not an image / too large → no-store
//   504 timeout        → no-store

import sharp from "sharp";
import { isEspnId } from "../espn.js";
import { HEADSHOT_WIDTHS } from "../../components/player/headshotSrc.js";

export { HEADSHOT_WIDTHS };

const HEADSHOT_URL = "https://a.espncdn.com/i/headshots/nba/players/full/";

/** Upstream wait (connect and body) before answering 504. */
export const HEADSHOT_UPSTREAM_TIMEOUT_MS = 5000;

/** Refuse upstream bodies larger than this (the real ones are ~200 KB). */
const MAX_UPSTREAM_BYTES = 5 * 1024 * 1024;

const WEBP_QUALITY = 75;

export const HEADSHOT_CACHE = "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=2592000";
export const HEADSHOT_NOT_FOUND_CACHE = "public, max-age=3600, s-maxage=3600";

const ERRORS = Object.freeze({
  invalid_params: { status: 400, message: "Invalid athlete id or width", cache: "no-store" },
  not_found: { status: 404, message: "Headshot not found", cache: HEADSHOT_NOT_FOUND_CACHE },
  upstream_failed: { status: 502, message: "Headshot source is unavailable", cache: "no-store" },
  upstream_timeout: { status: 504, message: "Headshot source timed out", cache: "no-store" },
});

function errorResponse(code) {
  const { status, message, cache } = ERRORS[code];
  return { status, headers: { "Cache-Control": cache }, body: { error: code, message } };
}

/** The only URL this module ever fetches. */
export const espnHeadshotUrl = (athleteId) => `${HEADSHOT_URL}${athleteId}.png`;

/** Validates raw route values; returns `{ athleteId, width }` or null. */
export function parseHeadshotParams({ athleteId, w } = {}) {
  if (typeof athleteId !== "string" || !isEspnId(athleteId)) return null;
  if (typeof w !== "string" || !/^\d{1,4}$/.test(w)) return null;
  const width = Number(w);
  if (!HEADSHOT_WIDTHS.includes(width)) return null;
  return { athleteId, width };
}

/** Resize to `width` (never upscaling), keeping aspect ratio and alpha, as WebP. */
export function toWebp(input, width) {
  return sharp(input, { limitInputPixels: 4096 * 4096 })
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toBuffer();
}

const isTimeout = (error) => error?.name === "TimeoutError" || error?.name === "AbortError";
const logFailure = (label, athleteId, error) => console.error(`[headshot] ${label} for ${athleteId}: ${error?.name || "Error"}`);

/**
 * @param {{ athleteId: string, w: string|null }} raw  untrusted route values
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [deps]
 * @returns {Promise<{ status: number, headers: Record<string, string>, body: Buffer|object }>}
 */
export async function getHeadshot(raw, { fetchImpl = globalThis.fetch, timeoutMs = HEADSHOT_UPSTREAM_TIMEOUT_MS } = {}) {
  const params = parseHeadshotParams(raw);
  if (!params) return errorResponse("invalid_params");

  let input;
  try {
    // The signal also bounds reading the body, not just the response headers.
    const response = await fetchImpl(espnHeadshotUrl(params.athleteId), {
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (response.status >= 400 && response.status < 500) return errorResponse("not_found");
    if (!response.ok) {
      logFailure(`upstream ${response.status}`, params.athleteId, null);
      return errorResponse("upstream_failed");
    }
    if (Number(response.headers.get("content-length")) > MAX_UPSTREAM_BYTES) {
      logFailure("upstream too large", params.athleteId, null);
      return errorResponse("upstream_failed");
    }
    input = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    if (isTimeout(error)) {
      logFailure("upstream timeout", params.athleteId, error);
      return errorResponse("upstream_timeout");
    }
    logFailure("upstream failure", params.athleteId, error);
    return errorResponse("upstream_failed");
  }
  if (input.length === 0 || input.length > MAX_UPSTREAM_BYTES) {
    logFailure("upstream bad size", params.athleteId, null);
    return errorResponse("upstream_failed");
  }

  let body;
  try {
    body = await toWebp(input, params.width);
  } catch (error) {
    logFailure("not an image", params.athleteId, error);
    return errorResponse("upstream_failed");
  }

  return {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(body.length),
      "Cache-Control": HEADSHOT_CACHE,
      "X-Content-Type-Options": "nosniff",
    },
    body,
  };
}
