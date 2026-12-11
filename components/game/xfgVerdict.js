// One-sentence verdict for the recap's shot-quality card (docs/xfg-ui-plan.md §4.1).
// Team names are the plural Hebrew nicknames (nbaShortHe), so verbs are plural.

/** A gap below this many points reads as "as expected". */
export const VERDICT_EVEN = 1.5;

const pts = (n) => (Math.round(Math.abs(n) * 10) / 10).toFixed(1);
const side = (diff) => (Math.abs(diff) < VERDICT_EVEN ? "even" : diff > 0 ? "above" : "below");
const phrase = (diff) => (side(diff) === "above" ? `${pts(diff)} נק׳ מעל הצפוי` : `${pts(diff)} נק׳ מתחת לצפוי`);

/**
 * @param {{ name: string, diff: number }} away  diff = actual score − expected score
 * @param {{ name: string, diff: number }} home
 */
export function xfgVerdict(away, home) {
  const a = side(away.diff);
  const h = side(home.diff);
  if (a === "even" && h === "even") return "שתי הקבוצות קלעו כצפוי.";
  if (a === "even") return `${home.name} קלעו ${phrase(home.diff)}, ${away.name} קלעו כצפוי.`;
  if (h === "even") return `${away.name} קלעו ${phrase(away.diff)}, ${home.name} קלעו כצפוי.`;
  if (a === h) {
    const word = a === "above" ? "מעל ה" : "מתחת ל";
    return `שתי הקבוצות קלעו ${word}צפוי: ${away.name} ב־${pts(away.diff)} נק׳, ${home.name} ב־${pts(home.diff)}.`;
  }
  return `${away.name} קלעו ${phrase(away.diff)}, ${home.name} ${phrase(home.diff)}.`;
}
