// ESPN shot coordinate -> court feet (player page, plan §4).
//
// ESPN `summary.plays[].coordinate` is in feet, normalized to one basket for
// both teams and both halves: x runs 0-50 across the court with the rim at
// x = 25, and y is measured from the rim (y = 0), negative toward the
// baseline (min seen -5) and up to ~83 for back-court heaves. Values are
// integers. Audit: scripts/audit-shot-coordinates.mjs,
// docs/player-page-shot-coordinates.md.
//
// Output frame: x 0-50, y 0 at the baseline, basket at (25, 5.25), y up to 94
// (the far baseline). Cropping for the half-court chart is the renderer's job.

/** Basket centre in court feet. */
export const BASKET = Object.freeze({ x: 25, y: 5.25 });

/** Zone geometry (court feet): rim radius, corner-three depth, the lane. */
export const RIM_RADIUS_FT = 8;
export const CORNER3_MAX_Y = 14;
export const LANE = Object.freeze({ halfWidth: 8, maxY: 19 });

/** Added to ESPN y to get court y (ESPN's y origin is the rim). */
export const ESPN_Y_OFFSET = BASKET.y;

/** Valid court-feet bounds (inclusive). Full length so heaves stay valid. */
export const COURT_BOUNDS = Object.freeze({ minX: 0, maxX: 50, minY: 0, maxY: 94 });

/** Placeholder coordinates ESPN puts on non-shots (free throws, fouls, ...). */
export const ESPN_SENTINELS = Object.freeze([Object.freeze({ x: -214748340, y: -214748365 })]);

// Anything this far out is a placeholder even if ESPN changes the exact value.
const SENTINEL_ABS = 1e6;

/** True when the coordinate is missing, non-numeric or an ESPN placeholder. */
export function isSentinel(coordinate) {
  const x = coordinate?.x;
  const y = coordinate?.y;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return true;
  if (Math.abs(x) >= SENTINEL_ABS || Math.abs(y) >= SENTINEL_ABS) return true;
  return ESPN_SENTINELS.some((s) => s.x === x && s.y === y);
}

/**
 * ESPN coordinate -> `{ x, y }` in court feet, or null when it is a sentinel
 * or falls outside COURT_BOUNDS.
 */
export function toCourtFeet(coordinate) {
  if (isSentinel(coordinate)) return null;
  const x = coordinate.x;
  const y = coordinate.y + ESPN_Y_OFFSET;
  const b = COURT_BOUNDS;
  if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return null;
  return { x, y };
}

/** Straight-line distance in feet from the basket to a court-feet point. */
export function distanceFromBasket(point) {
  return Math.hypot(point.x - BASKET.x, point.y - BASKET.y);
}
