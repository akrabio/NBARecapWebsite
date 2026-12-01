// Hebrew labels for the player page. Pure, browser-safe.
import { hePeriodLabel } from "@/lib/replay/display";

export const SHOT_LABELS = Object.freeze({
  layup: "לייאפ",
  dunk: "הטבעה",
  floater: "פלואטר",
  hook: "הוק",
  jumper: "זריקה מהקפצה",
  three: "שלשה",
  two: "זריקה",
  freeThrow: "עונשין",
});

// Checked in order against ESPN play.type.text. Surveyed from the replay fixtures:
// "Driving Floating Jump Shot", "Floating Jump Shot", "Driving Floating Bank Jump Shot";
// "Dunk Shot", "Alley Oop Dunk Shot", "Tip Dunk Shot", "Putback Dunk Shot" …;
// "Hook Shot", "Turnaround Hook Shot", "Hook Driving Bank", "Hook Turnaround Bank" …;
// "Layup Shot", "Driving Finger Roll Layup", "Layup Shot Putback", "Tip Shot",
// "Layup Driving Reverse", "Alley Oop Layup Shot" …;
// "Jump Shot", "Pullup Jump Shot", "Step Back Jump Shot", "Fade Away Jump Shot",
// "Turnaround Fadeaway Bank Jump Shot", "Jump Shot Bank" …
const RULES = [
  [/free throw/i, "freeThrow"],
  [/dunk/i, "dunk"],
  [/float/i, "floater"],
  [/hook/i, "hook"],
  [/layup|finger roll|tip shot/i, "layup"],
  [/jump shot|fade ?away|pull ?up|step ?back/i, "jumper"],
];

/**
 * Hebrew label for a shot from ESPN `play.type.text`.
 * Any 3-point attempt is "שלשה" (including "Heave Jump Shot"); unknown 2-point types are "זריקה".
 * @param {string|null|undefined} typeText  e.g. "Driving Layup Shot"
 * @param {number} value  points the attempt was worth (1, 2 or 3) — not `scoreValue`, which is 0 on a miss
 * @returns {string}
 */
export function shotTypeLabel(typeText, value) {
  const text = String(typeText ?? "");
  if (value === 3) return SHOT_LABELS.three;
  const rule = RULES.find(([re]) => re.test(text));
  if (rule) return SHOT_LABELS[rule[1]];
  return value === 1 ? SHOT_LABELS.freeThrow : SHOT_LABELS.two;
}

/**
 * "רבע 1"…"רבע 4", then "הארכה", "הארכה 2", … (shared with the replay UI). Null when unknown.
 * @param {number} n  1-based period number
 * @returns {string|null}
 */
export function periodLabel(n) {
  return hePeriodLabel(n);
}
