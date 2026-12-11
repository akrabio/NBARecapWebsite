"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { binOf } from "@/lib/xfg/player";
import {
  COURT_THEME,
  MAP_CROP_FT,
  QUALITY,
  cssColor,
  isPlotted,
  normalizeZones,
  pct,
  resultLabel,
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

/** Made: filled circle; missed: ✕. `color` overrides green/red (the difficulty view). */
function MarkerShape({ made, color }) {
  return made ? (
    <circle r="8" fill={color || "var(--good)"} stroke="var(--court)" strokeWidth="1.5" />
  ) : (
    <path d="M-6.5 -6.5 L6.5 6.5 M6.5 -6.5 L-6.5 6.5" stroke={color || "var(--bad)"} strokeWidth="3.2" strokeLinecap="round" />
  );
}

function ShotMarker({ shot, selected, onSelect, color }) {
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
      data-shot=""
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
      <MarkerShape made={shot.made} color={color} />
    </g>
  );
}

// Drawn last (after every marker) so the selected shot sits on top without changing tab order.
function SelectedHalo({ shot, teamColor, color }) {
  const x = (shot.location.x * 10).toFixed(1);
  const y = (shot.location.y * 10).toFixed(1);
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true" className="pointer-events-none">
      <circle r="15" fill={teamColor || "var(--brand)"} fillOpacity="0.22" stroke="var(--ink)" strokeWidth="2.5" />
      <MarkerShape made={shot.made} color={color} />
    </g>
  );
}

