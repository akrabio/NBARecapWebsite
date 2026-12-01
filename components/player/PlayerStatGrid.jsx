import { fmt1, pct, signed } from "./format";
import { seasonView } from "./PlayerLine";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const ratio = (made, att) => (isNum(made) && att > 0 ? made / att : null);
const show = (v) => (isNum(v) ? v : "—");

function Cell({ value, label, children, className = "" }) {
  return (
    <div className="grid justify-items-center bg-surface px-2 py-2.5 text-center leading-[1.15]">
      <b className={`text-xl font-extrabold tabular-nums ${className}`} dir="ltr">{value}</b>
      <small className="mt-0.5 text-[11.5px] text-faint">{label}</small>
      {children}
    </div>
  );
}

/**
 * The season line under a cell: shimmer while loading, "עונה …" once loaded,
 * an empty reserved line when this stat has no season value (so the row
 * heights stay even), nothing when the comparison is hidden.
 * `better`: "higher" | "lower" | null (no coloring).
 */
function SeasonNote({ view, game, avg, format, better = "higher" }) {
  const box = "mt-0.5 h-[13px] text-[11px] leading-[13px]";
  if (view === "hidden") return null;
  if (view === "loading") return <span className={`${box} w-14 rounded animate-shimmer`} aria-hidden="true" />;
  if (!isNum(avg)) return <span className={box} aria-hidden="true" />;
  let tone = "text-faint";
  if (better && isNum(game) && game !== avg) {
    const up = game > avg;
    tone = up === (better === "higher") ? "text-good" : "text-bad";
  }
  return <em className={`${box} font-bold not-italic tabular-nums ${tone}`}>עונה {format(avg)}</em>;
}

const pctText = (v) => `${Math.round(v)}%`;
const avgText = (v) => fmt1(v);

/**
 * 3 × 3 grid of the full box line. Each cell adds the season average once it
 * loads (its line is reserved while loading, collapsed when hidden). Green or
 * red marks better or worse than the season; for turnovers and fouls, lower
 * is better. ESPN's game log has no +/-, so that cell has no season line.
 * @param {{ line: object, season: { status: string, data?: object } }} props
 */
export default function PlayerStatGrid({ line, season }) {
  const view = seasonView(season);
  const avg = season?.data || {};
  const fg = ratio(line.fgm, line.fga);
  const tp = ratio(line.tpm, line.tpa);
  const ft = ratio(line.ftm, line.fta);
  const asPct = (r) => (isNum(r) ? r * 100 : null);

  return (
    <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[14px] border bg-line">
      <Cell value={`${show(line.fgm)}/${show(line.fga)}`} label={`שדה · ${pct(fg)}`}>
        <SeasonNote view={view} game={asPct(fg)} avg={avg.fgPct} format={pctText} />
      </Cell>
      <Cell value={`${show(line.tpm)}/${show(line.tpa)}`} label={`3 נק׳ · ${pct(tp)}`}>
        <SeasonNote view={view} game={asPct(tp)} avg={avg.tpPct} format={pctText} />
      </Cell>
      <Cell value={`${show(line.ftm)}/${show(line.fta)}`} label={`עונשין · ${pct(ft)}`}>
        <SeasonNote view={view} game={asPct(ft)} avg={avg.ftPct} format={pctText} />
      </Cell>
      <Cell value={`${show(line.oreb)}+${show(line.dreb)}`} label="ריב׳ התקפה+הגנה">
        <SeasonNote view={view} game={line.reb} avg={avg.reb} format={avgText} />
      </Cell>
      <Cell value={show(line.stl)} label="חטיפות">
        <SeasonNote view={view} game={line.stl} avg={avg.stl} format={avgText} />
      </Cell>
      <Cell value={show(line.blk)} label="חסימות">
        <SeasonNote view={view} game={line.blk} avg={avg.blk} format={avgText} />
      </Cell>
      <Cell value={show(line.to)} label="איבודים">
        <SeasonNote view={view} game={line.to} avg={avg.to} format={avgText} better="lower" />
      </Cell>
      <Cell value={show(line.pf)} label="עבירות">
        <SeasonNote view={view} game={line.pf} avg={avg.pf} format={avgText} better="lower" />
      </Cell>
      <Cell value={signed(line.pm)} label="+/- על המגרש" className={isNum(line.pm) ? (line.pm > 0 ? "text-good" : line.pm < 0 ? "text-bad" : "") : ""}>
        <SeasonNote view={view} avg={null} />
      </Cell>
    </div>
  );
}
