"use client";

import { useId } from "react";
import {
  COURT_THEME,
  MAP_CROP_FT,
  cssColor,
  isPlotted,
  normalizeZones,
  pct,
  shotLine,
  shotWhen,
} from "./format";

// Court in feet × 10, baseline at the top (y = 0) and the basket at (250, 52.5).
// Court y is already measured from the baseline, so it maps straight to SVG y.
const W = 500;
const H = MAP_CROP_FT * 10;
const CORNER_Y = 142; // where the 3-point arc meets the corner lines
const ARC = `M30 0 L30 ${CORNER_Y} A237.5 237.5 0 0 0 470 ${CORNER_Y} L470 0`;

const TONE_FILL = { hot: "var(--zone-hot)", avg: "var(--zone-avg)", cold: "var(--zone-cold)" };
const TONE_BAR = { hot: "shadow-[inset_0_-3px_0_var(--zone-hot)]", avg: "shadow-[inset_0_-3px_0_var(--zone-avg)]", cold: "shadow-[inset_0_-3px_0_var(--zone-cold)]" };

const zoneFill = (z) => (z.att ? TONE_FILL[z.tone] : "var(--court-empty)");
const zoneOpacity = (z) => (z.att ? Math.min(0.95, 0.45 + z.att * 0.08) : 1);

function Message({ children }) {
  return (
    <div className="grid aspect-[508/358] w-full place-items-center rounded-xl bg-(--court) p-6 text-center text-sm font-semibold text-subtle">
      {children}
    </div>
  );
}

function CourtLines({ paint }) {
  return (
    <g fill="none" stroke="var(--court-line)" strokeWidth="2">
      <rect x="0" y="0" width={W} height={H} />
      <rect x="170" y="0" width="160" height="190" fill={paint ? "var(--court-paint)" : "none"} />
      <path d="M190 190 A60 60 0 0 0 310 190" />
      <path d="M190 190 A60 60 0 0 1 310 190" strokeDasharray="8 8" />
      <path d="M210 52.5 A40 40 0 0 0 290 52.5" />
      <line x1="220" y1="40" x2="280" y2="40" strokeWidth="3" />
      <circle cx="250" cy="52.5" r="7.5" stroke="var(--brand)" strokeWidth="2.5" />
      <path d={ARC} />
    </g>
  );
}

function ZoneLabel({ x, y, zone, prefix = "", small = false }) {
  return (
    <g transform={`translate(${x} ${y})`} textAnchor="middle" className="pointer-events-none">
      <text y="-4" fontSize={small ? 20 : 26} fontWeight="900" fill="var(--ink)">
        {zone.att ? pct(zone.pct) : "—"}
      </text>
      <text y={small ? 14 : 16} fontSize="14" fontWeight="600" fill="var(--subtle)">
        {`${prefix}${zone.made}/${zone.att}`}
      </text>
    </g>
  );
}

function ZoneFills({ zones, clipId }) {
  const z = Object.fromEntries(zones.map((x) => [x.key, x]));
  return (
    <>
      <clipPath id={clipId}>
        <rect x="0" y="0" width={W} height={H} />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width={W} height={H} fill={zoneFill(z.ab3)} fillOpacity={zoneOpacity(z.ab3)} />
        <rect x="0" y="0" width="30" height={CORNER_Y} fill={zoneFill(z.corner3)} fillOpacity={zoneOpacity(z.corner3)} />
        <rect x="470" y="0" width="30" height={CORNER_Y} fill={zoneFill(z.corner3)} fillOpacity={zoneOpacity(z.corner3)} />
        <path d={`${ARC} Z`} fill="var(--court)" />
        <path d={`${ARC} Z`} fill={zoneFill(z.mid)} fillOpacity={zoneOpacity(z.mid)} />
        <circle cx="250" cy="52.5" r="80" fill="var(--court)" />
        <circle cx="250" cy="52.5" r="80" fill={zoneFill(z.rim)} fillOpacity={zoneOpacity(z.rim)} />
      </g>
    </>
  );
}

