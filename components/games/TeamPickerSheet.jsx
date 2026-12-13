"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import TeamLogo from "@/components/ui/TeamLogo";
import { headshotSrc } from "@/components/player/headshotSrc";
import { formatShortDate } from "@/lib/dates";
import { getSearchPlayers } from "@/utils/api";
import { nbaEnToHe, nbaShortHe } from "@/utils/consts";
import { normalizeApostrophes } from "@/utils/gameUtils";
import { normalizeName } from "@/components/game/playerLinks";

const TEAMS = Object.keys(nbaEnToHe);
const MAX_PLAYERS = 6;
const PLAYER_GAMES = 3;

// A player found by name, with links to their recent games' player pages
function PlayerResult({ player, onPick }) {
  return (
    <li className="flex items-start gap-3 border-t px-[18px] py-2.5">
      <img
        src={headshotSrc(player.id, 96)}
        alt=""
        loading="lazy"
        className="h-10 w-10 shrink-0 rounded-full bg-surface-2 object-cover object-top"
      />
      <div className="min-w-0 flex-1">
        <b className="block truncate text-[15px] font-bold">
          <bdi>{player.name}</bdi> <small className="font-normal text-subtle">· {nbaShortHe[player.team]}</small>
        </b>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {player.games.slice(0, PLAYER_GAMES).map((g) => (
            <Link
              key={g.gameId}
              href={`/game/${g.gameId}/player/${player.id}`}
              onClick={onPick}
              className="flex h-9 items-center rounded-full border px-3 text-[13px] text-body hover:bg-surface tabular-nums"
            >
              {formatShortDate(g.date)} · מול {nbaShortHe[g.opponent]} · {g.pts} נק׳
            </Link>
          ))}
        </div>
      </div>
    </li>
  );
}

export default function TeamPickerSheet({ open, onOpenChange, mode, favorite, onPick, onRemoveFavorite }) {
  const [query, setQuery] = useState("");
  const [players, setPlayers] = useState([]);
  const browsing = mode === "browse";

  // Loaded the first time search opens (one small request per visit)
  useEffect(() => {
    if (open && browsing) getSearchPlayers().then(setPlayers);
  }, [open, browsing]);

  // Hebrew keyboards type ׳ (geresh) or ' interchangeably: "ג׳אז" should find "ג'אז".
  const q = normalizeApostrophes(query.trim()).toLowerCase();
  const matches = TEAMS.filter(
    (team) => !q || normalizeApostrophes(nbaEnToHe[team]).includes(q) || team.toLowerCase().includes(q),
  );

  const nq = normalizeName(query);
  const playerMatches =
    browsing && nq.length >= 2
      ? players
          .filter(
            (p) =>
              normalizeName(p.name)
                .split(" ")
                .some((part) => part.startsWith(nq)) || normalizeName(p.name).startsWith(nq),
          )
          .slice(0, MAX_PLAYERS)
      : [];

  const pick = (team) => {
    setQuery("");
    onPick(team);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        onOpenChange(next);
      }}
      title={mode === "favorite" ? "בחרו את הקבוצה שלכם" : "חיפוש קבוצה או שחקן"}
    >
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && matches[0] && pick(matches[0])}
        placeholder={browsing ? "שם קבוצה, או שחקן באנגלית…" : "הקלידו שם קבוצה…"}
        aria-label={browsing ? "חיפוש קבוצה או שחקן" : "חיפוש קבוצה"}
        autoComplete="off"
        enterKeyHint="search"
        className="w-full border-b bg-transparent px-[18px] py-3 text-base outline-none"
      />
      <div className="overflow-y-auto">
        {playerMatches.length > 0 && (
          <ul aria-label="שחקנים" className="border-b pb-1">
            {playerMatches.map((player) => (
              <PlayerResult
                key={player.id}
                player={player}
                onPick={() => {
                  setQuery("");
                  onOpenChange(false);
                }}
              />
            ))}
          </ul>
        )}
        <div className="grid grid-cols-4 gap-1 p-2.5 lg:grid-cols-5">
          {matches.map((team, i) => (
            <button
              key={team}
              onClick={() => pick(team)}
              aria-label={team === favorite ? `${nbaEnToHe[team]} (הקבוצה שלי)` : nbaEnToHe[team]}
              className={`relative flex min-h-[76px] flex-col items-center gap-1.5 rounded-xl px-0.5 py-2.5 text-xs text-subtle hover:bg-surface active:bg-surface ${
                q && i === 0 ? "bg-surface text-ink" : ""
              }`}
            >
              {team === favorite && <Star className="absolute top-1.5 left-2 h-3.5 w-3.5 fill-brand text-brand-ink" />}
              <TeamLogo teamName={team} hebrewName={nbaEnToHe[team]} size="sm" className="!h-[34px] !w-[34px]" />
              {nbaShortHe[team]}
            </button>
          ))}
          {matches.length === 0 && playerMatches.length === 0 && (
            <p className="col-span-full py-8 text-center text-sm text-subtle">
              {browsing ? "לא נמצאו קבוצה או שחקן" : "לא נמצאה קבוצה"}
            </p>
          )}
        </div>
      </div>
      {mode === "favorite" && favorite && (
        <button onClick={onRemoveFavorite} className="mx-2.5 mb-3 h-11 shrink-0 rounded-xl border text-sm text-subtle">
          הסרת הקבוצה שלי
        </button>
      )}
    </Sheet>
  );
}
