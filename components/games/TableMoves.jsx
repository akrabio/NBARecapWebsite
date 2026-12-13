import TeamLogo from "@/components/ui/TeamLogo";
import { nbaEnToHe } from "@/utils/consts";

// "מה השתנה בטבלה": tonight's teams that moved, or are on a long streak
// (utils/nightBrief.js standingsMoves).
export default function TableMoves({ rows }) {
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.team} className="grid grid-cols-[28px_22px_1fr] items-center gap-2.5 border-t py-2.5">
          <span
            className={`text-[13px] font-bold tabular-nums ${row.move > 0 ? "text-good" : row.move < 0 ? "text-bad" : "text-subtle"}`}
            aria-label={row.move > 0 ? `עלו ${row.move}` : row.move < 0 ? `ירדו ${-row.move}` : "בלי שינוי"}
          >
            {row.move > 0 ? `▲${row.move}` : row.move < 0 ? `▼${-row.move}` : "="}
          </span>
          <TeamLogo teamName={row.team} hebrewName={nbaEnToHe[row.team]} className="!h-[22px] !w-[22px]" />
          <div>
            <b className="block text-[14.5px] font-bold">{row.title}</b>
            {row.sub && <small className="text-[12.5px] text-subtle">{row.sub}</small>}
          </div>
        </li>
      ))}
    </ul>
  );
}
