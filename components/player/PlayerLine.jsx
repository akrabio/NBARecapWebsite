import { fmt1 } from "./format";

const ITEMS = [
  ["pts", "נקודות"],
  ["reb", "ריבאונדים"],
  ["ast", "אסיסטים"],
];

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * Season comparison state for the line and the stat grid:
 * - "loading": reserve the delta lines' height and shimmer
 * - "show": deltas visible
 * - "hidden": no deltas (failed, or no earlier games); the space collapses
 */
export function seasonView(season) {
  if (!season || season.status === "loading") return "loading";
  if (season.status === "ready" && season.data?.gp > 0) return "show";
  return "hidden";
}

/** "▲ 4.2 מהממוצע" / "▼ …" / "כמו בעונה". */
export function Delta({ value, avg }) {
  if (!isNum(value) || !isNum(avg)) return null;
  const d = value - avg;
  if (Math.abs(d) < 0.5) return <span className="text-faint">כמו בעונה</span>;
  return (
    <span className={d > 0 ? "text-good" : "text-bad"}>
      {d > 0 ? "▲" : "▼"} {fmt1(Math.abs(d))} מהממוצע
    </span>
  );
}

export function comparisonLabel(data) {
  if (!data?.gp) return "";
  return data.fullRegularSeason
    ? `לעומת ממוצע בעונה הסדירה (${data.gp} משחקים)`
    : `לעומת ממוצע העונה עד המשחק (${data.gp} משחקים)`;
}

/**
 * Points, rebounds and assists, with the season deltas that load after the
 * page renders. While they load, each delta line keeps its height and
 * shimmers, so nothing moves when they arrive. On failure, or with no earlier
 * games, the lines collapse.
 * @param {{ line: object, season: { status: string, data?: object } }} props
 */
export default function PlayerLine({ line, season }) {
  const view = seasonView(season);
  const avg = season?.data;

  return (
    <div className="relative -mt-9">
      <div className="grid grid-cols-3 rounded-[18px] border bg-surface text-ink shadow-[0_6px_24px_rgba(0,0,0,0.1)]">
        {ITEMS.map(([key, label], i) => (
          <div key={key} className={`grid justify-items-center px-1 py-3 leading-[1.1] ${i ? "border-s" : ""}`}>
            <b className="text-[30px] font-black tabular-nums">{line[key] ?? "—"}</b>
            <small className="mt-[3px] text-xs text-subtle">{label}</small>
            {view === "loading" && <span className="mt-[3px] h-[14px] w-16 rounded animate-shimmer" aria-hidden="true" />}
            {view === "show" && (
              <em className="mt-[3px] h-[14px] text-[11.5px] leading-[14px] font-bold not-italic tabular-nums">
                <Delta value={line[key]} avg={avg[key]} />
              </em>
            )}
          </div>
        ))}
      </div>
      <p className="h-5 text-center text-[11px] leading-5 text-faint" aria-live="polite" hidden={view === "hidden"}>
        {view === "show" ? comparisonLabel(avg) : ""}
      </p>
    </div>
  );
}
