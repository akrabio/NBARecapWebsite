import { periodLabel } from "@/lib/player/labels";
import { cssColor, shortPeriod, signed } from "./format";

const REG_PERIODS = 4;
const REG_SEC = 12 * 60;
const OT_SEC = 5 * 60;

const periodStart = (n) => (n <= REG_PERIODS ? (n - 1) * REG_SEC : REG_PERIODS * REG_SEC + (n - REG_PERIODS - 1) * OT_SEC);
const gameLength = (n) => periodStart(n + 1);

// Narrow segments (overtimes) get short labels so they don't collide.
function dividerLabel(n, total) {
  if (n <= REG_PERIODS) return total > REG_PERIODS ? shortPeriod(n) : periodLabel(n);
  return total === REG_PERIODS + 1 ? "הארכה" : shortPeriod(n);
}

function StintBar({ stints, nPeriods }) {
  const total = gameLength(nPeriods);
  const at = (sec) => `${(Math.max(0, Math.min(total, sec)) / total) * 100}%`;
  const minutes = Math.round(stints.reduce((t, s) => t + Math.max(0, s.endSec - s.startSec), 0) / 60);
  const summary = `${minutes} דקות ב־${stints.length} קטעים על המגרש`;

  return (
    <>
      <div className="relative mt-2 mb-1 h-[54px]" role="img" aria-label={summary}>
        <div className="absolute inset-x-0 top-2.5 bottom-7 rounded-lg bg-surface-2" />
        {Array.from({ length: nPeriods }, (_, i) => (
          <div
            key={i}
            className="absolute top-0 bottom-[18px] border-s border-dashed border-line"
            style={{ insetInlineStart: at(periodStart(i + 1)) }}
          >
            <span className="absolute -bottom-[18px] start-1 text-[11px] whitespace-nowrap text-faint">
              {dividerLabel(i + 1, nPeriods)}
            </span>
          </div>
        ))}
        {stints.map((s, i) => {
          const len = Math.max(0, s.endSec - s.startSec);
          const pm = s.plusMinus;
          const tone = pm > 0 ? "bg-good" : pm < 0 ? "bg-bad" : "bg-faint";
          return (
            <div
              key={i}
              title={`${signed(pm)} · ${Math.round(len / 60)} דק׳`}
              className={`absolute top-1.5 bottom-6 grid place-items-center overflow-hidden rounded-[7px] text-xs font-extrabold text-surface tabular-nums ${tone}`}
              style={{ insetInlineStart: at(s.startSec), width: `${(len / total) * 100}%` }}
            >
              {/* Hide labels that wouldn't fit (under ~4 minutes of a 48-minute bar). */}
              {len / total >= 0.07 ? <span dir="ltr">{signed(pm)}</span> : null}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-faint">{summary} · מחושב מחילופי השחקנים ב־play-by-play</p>
    </>
  );
}

function SubHeading({ children }) {
  return <h3 className="text-[13px] font-bold text-subtle">{children}</h3>;
}

// One bar per period: its height is the team's points, and the player's points
// fill it from the bottom in the team color, so his share reads at a glance.
function PeriodBars({ periods, color, playerName, teamName }) {
  const max = Math.max(1, ...periods.map((p) => Math.max(p.teamPts ?? 0, p.pts ?? 0)));
  const swatch = "inline-block size-3 rounded-[3px]";
  const BAR_PX = 80;
  return (
    <>
      <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))` }}>
        {periods.map((p) => {
          const label = p.label || periodLabel(p.period);
          const pts = p.pts ?? 0;
          const team = Math.max(p.teamPts ?? 0, pts);
          const teamH = (team / max) * BAR_PX;
          const playerH = team > 0 ? (pts / team) * teamH : 0;
          return (
            <div key={p.period} className="grid justify-items-center gap-1">
              <div className="flex w-full items-end justify-center" style={{ height: BAR_PX }} aria-hidden="true">
                <div
                  className="relative w-7 overflow-hidden rounded-t-[6px] rounded-b-[2px] bg-faint/30"
                  style={{ height: Math.max(teamH, 3) }}
                >
                  <i className="absolute inset-x-0 bottom-0" style={{ height: playerH, background: color }} />
                </div>
              </div>
              <b className="tabular-nums" aria-label={`${label}: ${pts} מתוך ${p.teamPts ?? "—"} נקודות הקבוצה`}>
                {pts}
                <span className="font-medium text-faint">/{p.teamPts ?? "—"}</span>
              </b>
              <small className="text-[11.5px] text-faint">{periods.length > REG_PERIODS + 1 && p.period > REG_PERIODS ? shortPeriod(p.period) : label}</small>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
        <span className="inline-flex items-center gap-1.5"><i className={swatch} style={{ background: color }} />{playerName || "השחקן"}</span>
        <span className="inline-flex items-center gap-1.5"><i className={`${swatch} bg-faint/30`} />{`שאר ${teamName || "הקבוצה"}`}</span>
      </div>
    </>
  );
}

/**
 * On-court stints (hidden when `stints` is null) and points per period against the team.
 * @param {{ stints: { startSec, endSec, plusMinus }[]|null, periods: { period, label, pts, teamPts }[],
 *   teamColor?: string, playerName?: string, teamName?: string }} props
 */
export default function MinutesTimeline({ stints, periods = [], teamColor, playerName, teamName }) {
  const list = periods || [];
  const lastStint = stints?.length ? Math.max(...stints.map((s) => s.endSec)) : 0;
  let nPeriods = Math.max(REG_PERIODS, ...list.map((p) => p.period || 0));
  while (gameLength(nPeriods) < lastStint) nPeriods++;
  const color = cssColor(teamColor) || "var(--brand)";

  return (
    <div>
      {stints?.length ? (
        <div className="mb-5">
          <SubHeading>על המגרש</SubHeading>
          <StintBar stints={stints} nPeriods={nPeriods} />
        </div>
      ) : null}
      {list.length > 0 && (
        <div>
          <SubHeading>נקודות לפי רבע</SubHeading>
          <PeriodBars periods={list} color={color} playerName={playerName} teamName={teamName} />
        </div>
      )}
    </div>
  );
}
