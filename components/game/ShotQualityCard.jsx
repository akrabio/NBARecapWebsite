import { ChevronDown } from "lucide-react";
import TeamLogo from "@/components/ui/TeamLogo";
import { nbaEnToHe, nbaShortHe } from "@/utils/consts";
import { xfgVerdict } from "./xfgVerdict";

const pct1 = (v) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "—");

/** away | label | home, the comparison card's reading order. */
function Row({ away, label, home, className = "" }) {
  return (
    <div className={`grid grid-cols-[minmax(56px,auto)_1fr_minmax(56px,auto)] items-baseline gap-x-2 tabular-nums ${className}`}>
      <span className="text-start">{away}</span>
      <span className="text-center text-[13px] font-semibold whitespace-nowrap text-subtle">{label}</span>
      <span className="text-end">{home}</span>
    </div>
  );
}

const num = (v, className) => (
  <span dir="ltr" className={className}>
    {v}
  </span>
);

/** Same rows and height as the card, while /api/xfg loads (no layout shift below it). */
function Skeleton() {
  return (
    <div className="mt-3 grid gap-3 rounded-[14px] border bg-surface px-3.5 py-3" aria-hidden="true">
      {["h-4", "h-7", "h-4", "h-4", "h-4", "h-4 w-3/4"].map((h, i) => (
        <i key={i} className={`block rounded-lg animate-shimmer ${h.includes("w-") ? h : `${h} w-full`}`} />
      ))}
    </div>
  );
}

/**
 * "איכות הזריקות" on the recap (docs/xfg-ui-plan.md §4.1): two pairs in the
 * same order, expected first and actual under it (score, then FG%), and one
 * sentence. No green or red: scoring above expectation is luck, not a grade.
 * `standalone`: no "תמונת מצב" section above it, so it brings its own heading.
 * @param {{ game: object, xfg: { status: "loading"|"ready"|"error", data?: object }, standalone?: boolean }} props
 */
export default function ShotQualityCard({ game, xfg, standalone = false }) {
  if (standalone && (xfg?.status === "loading" || xfg?.data?.teams)) {
    return (
      <section className="mt-7 border-t pt-5">
        <h3 className="mb-2.5 text-[15px] font-extrabold">איכות הזריקות</h3>
        <ShotQualityCard game={game} xfg={xfg} />
      </section>
    );
  }
  if (xfg?.status === "loading") return <Skeleton />;
  const teams = xfg?.status === "ready" ? xfg.data?.teams : null;
  if (!teams?.away || !teams?.home) return null;

  const { away, home } = teams;
  const names = { away: nbaShortHe[game.away_team] || game.away_team, home: nbaShortHe[game.home_team] || game.home_team };
  const winner = away.score > home.score ? "away" : home.score > away.score ? "home" : null;

  return (
    <div className="mt-3 rounded-[14px] border bg-surface px-3.5 py-3">
      <div className="mb-1.5 flex justify-between text-sm font-extrabold">
        {[game.away_team, game.home_team].map((team, i) => (
          <span key={team} className={`flex items-center gap-1.5 ${i ? "flex-row-reverse" : ""}`}>
            <TeamLogo teamName={team} hebrewName={nbaEnToHe[team]} size="xs" />
            {nbaShortHe[team]}
          </span>
        ))}
      </div>

      <Row
        className="pt-2"
        away={num(Math.round(away.xScore), "text-[28px] leading-none font-extrabold text-ink")}
        label="תוצאה צפויה"
        home={num(Math.round(home.xScore), "text-[28px] leading-none font-extrabold text-ink")}
      />
      <Row
        className="pt-1 pb-2.5"
        away={num(away.score, winner === "away" ? "font-bold text-win" : "font-medium text-subtle")}
        label="בפועל"
        home={num(home.score, winner === "home" ? "font-bold text-win" : "font-medium text-subtle")}
      />
      <div className="my-1 h-px bg-line" />
      <Row className="pt-2" away={num(pct1(away.xfgPct), "font-bold text-ink")} label="אחוז צפוי" home={num(pct1(home.xfgPct), "font-bold text-ink")} />
      <Row className="pt-1 pb-2" away={num(pct1(away.fgPct), "font-medium text-subtle")} label="אחוז מהשדה" home={num(pct1(home.fgPct), "font-medium text-subtle")} />
      <div className="my-1 h-px bg-line" />

      <p className="mt-2.5 leading-normal text-body">
        {xfgVerdict({ name: names.away, diff: away.diff }, { name: names.home, diff: home.diff })}
      </p>
      <details className="group">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg text-[13px] font-bold text-brand-ink focus-visible:outline-3 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
          איך זה מחושב
          <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid gap-1.5 pb-1 text-[13px] leading-relaxed text-subtle">
          <p>לכל זריקה יש סיכוי קליעה לפי המקום, סוג הזריקה ומצב המשחק, ביחס לליגה בעונה הזו.</p>
          <p>זריקות העונשין נספרות לפי אחוז העונשין הרגיל של כל זורק.</p>
          <p>התוצאה הצפויה היא מה שקבוצה ממוצעת הייתה קולעת מאותן זריקות.</p>
        </div>
      </details>
    </div>
  );
}
