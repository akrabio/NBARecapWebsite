// Shared formatting helpers and theme tokens for the player page components.
import { LEAGUE_ZONE_FG } from "@/lib/player/league";
import { periodLabel } from "@/lib/player/labels";

/** Plot only shots up to this many feet from the baseline (matches the payload's offMap rule). */
export const MAP_CROP_FT = 35;

/** A zone is "hot"/"cold" when it is at least this far (fraction) from the league FG%. */
export const ZONE_DELTA = 0.05;

export const ZONE_ORDER = ["rim", "mid", "corner3", "ab3"];
export const ZONE_LABELS = Object.freeze({
  rim: "ליד הסל",
  mid: "חצי מרחק",
  corner3: "שלשה מהפינה",
  ab3: "שלשה מעל הקשת",
});

// Court and zone colors aren't site-wide tokens, so they live on the component root.
// light-dark() follows the color-scheme that globals.css sets per theme.
export const COURT_THEME = Object.freeze({
  "--court": "light-dark(#f3ece1, #1a1f29)",
  "--court-line": "light-dark(#8c7b66, #5b6577)",
  "--court-paint": "light-dark(#ebdfcd, #212836)",
  "--court-empty": "light-dark(#e8e1d6, #1f2430)",
  "--zone-hot": "light-dark(#e0592a, #ff7a3d)",
  "--zone-avg": "light-dark(#d9b25c, #c9a24e)",
  "--zone-cold": "light-dark(#5b8fc9, #4f86c6)",
  // Shot quality (lib/xfg/player.js bins): one violet hue (used nowhere else on
  // the page) in ordinal lightness steps, good = most prominent in both themes.
  // Checked with the dataviz ordinal validator against both courts.
  "--q-good": "light-dark(#48198a, #dbceff)",
  "--q-ok": "light-dark(#7447c8, #a689f1)",
  "--q-poor": "light-dark(#9e87e0, #6f57ab)",
});

/** Shot-quality bins: one label for a shot, a plural for the strip, and the map color. */
export const QUALITY = Object.freeze({
  good: { one: "טובה", many: "טובות", color: "var(--q-good)" },
  ok: { one: "סבירה", many: "סבירות", color: "var(--q-ok)" },
  poor: { one: "חלשה", many: "חלשות", color: "var(--q-poor)" },
});

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** 0.523 → "52%"; null → "—". */
export function pct(v, digits = 0) {
  return isNum(v) ? `${(v * 100).toFixed(digits)}%` : "—";
}

/** One decimal, "—" for null. */
export function fmt1(v) {
  return isNum(v) ? (Math.round(v * 10) / 10).toFixed(1) : "—";
}

/** +5 / -3 / 0. */
export function signed(n) {
  if (!isNum(n)) return "—";
  return n > 0 ? `+${n}` : String(n);
}

/** Seconds → "M:SS". */
export function clock(sec) {
  if (!isNum(sec) || sec < 0) return "";
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Compact period label for tight rows: "ר1"…"ר4", "הא׳", "הא׳2". */
export function shortPeriod(n) {
  if (!Number.isInteger(n) || n < 1) return "";
  if (n <= 4) return `ר${n}`;
  return n === 5 ? "הא׳" : `הא׳${n - 4}`;
}

/** "רבע 2 · 7:55". */
export function shotWhen(shot) {
  return [periodLabel(shot.period), shot.clock].filter(Boolean).join(" · ");
}

/** "6 רגל" or "" when unknown. */
export function distance(shot) {
  return isNum(shot.distanceFt) ? `${Math.round(shot.distanceFt)} רגל` : "";
}

export const resultLabel = (shot) => (shot.made ? "קליעה" : "החטאה");

/** True when the shot has a position on the cropped map. */
export function isPlotted(shot) {
  const loc = shot?.location;
  return !shot?.offMap && !!loc && isNum(loc.x) && isNum(loc.y) && loc.y <= MAP_CROP_FT;
}

/** `{ id, name }`, a bare string or null → display name or "". */
export function personName(p) {
  if (!p) return "";
  if (typeof p === "string") return p;
  return p.name || p.shortName || "";
}

/** One-line spoken/visible summary: "קליעה · לייאפ · 6 רגל". */
export function shotLine(shot) {
  return [resultLabel(shot), shot.typeLabel, distance(shot)].filter(Boolean).join(" · ");
}

/** hot | avg | cold | null (no attempts) against the league FG% for the zone. */
export function zoneTone(key, made, att, leagueZones = LEAGUE_ZONE_FG) {
  if (!att) return null;
  const league = (leagueZones || LEAGUE_ZONE_FG)[key];
  if (!isNum(league)) return "avg";
  const diff = made / att - league;
  if (diff >= ZONE_DELTA) return "hot";
  if (diff <= -ZONE_DELTA) return "cold";
  return "avg";
}

/** Zones in fixed order with defaults for missing keys; tones against `leagueZones` (FG% by zone). */
export function normalizeZones(zones, leagueZones = LEAGUE_ZONE_FG) {
  const byKey = Object.fromEntries((zones || []).map((z) => [z.key, z]));
  return ZONE_ORDER.map((key) => {
    const made = byKey[key]?.made ?? 0;
    const att = byKey[key]?.att ?? 0;
    return { key, label: ZONE_LABELS[key], made, att, pct: att ? made / att : null, tone: zoneTone(key, made, att, leagueZones) };
  });
}

/** ESPN colors come without "#". Returns null for anything unusable. */
export function cssColor(c) {
  if (typeof c !== "string" || !c) return null;
  if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c)) return `#${c}`;
  return c;
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
