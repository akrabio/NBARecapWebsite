import { binOf } from "@/lib/xfg/player";
import { QUALITY, distance, isPlotted, pct, personName, resultLabel, shotLine, shotWhen } from "./format";

/**
 * The selected shot. A shot on the map gets its bubble there (ShotChart), so
 * the box here shows only for one that isn't plotted (picked from the list).
 * The live region always announces the selection for screen readers.
 * @param {{ shot: object|null, xfg?: number|null }} props  xfg: the shot's make probability
 */
export default function ShotDetail({ shot, xfg = null }) {
  const assister = personName(shot?.assister);
  const blocker = personName(shot?.blocker);
  const chance = typeof xfg === "number" ? `סיכוי ${pct(xfg)} · זריקה ${QUALITY[binOf(xfg, shot?.value)].one}` : "";
  const meta = shot
    ? [
        shotWhen(shot),
        distance(shot),
        chance,
        shot.heave ? "זריקה מרחוק בסיום רבע" : "",
        isPlotted(shot) ? "" : "מחוץ למפה",
        shot.made && assister ? `מסירה: ${assister}` : "",
        !shot.made && blocker ? `נחסם ע״י ${blocker}` : "",
      ].filter(Boolean)
    : [];
  const boxed = shot && !isPlotted(shot);

  return (
    <div aria-live="polite">
      {shot && !boxed && <span className="sr-only">{[shotLine(shot), chance, shotWhen(shot)].filter(Boolean).join(", ")}</span>}
      {boxed && (
        <div className="mt-2.5 flex items-center justify-between gap-2.5 rounded-xl bg-surface-2 px-3 py-2.5 text-[13.5px]">
          <div className="min-w-0">
            <b className={shot.made ? "text-good" : "text-bad"}>{resultLabel(shot)}</b>
            {shot.typeLabel && <b> · {shot.typeLabel}</b>}
            {meta.length > 0 && <small className="block text-xs text-subtle">{meta.join(" · ")}</small>}
          </div>
          {/* Phase 3: jump to this shot in the replay (plan section 8).
          <Link href={replayHref(shot)} className="...">▶ בשחזור</Link> */}
        </div>
      )}
    </div>
  );
}