function ZoneLabels({ zones }) {
  const z = Object.fromEntries(zones.map((x) => [x.key, x]));
  return (
    <>
      <ZoneLabel x={250} y={112} zone={z.rim} />
      <ZoneLabel x={250} y={228} zone={z.mid} />
      <ZoneLabel x={250} y={H - 40} zone={z.ab3} />
      <ZoneLabel x={82} y={122} zone={z.corner3} prefix="פינות " small />
    </>
  );
}

function ShotMarker({ shot, selected, onSelect }) {
  const x = (shot.location.x * 10).toFixed(1);
  const y = (shot.location.y * 10).toFixed(1);
  const select = () => onSelect?.(shot.playId);
  return (
    <g
      transform={`translate(${x} ${y})`}
      role="button"
      tabIndex={0}
      aria-label={`${shotLine(shot)}, ${shotWhen(shot)}`}
      aria-pressed={selected}
      className="group cursor-pointer outline-none"
      onClick={select}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select();
        }
      }}
    >
      <circle r="18" fill="transparent" />
      <circle r="17" fill="none" stroke="var(--brand)" strokeWidth="3" className="opacity-0 group-focus-visible:opacity-100" />
      {shot.made ? (
        <circle r="8" fill="var(--good)" stroke="var(--court)" strokeWidth="1.5" />
      ) : (
        <path d="M-6.5 -6.5 L6.5 6.5 M6.5 -6.5 L-6.5 6.5" stroke="var(--bad)" strokeWidth="3.2" strokeLinecap="round" />
      )}
    </g>
  );
}

// Drawn last (after every marker) so the selected shot sits on top without changing tab order.
function SelectedHalo({ shot, teamColor }) {
  const x = (shot.location.x * 10).toFixed(1);
  const y = (shot.location.y * 10).toFixed(1);
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true" className="pointer-events-none">
      <circle r="15" fill={teamColor || "var(--brand)"} fillOpacity="0.22" stroke="var(--ink)" strokeWidth="2.5" />
      {shot.made ? (
        <circle r="8" fill="var(--good)" stroke="var(--court)" strokeWidth="1.5" />
      ) : (
        <path d="M-6.5 -6.5 L6.5 6.5 M6.5 -6.5 L-6.5 6.5" stroke="var(--bad)" strokeWidth="3.2" strokeLinecap="round" />
      )}
    </g>
  );
}

function Legend({ mode }) {
  const swatch = "inline-block size-3 rounded-[3px]";
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
      {mode === "zones" ? (
        <>
          <span className="inline-flex items-center gap-1.5"><i className={`${swatch} bg-(--zone-hot)`} />מעל הליגה</span>
          <span className="inline-flex items-center gap-1.5"><i className={`${swatch} bg-(--zone-avg)`} />בממוצע</span>
          <span className="inline-flex items-center gap-1.5"><i className={`${swatch} bg-(--zone-cold)`} />מתחת</span>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true"><circle r="6" fill="var(--good)" /></svg>
            קליעה
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
              <path d="M-5 -5 L5 5 M5 -5 L-5 5" stroke="var(--bad)" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            החטאה
          </span>
        </>
      )}
    </div>
  );
}

function ModeToggle({ mode, onModeChange }) {
  const btn = (value, label) => (
    <button
      type="button"
      aria-pressed={mode === value}
      onClick={() => onModeChange?.(value)}
      className="h-11 rounded-lg px-3 text-[13px] font-bold text-subtle focus-visible:outline-3 focus-visible:outline-brand aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm"
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="תצוגת המפה" className="inline-grid grid-cols-2 rounded-[10px] bg-surface-2 p-[3px]">
      {btn("shots", "זריקות")}
      {btn("zones", "אזורים")}
    </div>
  );
}

function ZoneStrip({ zones }) {
  return (
    <div className="mt-2.5 grid grid-cols-4 gap-1.5">
      {zones.map((z) => (
        <div key={z.key} className={`grid rounded-[10px] bg-surface-2 px-1 py-2 text-center leading-tight ${z.tone ? TONE_BAR[z.tone] : ""}`}>
          <b className="text-[15px] tabular-nums">{z.made}/{z.att}</b>
          <small className="text-[11px] text-subtle">{z.label}</small>
          <small className="text-[11px] font-semibold text-faint tabular-nums">{z.att ? pct(z.pct) : "—"}</small>
        </div>
      ))}
    </div>
  );
}