function Legend({ mode }) {
  const swatch = "inline-block size-3 rounded-[3px]";
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
      {mode === "quality" ? (
        <>
          {Object.entries(QUALITY).map(([key, d]) => (
            <span key={key} className="inline-flex items-center gap-1.5"><i className={swatch} style={{ background: d.color }} />{d.one}</span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true"><circle r="6" fill="var(--subtle)" /></svg>
            קליעה
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
              <path d="M-5 -5 L5 5 M5 -5 L-5 5" stroke="var(--subtle)" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            החטאה
          </span>
        </>
      ) : mode === "zones" ? (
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

const MODES = [["shots", "זריקות"], ["quality", "איכות"], ["zones", "אזורים"]];

function ModeToggle({ mode, onModeChange, withQuality }) {
  const btn = (value, label) => (
    <button
      key={value}
      type="button"
      aria-pressed={mode === value}
      onClick={() => onModeChange?.(value)}
      className="h-11 rounded-lg px-2.5 text-[13px] font-bold text-subtle focus-visible:outline-3 focus-visible:outline-brand aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm"
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="תצוגת המפה" className="ms-auto inline-grid grid-flow-col rounded-[10px] bg-surface-2 p-[3px]">
      {MODES.filter(([value]) => value !== "quality" || withQuality).map(([value, label]) => btn(value, label))}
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

const POP_GAP = 16; // marker center to bubble edge
const POP_PAD = 4; // bubble to court edge

/**
 * The selected shot's bubble, anchored to its marker: above it, or below when
 * there's no room (shots near the basket sit at the top). Clamped inside the
 * court; the tail follows the marker. Positioned in px from the wrapper, which
 * has the SVG's aspect ratio.
 */
function ShotPopover({ shot, xfg, wrapRef }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const el = ref.current;
    if (!wrap || !el) return undefined;
    const place = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      const px = ((shot.location.x * 10 + 4) / (W + 8)) * w;
      const py = ((shot.location.y * 10 + 4) / (H + 8)) * h;
      const bw = el.offsetWidth;
      const bh = el.offsetHeight;
      const below = py - POP_GAP - bh < 0;
      const left = Math.max(POP_PAD, Math.min(w - bw - POP_PAD, px - bw / 2));
      setPos({ left, top: below ? py + POP_GAP : py - POP_GAP - bh, below, tail: Math.max(14, Math.min(bw - 14, px - left)) });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [shot, xfg, wrapRef]);

  const q = typeof xfg === "number" ? QUALITY[binOf(xfg, shot.value)] : null;
  const xpts = q ? xfg * (shot.value === 3 ? 3 : 2) : null;
  const dist = typeof shot.distanceFt === "number" ? Math.round(shot.distanceFt) : null;
  const fact = (value, label) => (
    <div className="grid leading-tight">
      <b className="text-[19px] font-bold tabular-nums" dir="ltr">{value}</b>
      <small className="text-xs text-subtle">{label}</small>
    </div>
  );
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`pointer-events-none absolute z-[2] w-max max-w-[min(260px,calc(100%-8px))] rounded-xl border bg-surface px-3 py-2.5 text-[13.5px] leading-snug shadow-float ${pos ? "animate-pop-in" : "invisible"}`}
      style={pos ? { left: pos.left, top: pos.top, transformOrigin: `${pos.tail}px ${pos.below ? "0" : "100%"}` } : { left: 0, top: 0 }}
    >
      <div>
        <b className={shot.made ? "text-good" : "text-bad"}>
          {resultLabel(shot)}
          {shot.made && shot.value ? ` (${shot.value})` : ""}
        </b>
        {shot.typeLabel && <b> · {shot.typeLabel}</b>}
      </div>
      {(dist !== null || q) && (
        <div className="mt-1.5 flex gap-3.5">
          {dist !== null && fact(dist, "רגל")}
          {q && fact(pct(xfg), "סיכוי")}
          {q && fact(xpts.toFixed(2), "נק׳ צפויות")}
        </div>
      )}
      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-faint">
        {q && (
          <>
            <i className="inline-block size-2.5 rounded-[3px]" style={{ background: q.color }} aria-hidden="true" />
            <span className="font-semibold text-subtle">זריקה {q.one}</span>
            <span aria-hidden="true">·</span>
          </>
        )}
        {shotWhen(shot)}
      </div>
      {/* Tail. Physical left/border sides: it's placed in the LTR court's coordinates. */}
      {pos && (
        <span
          className={`absolute size-2.5 -translate-x-1/2 rotate-45 border-line bg-surface ${pos.below ? "-top-[6px] border-t border-l" : "-bottom-[6px] border-r border-b"}`}
          style={{ left: pos.tail }}
        />
      )}
    </div>
  );
}

/**
 * Shot map with shots / quality / zones views. Controlled: the parent owns
 * `mode` and `selectedId`. The quality view and the bubble's make chance
 * need `xfg` (playId → make probability; null hides them).
 * @param {{ shots: object[], zones: object[], mode: "shots"|"quality"|"zones", onModeChange: (m) => void,
 *   selectedId: string|null, onSelect: (playId) => void, onClear?: () => void, teamColor?: string,
 *   coverage?: { mismatch?: boolean }, line?: { fgm: number, fga: number }, xfg?: Record<string, number>|null }} props
 */
export default function ShotChart({ shots = [], zones, mode = "shots", onModeChange, selectedId, onSelect, onClear, teamColor, coverage, line, leagueZones, xfg = null }) {
  const clipId = useId().replace(/:/g, "");
  const wrapRef = useRef(null);
  const view = mode === "quality" && !xfg ? "shots" : mode;
  const shade = (s) => (view === "quality" && typeof xfg?.[s.playId] === "number" ? QUALITY[binOf(xfg[s.playId], s.value)].color : null);

  // Esc closes the bubble.
  useEffect(() => {
    if (!selectedId) return undefined;
    const onKey = (e) => e.key === "Escape" && onClear?.();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedId, onClear]);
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
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2">
        <div className="text-[26px] leading-none font-black tabular-nums">
          {fgm}/{fga} <small className="text-[13px] font-semibold text-subtle">מהשדה · {pct(fga ? fgm / fga : null)}</small>
        </div>
        {plotted.length > 0 && <ModeToggle mode={view} onModeChange={onModeChange} withQuality={Boolean(xfg)} />}
      </div>

      {plotted.length === 0 ? (
        <Message>מפת הזריקות אינה זמינה למשחק הזה</Message>
      ) : (
        <>
          {/* A tap on empty court (not a marker) closes the bubble. */}
          <div ref={wrapRef} className="relative">
          <svg
            dir="ltr"
            viewBox={`-4 -4 ${W + 8} ${H + 8}`}
            className="block h-auto w-full select-none"
            role="group"
            aria-label={view === "zones" ? "מפת אזורי זריקה" : view === "quality" ? "מפת זריקות לפי איכות" : "מפת זריקות"}
            onClick={(e) => selected && !e.target.closest("[data-shot]") && onClear?.()}
          >
            <rect x="-4" y="-4" width={W + 8} height={H + 8} rx="6" fill="var(--court)" />
            {view === "zones" && <ZoneFills zones={zoneData} clipId={clipId} />}
            <CourtLines paint={view !== "zones"} />
            {view === "zones" ? (
              <ZoneLabels zones={zoneData} />
            ) : (
              <>
                {plotted.map((s) => (
                  <ShotMarker key={s.playId} shot={s} selected={s.playId === selectedId} onSelect={onSelect} color={shade(s)} />
                ))}
                {selected && <SelectedHalo shot={selected} teamColor={color} color={shade(selected)} />}
              </>
            )}
          </svg>
          {selected && view !== "zones" && <ShotPopover key={selected.playId} shot={selected} xfg={xfg?.[selected.playId]} wrapRef={wrapRef} />}
          </div>
          <Legend mode={view} />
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
