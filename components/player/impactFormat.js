export function signed(value, decimals = 0) {
  const digits = Math.abs(value).toFixed(decimals);
  if (Number(digits) === 0) return "0";
  return (value > 0 ? "+" : "−") + digits;
}

// Frozen v2, 2025–26 regular-season appearances. Classify before rounding.
const bounds = [-5.528482353981896, -1.7018055921871003, 1.479233713898831, 6.557835840523007];
export const bands = ["חלש", "מתחת לממוצע", "ממוצע", "טוב", "מצוין"];
export const bandIndex = (score) => bounds.filter((cut) => score >= cut).length;
export const scalePosition = (score) => Math.max(0, Math.min(100, 50 + score * 5));
export const scaleStops = [0, ...bounds.map(scalePosition), 100];

export function exceptionalRows(rows) {
  const rated = rows.filter((p) => Number.isFinite(p.score) && p.minutes > 0);
  const high = rated.filter((p) => bandIndex(p.score) === 4).sort((a, b) => b.score - a.score);
  const low = rated.filter((p) => bandIndex(p.score) === 0).sort((a, b) => a.score - b.score);
  return { high: high.slice(0, 2), low: low.slice(0, 2) };
}
