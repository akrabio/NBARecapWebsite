import { distance, isPlotted, personName, resultLabel, shotWhen } from "./format";

/**
 * The selected shot: result, type, period and clock, distance, assister or blocker.
 * Always renders its live region so screen readers announce selection changes.
 * @param {{ shot: object|null }} props
 */
export default function ShotDetail({ shot }) {
  const assister = personName(shot?.assister);
  const blocker = personName(shot?.blocker);
  const meta = shot
    ? [
        shotWhen(shot),
        distance(shot),
        shot.heave ? "זריקה מרחוק בסיום רבע" : "",
        isPlotted(shot) ? "" : "מחוץ למפה",
        shot.made && assister ? `מסירה: ${assister}` : "",
        !shot.made && blocker ? `נחסם ע״י ${blocker}` : "",
      ].filter(Boolean)
    : [];

  return (
    <div aria-live="polite">
      {shot && (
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
