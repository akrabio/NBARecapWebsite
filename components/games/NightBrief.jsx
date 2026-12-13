import GameLink from "./GameLink";

// "הלילה / ב־30 שניות" (brand board): a big two-line title with a red second
// line and the site's one glow under it, then the lead story and counts that
// name the games (see getNightSummary). `progress` ({ done, total }) is set
// while the night's recaps are still coming in.
export default function NightBrief({ summary, progress }) {
  const { lead, counts } = summary;
  const { game } = lead;
  const headline =
    lead.type === "performance" ? game.headline || `${lead.player.name} קלע ${lead.player.pts} נקודות` : game.headline;

  return (
    <section
      aria-labelledby="night-brief"
      className="relative -mx-4 mt-1.5 border-b px-4 pt-[18px] pb-1 [background:radial-gradient(120%_80%_at_50%_110%,var(--glow),transparent_70%)]"
    >
      <h2 id="night-brief" className="mb-3 text-[34px] leading-[1.05] font-extrabold">
        הלילה <span className="block text-brand">ב־30 שניות</span>
      </h2>
      {progress && (
        <p className="mb-2 text-[13px] text-subtle">
          {progress.done} מתוך {progress.total} משחקים · השאר בדרך
        </p>
      )}
      <div className="pb-3.5">
        <small className="text-xs text-subtle">הסיפור של הלילה</small>
        <h3 className="mt-0.5 mb-2.5 text-[clamp(22px,5.2vw,30px)] leading-[1.3] font-semibold text-balance">
          <GameLink gameId={game.id} className="rounded-sm hover:text-brand-ink">
            {headline}
          </GameLink>
        </h3>
        {counts.length > 0 && (
          <p className="flex flex-wrap text-sm text-subtle">
            {counts.map(({ label, teams }, i) => (
              <span key={label} className={i ? "before:mx-2 before:content-['·']" : ""}>
                <b className="text-ink">{label}:</b> {teams}
              </span>
            ))}
          </p>
        )}
      </div>
    </section>
  );
}
