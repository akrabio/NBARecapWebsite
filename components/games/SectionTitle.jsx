// Home section titles: bold, ending in the brand's small red dot.
export default function SectionTitle({ title, aside, id }) {
  return (
    <div className="mt-7 mb-2 flex items-baseline justify-between gap-3">
      <h2 id={id} className="dot-title text-[19px] font-bold">
        {title}
      </h2>
      {aside && <span className="text-xs text-subtle">{aside}</span>}
    </div>
  );
}
