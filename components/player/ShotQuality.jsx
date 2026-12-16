import { BINS, playerScoring } from "@/lib/xfg/player";
import { COURT_THEME, QUALITY, fmt1, pct } from "./format";

/** Green/red only for a meaningful gap (DESIGN.md §5): at least 2 points and 15% of the expected points. */
function makingTone(diff, expected) {
  if (Math.abs(diff) < 2 || Math.abs(diff) < 0.15 * expected) return null;
  return diff > 0 ? "up" : "down";
}

const cell = "grid content-start justify-items-center gap-px rounded-[10px] bg-surface-2 px-1 py-2.5 text-center leading-tight";

/**
 * "איכות הזריקות" (docs/xfg-ui-plan.md §4.2): shot-making, expected points and
 * xFG% with the actual value under each, then the good / okay / poor strip (by
 * expected points per shot), which doubles as the quality view's legend.
 * Renders nothing without xFG.
 */
export default function ShotQuality({ xfg, line, season, leagueFt }) {
  if (!xfg) return null;
  const scoring = line.fta > 0 && season.status === "loading"
    ? null
    : playerScoring(xfg, line, season.data?.ftPct, leagueFt);
  const { expected, difference } = scoring ?? {};
  const tone = !scoring ? null : makingTone(difference, expected);
  const above = difference >= 0;
  const making = !scoring ? "—" : `${above ? "+" : "−"}${fmt1(Math.abs(difference))}`;

  return (
    <div className="mt-3 border-t pt-3" style={COURT_THEME}>
      <h3 className="text-[13px] font-semibold text-subtle">איכות הזריקות</h3>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <div className={cell}>
          <b className={`text-[19px] font-bold ${tone === "up" ? "text-good" : tone === "down" ? "text-bad" : ""}`}>
            <span dir="ltr" className="tabular-nums">{making}</span>
            {tone && <span aria-hidden="true">{tone === "up" ? " ▲" : " ▼"}</span>}
          </b>
          <small className="text-xs text-subtle">{!scoring ? "פער מהצפוי" : above ? "מעל הצפוי" : "מתחת לצפוי"}</small>
          <small className="text-xs font-semibold text-faint">כולל עונשין</small>
        </div>
        <div className={cell}>
          <b className="text-[19px] font-bold tabular-nums" dir="ltr">{!scoring ? "—" : fmt1(expected)}</b>
          <small className="text-xs text-subtle">נק׳ צפויות</small>
          <small className="text-xs font-semibold text-faint">
            קלע <span className="tabular-nums">{line.pts ?? "—"}</span>
          </small>
        </div>
        <div className={cell}>
          <b className="text-[19px] font-bold tabular-nums" dir="ltr">{pct(xfg.xfgPct, 1)}</b>
          <small className="text-xs text-subtle">אחוז צפוי מהשדה</small>
          <small className="text-xs font-semibold text-faint">
            קלע <span className="tabular-nums" dir="ltr">{pct(xfg.fgPct, 1)}</span>
          </small>
        </div>
      </div>

      <div className="mt-1.5 grid grid-cols-3 gap-1.5" aria-label="הזריקות לפי איכות">
        {BINS.map((key) => {
          const b = xfg.bins.find((x) => x.key === key);
          const d = QUALITY[key];
          return (
            <div key={key} className={cell}>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-subtle">
                <i className="inline-block size-3 rounded-[3px]" style={{ background: d.color }} aria-hidden="true" />
                {d.many}
              </span>
              <b className="text-[15px] font-bold tabular-nums" dir="ltr">{b?.att ? `${b.made}/${b.att}` : "—"}</b>
              <small className="text-xs font-semibold text-faint">
                צפוי <span className="tabular-nums" dir="ltr">{b?.att ? fmt1(b.expected) : "—"}</span>
              </small>
            </div>
          );
        })}
      </div>
    </div>
  );
}