/**
 * Shot map with a shots/zones toggle. Controlled: the parent owns `mode` and `selectedId`.
 * @param {{ shots: object[], zones: object[], mode: "shots"|"zones", onModeChange: (m) => void,
 *   selectedId: string|null, onSelect: (playId) => void, teamColor?: string,
 *   coverage?: { mismatch?: boolean }, line?: { fgm: number, fga: number } }} props
 */
export default function ShotChart({ shots = [], zones, mode = "shots", onModeChange, selectedId, onSelect, teamColor, coverage, line, leagueZones }) {
  const clipId = useId().replace(/:/g, "");
  const list = shots || [];
  const zoneData = normalizeZones(zones, leagueZones);
  const plotted = list.filter(isPlotted);
  const offMap = list.length - plotted.length;
  const selected = plotted.find((s) => s.playId === selectedId) || null;
  const color = cssColor(teamColor);

  const fgm = line?.fgm ?? list.filter((s) => s.made).length;
  const fga = line?.fga ?? list.length;

  // No attempts in the play-by-play: either he really didn't shoot, or the feed is missing them.
  if (!list.length) {
    const missing = (coverage?.fgaBox ?? 0) > 0;
    return (
      <div style={COURT_THEME}>
        <Message>{missing ? "מפת הזריקות אינה זמינה למשחק הזה" : "לא זרק מהשדה"}</Message>
        {missing && <p className="mt-2 text-xs text-faint">חלק מהזריקות לא מופיעות בנתוני המהלכים</p>}
      </div>
    );
  }

  return (
    <div style={COURT_THEME}>
      <div className="mb-2.5 flex items-center justify-between gap-2.5">
        <div className="text-[26px] leading-none font-black tabular-nums">
          {fgm}/{fga} <small className="text-[13px] font-semibold text-subtle">מהשדה · {pct(fga ? fgm / fga : null)}</small>
        </div>
        {plotted.length > 0 && <ModeToggle mode={mode} onModeChange={onModeChange} />}
      </div>

      {plotted.length === 0 ? (
        <Message>מפת הזריקות אינה זמינה למשחק הזה</Message>
      ) : (
        <>
          <svg
            dir="ltr"
            viewBox={`-4 -4 ${W + 8} ${H + 8}`}
            className="block h-auto w-full select-none"
            role="group"
            aria-label={mode === "zones" ? "מפת אזורי זריקה" : "מפת זריקות"}
          >
            <rect x="-4" y="-4" width={W + 8} height={H + 8} rx="6" fill="var(--court)" />
            {mode === "zones" && <ZoneFills zones={zoneData} clipId={clipId} />}
            <CourtLines paint={mode !== "zones"} />
            {mode === "zones" ? (
              <ZoneLabels zones={zoneData} />
            ) : (
              <>
                {plotted.map((s) => (
                  <ShotMarker key={s.playId} shot={s} selected={s.playId === selectedId} onSelect={onSelect} />
                ))}
                {selected && <SelectedHalo shot={selected} teamColor={color} />}
              </>
            )}
          </svg>
          <Legend mode={mode} />
        </>
      )}

      <ZoneStrip zones={zoneData} />

      {(offMap > 0 && plotted.length > 0) || coverage?.mismatch ? (
        <div className="mt-2 grid gap-0.5 text-xs text-faint">
          {offMap > 0 && plotted.length > 0 && (
            <p>{offMap === 1 ? "זריקה אחת מחוץ למפה, מופיעה ברשימה" : `${offMap} זריקות מחוץ למפה, מופיעות ברשימה`}</p>
          )}
          {coverage?.mismatch && <p>חלק מהזריקות לא מופיעות בנתוני המהלכים</p>}
        </div>
      ) : null}
    </div>
  );
}
