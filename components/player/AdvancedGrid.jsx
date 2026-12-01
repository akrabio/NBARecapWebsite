import { LEAGUE_EFG, LEAGUE_TS, LEAGUE_USG, seasonLabel } from "@/lib/player/league";
import { fmt1, pct } from "./format";

// Reference ticks without a league constant: an even fifth of the team's points, and rough
// league-typical values for the rest (from the approved mockup).
const REF_GMSC = 10;
const REF_AST_TO = 1.8;
const REF_PTS_SHARE = 0.2;
const REF_PAINT_SHARE = 0.45;
const REF_ASSISTED = 0.6;

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** value and ref are on the same scale; max is the right end of the bar. */
function Gauge({ label, value, refValue, max, shown, help }) {
  const has = isNum(value);
  const width = has ? clamp01(value / max) * 100 : 0;
  const tick = clamp01(refValue / max) * 100;
  return (
    <div className="grid gap-1.5 rounded-2xl border bg-surface p-3">
      <span className="text-[12.5px] font-semibold text-subtle">{label}</span>
      <b className="text-2xl leading-none font-black tabular-nums">{has ? shown : "—"}</b>
      <span className="relative h-1.5 rounded-[3px] bg-surface-2" aria-hidden="true">
        <i
          className={`absolute inset-y-0 start-0 rounded-[3px] ${has && value >= refValue ? "bg-good" : "bg-brand"}`}
          style={{ width: `${width}%` }}
        />
        <u className="absolute -top-[3px] -bottom-[3px] w-0.5 bg-ink opacity-55" style={{ insetInlineStart: `${tick}%` }} />
      </span>
      <p className="text-[11.5px] leading-snug text-faint">{help}</p>
    </div>
  );
}

/**
 * Two-column gauges (value, bar, league tick, one-line help).
 * @param {{ advanced: { ts, efg, usg, gmsc, astTo, ptsShare, paintPts, assistedPct, gmscTeamRank },
 *   line?: { pts, ast, to }, teamScore?: number,
 *   league?: { ts, efg, usg, source, season } }} props (league: from getLeagueAverages)
 */
export default function AdvancedGrid({ advanced, line, teamScore, league }) {
  const leagueTs = isNum(league?.ts) ? league.ts : LEAGUE_TS;
  const leagueEfg = isNum(league?.efg) ? league.efg : LEAGUE_EFG;
  const leagueUsg = isNum(league?.usg) ? league.usg : LEAGUE_USG;
  // Fallback constants are the 2025-26 values whatever season was asked for.
  const leagueSeason = seasonLabel(league?.source === "espn" ? league.season : null);
  const a = advanced || {};
  const pts = line?.pts;
  const ast = line?.ast;
  const to = line?.to;
  const rank = a.gmscTeamRank;
  const paintShare = isNum(a.paintPts) && isNum(pts) ? (pts > 0 ? a.paintPts / pts : 0) : null;

  return (
    <div>
      <div className="grid grid-cols-2 gap-2.5">
        <Gauge label="TS%" value={a.ts} refValue={leagueTs} max={0.8} shown={pct(a.ts)} help="קליעה אמיתית, כולל שלשות ועונשין" />
        <Gauge label="eFG%" value={a.efg} refValue={leagueEfg} max={0.8} shown={pct(a.efg)} help="אחוז שדה עם משקל לשלשה" />
        <Gauge
          label="USG%"
          value={isNum(a.usg) ? a.usg / 100 : null}
          refValue={leagueUsg / 100}
          max={0.4}
          shown={isNum(a.usg) ? `${Math.round(a.usg)}%` : "—"}
          help="כמה מהמהלכים הסתיימו אצלו"
        />
        <Gauge
          label="Game Score"
          value={a.gmsc}
          refValue={REF_GMSC}
          max={40}
          shown={fmt1(a.gmsc)}
          help={isNum(rank) ? `מקום ${rank} בקבוצה במשחק הזה` : "מדד תרומה כולל למשחק"}
        />
        <Gauge
          label="אסיסט/איבוד"
          value={isNum(a.astTo) ? Math.min(a.astTo, 5) : null}
          refValue={REF_AST_TO}
          max={5}
          shown={fmt1(a.astTo)}
          help={isNum(ast) && isNum(to) ? `${ast} אסיסטים, ${to} איבודים` : "אסיסטים לכל איבוד"}
        />
        <Gauge
          label="מנקודות הקבוצה"
          value={a.ptsShare}
          refValue={REF_PTS_SHARE}
          max={0.5}
          shown={pct(a.ptsShare)}
          help={isNum(pts) && isNum(teamScore) ? `${pts} מתוך ${teamScore}` : "חלקו בנקודות הקבוצה"}
        />
        <Gauge
          label="נקודות בצבע"
          value={paintShare}
          refValue={REF_PAINT_SHARE}
          max={1}
          shown={isNum(a.paintPts) ? String(a.paintPts) : "—"}
          help={isNum(a.paintPts) && isNum(pts) ? `${a.paintPts} נק׳ מתוך ${pts}` : "קליעות מתוך הצבע"}
        />
        <Gauge
          label="קליעות אחרי מסירה"
          value={a.assistedPct}
          refValue={REF_ASSISTED}
          max={1}
          shown={pct(a.assistedPct)}
          help="השאר: יצר לבד"
        />
      </div>
      <p className="mt-2 text-xs text-faint">
        מחושב מה־box score וה־play-by-play של ESPN. הקו בכל מדד: ממוצע ליגה, עונת {leagueSeason}.
      </p>
    </div>
  );
}
