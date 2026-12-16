import GameLink from "./GameLink";

// "הלילה ב־30 שניות": a small label, then the lead story and counts that
// name the games (see getNightSummary). `progress` ({ done, total }) is set
// while the night's recaps are still coming in.
export default function NightBrief({ summary, progress }) {
  const { lead, counts } = summary;
  const { game } = lead;
  const headline =
    lead.type === "performance" ? game.headline || `${lead.player.name} קלע ${lead.player.pts} נקודות` : game.headline;

  return (
    <section aria-labelledby="night-brief" className="border-b">
      <h2 id="night-brief" className="mt-3.5 mb-1.5 text-[13px] font-extrabold text-subtle">
        הלילה ב־30 שניות
      </h2>
      {progress && (
        <p className="mb-2 text-[13px] text-subtle">
          {progress.done} מתוך {progress.total} משחקים · השאר בדרך
        </p>
      )}
      <div className="pt-1 pb-3.5">
        <small className="text-[13px] font-bold text-subtle">הסיפור של הלילה</small>
        <h3 className="mt-0.5 mb-2.5 text-[clamp(23px,5.4vw,32px)] leading-[1.22] font-extrabold tracking-[-0.01em] text-balance">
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
