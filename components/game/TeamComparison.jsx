import TeamLogo from "@/components/ui/TeamLogo";
import { tableValue } from "@/lib/recap";
import { nbaEnToHe, nbaShortHe } from "@/utils/consts";
import { FLOW_PALETTE } from "./GameOverview";

// [label, table row, column, higher is better]
const LINES = [
  ["שלשות", "Team", "3PM", true],
  ["ריבאונדים", "Team", "REB", true],
  ["אסיסטים", "Team", "AST", true],
  ["נקודות ספסל", "Bench", "PTS", true],
  ["איבודים", "Team", "TO", false],
];

// "השוואת קבוצות", at the end of the recap: the recap's two team tables as
// labeled pairs, the better side in ink. `tables` from matchTablesToTeams.
export default function TeamComparison({ game, tables }) {
  const rows = LINES.map(([label, row, column, higher]) => {
    const a = tableValue(tables.away, row, column);
    const h = tableValue(tables.home, row, column);
    return Number.isNaN(a) || Number.isNaN(h) ? null : { label, a, h, higher };
  }).filter(Boolean);
  if (!rows.length) return null;

  return (
    <section aria-labelledby="team-comparison" className="mt-7 border-t">
      <h2 id="team-comparison" className="dot-title mt-7 mb-2 text-[19px] font-bold">
        השוואת קבוצות
      </h2>
      <div className="mb-1 flex justify-between text-xs font-bold">
        {[game.away_team, game.home_team].map((team) => (
          <span key={team} className="flex items-center gap-1.5">
            <TeamLogo teamName={team} hebrewName={nbaEnToHe[team]} className="!h-[22px] !w-[22px]" />
            {nbaShortHe[team]}
          </span>
        ))}
      </div>
      {rows.map(({ label, a, h, higher }) => {
        const total = a + h || 1;
        const awayBetter = higher ? a > h : a < h;
        const homeBetter = higher ? h > a : h < a;
        return (
          <div key={label} className="grid grid-cols-[56px_1fr_56px] items-center gap-x-2 gap-y-0.5 py-1.5 tabular-nums">
            <b className={awayBetter ? "font-bold text-ink" : "font-medium text-subtle"}>{a}</b>
            <span className="text-center text-[13px] text-subtle">{label}</span>
            <b className={`text-end ${homeBetter ? "font-bold text-ink" : "font-medium text-subtle"}`}>{h}</b>
            <span className="col-span-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
              <i className="block h-full" style={{ width: `${(a / total) * 100}%`, background: FLOW_PALETTE.away }} />
              <i className="block h-full" style={{ width: `${(h / total) * 100}%`, background: FLOW_PALETTE.home }} />
            </span>
          </div>
        );
      })}
    </section>
  );
}
