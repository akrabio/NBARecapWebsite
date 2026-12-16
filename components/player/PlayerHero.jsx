"use client";

import { useState } from "react";
import { Share } from "lucide-react";
import TeamLogo from "@/components/ui/TeamLogo";
import Avatar, { catchEarlyError, initials } from "./Avatar";
import { HERO_HEADSHOT_WIDTH, headshotSrc } from "./headshotSrc";
import { fmt1 } from "./format";
import { teamShortHe } from "./teams";

/**
 * The player in the shared top bar's middle once the hero scrolls away:
 * avatar, name and P-R-A. Always shown on desktop, where the hero column stays in view.
 */
export function PlayerBarIdentity({ player, team, line, show }) {
  return (
    <div
      className={`flex min-w-0 items-center gap-2 transition-[opacity,transform] duration-200 motion-reduce:transition-none lg:translate-y-0 lg:opacity-100 ${
        show ? "opacity-100" : "pointer-events-none translate-y-1.5 opacity-0"
      }`}
      aria-hidden={!show}
    >
      <Avatar name={player.name} src={player.headshot} color={team.color} size={32} className="size-8 text-[11px]" />
      <b className="truncate text-[15px] font-bold" dir="ltr">{player.name}</b>
      {line && (
        <span className="text-[13px] whitespace-nowrap text-subtle tabular-nums" dir="ltr">
          {line.pts}–{line.reb}–{line.ast}
        </span>
      )}
    </div>
  );
}

/**
 * Team-color hero: jersey watermark, team and position, the name, a badge and
 * the headshot (eager, high priority, fixed aspect ratio so nothing shifts;
 * initials if it fails). `ref` goes on the header for the bar's observer.
 */
export default function PlayerHero({ player, team, opponent, advanced, onShare, ref }) {
  const [failed, setFailed] = useState(false);
  const teamHe = teamShortHe(team.name);
  const rank = advanced?.gmscTeamRank;
  const badge = player.didNotPlay
    ? `לא שיחק · מול ${teamShortHe(opponent.name)}`
    : `${rank === 1 ? `★ השחקן הבולט של ${teamHe}` : `Game Score ${fmt1(advanced?.gmsc)}`} · מול ${teamShortHe(opponent.name)}`;
  const meta = [teamHe, player.jersey && `#${player.jersey}`, player.position].filter(Boolean).join(" · ");

  return (
    <header
      ref={ref}
      className="relative overflow-hidden px-4 pt-4 text-white lg:rounded-[10px] lg:pt-5"
      style={{
        background: `radial-gradient(120% 90% at 80% 100%, color-mix(in oklab, ${team.color} 70%, #fff 0%), color-mix(in oklab, ${team.color} 40%, #000) 75%)`,
      }}
    >
      {player.jersey && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -end-1.5 top-8 text-[220px] leading-[0.8] font-black text-white/[0.07] select-none"
        >
          {player.jersey}
        </span>
      )}
      <div className="relative flex items-center gap-1.5 text-[13px]">
        <TeamLogo teamName={team.name} hebrewName={teamHe} size="xs" className="!size-[18px]" />
        <span className="opacity-85">{meta}</span>
        <button
          type="button"
          onClick={onShare}
          className="ms-auto -my-2 flex h-10 items-center gap-1.5 rounded-full bg-black/20 px-3 text-[13px] font-bold hover:bg-black/30"
        >
          <Share className="size-4" aria-hidden="true" />
          שיתוף
        </button>
      </div>
      <h1 id="player-name" className="relative mt-1.5 max-w-[75%] text-right text-[34px] leading-[1.05] font-extrabold" dir="ltr">
        {player.name}
      </h1>
      <div className="relative mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[12.5px] font-bold">
        {badge}
      </div>
      <div className="relative -mx-4 -mt-2.5 grid justify-items-center">
        {player.headshot && !failed ? (
          <img
            ref={catchEarlyError(setFailed)}
            src={headshotSrc(player.headshot, HERO_HEADSHOT_WIDTH)}
            alt={player.name}
            width={1040}
            height={760}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            onError={() => setFailed(true)}
            className="block aspect-[1040/760] h-auto w-[min(100%,430px)] object-contain object-bottom drop-shadow-[0_10px_24px_rgba(0,0,0,0.35)]"
          />
        ) : (
          <span
            aria-hidden="true"
            className="grid aspect-[1040/760] w-[min(100%,430px)] place-items-center text-[90px] font-black text-white/25"
          >
            {initials(player.name)}
          </span>
        )}
      </div>
    </header>
  );
}
