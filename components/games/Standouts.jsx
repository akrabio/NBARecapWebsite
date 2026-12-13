import GameLink from "./GameLink";
import TeamLogo from "@/components/ui/TeamLogo";
import { headshotSrc } from "@/components/player/headshotSrc";
import { nbaEnToHe } from "@/utils/consts";

function Picture({ pic }) {
  return (
    <span className="grid h-12 w-12 place-items-center overflow-hidden rounded-full bg-surface">
      {pic.player ? (
        <img src={headshotSrc(pic.player, 96)} alt="" loading="lazy" className="h-12 w-12 object-cover object-top" />
      ) : (
        <TeamLogo teamName={pic.team} hebrewName={nbaEnToHe[pic.team]} className="!h-[30px] !w-[30px]" />
      )}
    </span>
  );
}

// "הבולטים": the night's superlatives as rows, each with the number that
// proves it (utils/nightBrief.js getStandouts). Two columns from 900px.
export default function Standouts({ items }) {
  return (
    <ul className="min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:gap-x-8">
      {items.map((s) => (
        <li key={s.key} className="border-line not-first:border-t min-[900px]:border-t-0 min-[900px]:border-b">
          <GameLink
            gameId={s.gameId}
            className="grid grid-cols-[48px_1fr_auto] items-center gap-3 rounded-[10px] px-1.5 py-3 hover:bg-surface"
          >
            <Picture pic={s.pic} />
            <div>
              <b className="block text-[15.5px] leading-snug font-bold">
                {s.name && (
                  <>
                    <bdi>{s.name}</bdi>{" "}
                  </>
                )}
                {s.title}
              </b>
              <p className="mt-0.5 text-[13.5px] leading-normal text-subtle tabular-nums">{s.line}</p>
            </div>
            <span className="min-w-[54px] text-end text-[26px] leading-none font-bold text-brand-ink tabular-nums">
              <bdi dir="ltr">{s.value}</bdi>
              <small className="mt-[3px] block text-[11px] font-medium text-subtle">{s.unit}</small>
            </span>
          </GameLink>
        </li>
      ))}
    </ul>
  );
}
