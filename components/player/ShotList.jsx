"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { clock as fmtClock, distance, isPlotted, pct, prefersReducedMotion, resultLabel, shortPeriod, shotWhen } from "./format";

/**
 * Every attempt as a button list: the keyboard and screen-reader path for the map.
 * Controlled: `selectedId` comes from the parent. Opens itself when a shot gets selected
 * and scrolls the row into view inside the list (not the page).
 * With `xfg` (playId → make probability) each row also shows the shot's chance.
 * @param {{ shots: object[], selectedId: string|null, onSelect: (playId) => void, xfg?: Record<string, number>|null }} props
 */
export default function ShotList({ shots = [], selectedId, onSelect, xfg = null }) {
  const [open, setOpen] = useState(false);
  const [prevSelected, setPrevSelected] = useState(selectedId);
  const listRef = useRef(null);

  // Open on a new selection (adjusting state during render, not in an effect).
  if (selectedId !== prevSelected) {
    setPrevSelected(selectedId);
    if (selectedId != null && !open) setOpen(true);
  }

  useEffect(() => {
    if (selectedId == null || !open) return;
    const ul = listRef.current;
    const row = ul?.querySelector(`[data-shot-id="${CSS.escape(String(selectedId))}"]`);
    if (!ul || !row) return;
    const top = row.offsetTop; // the list is `relative`, so this is measured from its top
    const bottom = top + row.offsetHeight;
    if (top >= ul.scrollTop && bottom <= ul.scrollTop + ul.clientHeight) return;
    const target = Math.max(0, top - (ul.clientHeight - row.offsetHeight) / 2);
    ul.scrollTo({ top: target, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [selectedId, open]);

  if (!shots?.length) return null;

  return (
    <details className="group mt-2.5" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg text-sm font-bold text-brand-ink focus-visible:outline-3 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        רשימת הזריקות ({shots.length})
        <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <ul ref={listRef} className="relative m-0 max-h-80 list-none overflow-y-auto overscroll-contain p-0">
        {shots.map((s) => {
          const selected = s.playId === selectedId;
          const where = [s.typeLabel, distance(s), isPlotted(s) ? "" : "מחוץ למפה"].filter(Boolean).join(" · ");
          const chance = typeof xfg?.[s.playId] === "number" ? pct(xfg[s.playId]) : null;
          return (
            <li key={s.playId}>
              <button
                type="button"
                data-shot-id={s.playId}
                aria-pressed={selected}
                aria-label={`${resultLabel(s)}${s.made && s.value ? ` (${s.value})` : ""} · ${where}, ${shotWhen(s)}${chance ? `, סיכוי קליעה ${chance}` : ""}`}
                onClick={() => onSelect?.(s.playId)}
                className={`grid min-h-[46px] w-full ${xfg ? "grid-cols-[52px_1fr_40px_auto]" : "grid-cols-[52px_1fr_auto]"} items-center gap-2 border-t px-1 text-start text-[13.5px] focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-brand aria-pressed:bg-brand/12`}
              >
                <span className="text-xs text-faint tabular-nums">
                  {shortPeriod(s.period)} {s.clock || fmtClock(s.clockSec)}
                </span>
                <span className="min-w-0 truncate">{where}</span>
                {xfg && (
                  <span className="text-end text-xs font-semibold text-faint tabular-nums" dir="ltr">
                    {chance ?? ""}
                  </span>
                )}
                {s.made ? (
                  <span className="inline-flex items-center gap-0.5 font-extrabold text-good tabular-nums">
                    <Check size={15} strokeWidth={3} aria-hidden="true" />
                    {s.value}
                  </span>
                ) : (
                  <span className="inline-flex items-center font-extrabold text-bad">
                    <X size={15} strokeWidth={3} aria-hidden="true" />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
