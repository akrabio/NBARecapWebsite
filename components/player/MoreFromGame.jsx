"use client";

import Link from "next/link";
import Avatar from "./Avatar";
import { teamShortHe } from "./teams";

const MAX = 8;

/**
 * Snap carousel of the game's other players, best Game Score first. Links
 * replace the history entry, so Back returns to the game rather than walking
 * through every player viewed. No prefetch: there are up to ~25 of them.
 * @param {{ gameId: string, others: object[], team: object, opponent: object }} props
 */
export default function MoreFromGame({ gameId, others = [], team, opponent }) {
  if (!others.length) return null;
  const teamOf = (id) => (id === team.id ? team : opponent);

  return (
    <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 lg:mx-0 lg:scroll-px-0 lg:px-0">
      {others.slice(0, MAX).map((o) => {
        const t = teamOf(o.teamId);
        return (
          <li key={o.id} className="shrink-0 snap-start">
            <Link
              href={`/game/${gameId}/player/${o.id}`}
              replace
              prefetch={false}
              className="grid w-[116px] justify-items-center gap-1 rounded-2xl border bg-surface p-2.5 text-center transition-colors hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-brand"
            >
              <Avatar name={o.name} src={o.headshot} color={t.color} />
              <b className="line-clamp-2 text-[13px] leading-[1.2]" dir="ltr">{o.name}</b>
              <small className="text-xs text-subtle">
                {o.pts ?? 0} נק׳ · {teamShortHe(t.name)}
              </small>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
