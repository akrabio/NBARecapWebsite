import { pct, signed } from "./format";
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
 * 3 × 3 grid of the full box line. The FG cell adds the season FG% once the
 * averages load (its line is reserved while loading, collapsed when hidden).
 * @param {{ line: object, season: { status: string, data?: object } }} props
 */
export default function PlayerStatGrid({ line, season }) {
  const fg = ratio(line.fgm, line.fga);
  const view = seasonView(season);
  const seasonFg = season?.data?.fgPct;

  return (
    <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[14px] border bg-line">
      <Cell value={`${show(line.fgm)}/${show(line.fga)}`} label={`שדה · ${pct(fg)}`}>
        {view === "loading" && <span className="mt-0.5 h-[13px] w-14 rounded animate-shimmer" aria-hidden="true" />}
        {view === "show" && isNum(seasonFg) && (
          <em className={`mt-0.5 h-[13px] text-[11px] leading-[13px] font-bold not-italic tabular-nums ${isNum(fg) && fg * 100 >= seasonFg ? "text-good" : "text-bad"}`}>
            עונה {Math.round(seasonFg)}%
          </em>
        )}
      </Cell>
      <Cell value={`${show(line.tpm)}/${show(line.tpa)}`} label={`3 נק׳ · ${pct(ratio(line.tpm, line.tpa))}`} />
      <Cell value={`${show(line.ftm)}/${show(line.fta)}`} label={`עונשין · ${pct(ratio(line.ftm, line.fta))}`} />
      <Cell value={`${show(line.oreb)}+${show(line.dreb)}`} label="ריב׳ התקפה+הגנה" />
      <Cell value={show(line.stl)} label="חטיפות" />
      <Cell value={show(line.blk)} label="חסימות" />
      <Cell value={show(line.to)} label="איבודים" />
      <Cell value={show(line.pf)} label="עבירות" />
      <Cell value={signed(line.pm)} label="+/- על המגרש" className={isNum(line.pm) ? (line.pm > 0 ? "text-good" : line.pm < 0 ? "text-bad" : "") : ""} />
    </div>
  );
}
