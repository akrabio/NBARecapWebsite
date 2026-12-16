import TeamLogo from "@/components/ui/TeamLogo";
import { nbaEnToHe, nbaShortHe } from "@/utils/consts";

const short = (team) => nbaShortHe[team] || team;
const pct = (v) => (typeof v === "number" ? `${Math.round(v * 100)}%` : "—");

// "קליעה מול הצפי": teams that scored well above or below what their shots
// were worth (xFG). Green above expected, red below.
// `data` from lib/xfg/night.js nightShooting.
export default function ShootingVsExpected({ data }) {
  const { teams, unlucky } = data;
  const scale = Math.max(30, ...teams.map((t) => Math.abs(t.diff)));
  return (
    <>
      {unlucky.length > 0 && (
        <p className="mb-2 text-[15px] text-body">
          <b className="text-ink">
            {unlucky.length === 1 ? "קבוצה אחת יצרה" : `${unlucky.length} קבוצות יצרו`} זריקות טובות יותר ובכל זאת{" "}
            {unlucky.length === 1 ? "הפסידה" : "הפסידו"}:
          </b>{" "}
          {unlucky.map(short).join(", ")}. שם הלילה הוכרע בקליעה.
        </p>
      )}
      <ul>
        {teams.map((t) => {
          const down = t.diff < 0;
          return (
            <li key={t.team} className="grid grid-cols-[112px_1fr_40px] items-center gap-x-2.5 gap-y-0.5 border-t py-2">
              <span className="flex items-center gap-1.5 text-sm font-bold whitespace-nowrap">
                <TeamLogo teamName={t.team} hebrewName={nbaEnToHe[t.team]} className="!h-[22px] !w-[22px]" />
                {short(t.team)}
              </span>
              <span className="relative h-2 overflow-hidden rounded bg-surface-2" aria-hidden="true">
                <span
                  className={`absolute inset-y-0 start-0 rounded ${down ? "bg-bad" : "bg-good"}`}
                  style={{ width: `${(Math.abs(t.diff) / scale) * 100}%` }}
                />
              </span>
              <span className={`text-end font-bold tabular-nums ${down ? "text-bad" : "text-good"}`}>
                <bdi dir="ltr">{down ? `−${-t.diff}` : `+${t.diff}`}</bdi>
              </span>
              <span className="col-start-2 col-end-4 text-xs text-subtle">
                {pct(t.fgPct)} מהשדה, הצפי היה {pct(t.xfgPct)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-xs text-subtle">
        נקודות שהקבוצה קלעה מעל או מתחת למה שאיכות הזריקות שלה צפתה. ירוק: קלעו זריקות קשות. אדום: החטיאו זריקות טובות.
      </p>
    </>
  );
}
