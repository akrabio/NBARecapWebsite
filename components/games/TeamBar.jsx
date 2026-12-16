"use client";

import { Star, X } from "lucide-react";
import TeamLogo from "@/components/ui/TeamLogo";
import { useNavigation } from "@/components/NavigationProvider";
import { useTeamPicker } from "./TeamPicker";
import { nbaEnToHe } from "@/utils/consts";

// Heading for a team's recent games (from search): the team, "my team", and
// a way back to the nights.
export default function TeamBar({ team, count }) {
  const { navigate } = useNavigation();
  const { favorite, setFavorite } = useTeamPicker();
  const mine = favorite === team;

  return (
    <div className="flex items-center gap-2.5 pt-4 pb-3">
      <TeamLogo teamName={team} hebrewName={nbaEnToHe[team]} className="!h-10 !w-10" />
      <div>
        <h1 className="text-[20px] leading-tight font-bold">{nbaEnToHe[team]}</h1>
        <small className="text-[13px] text-subtle">{count === 1 ? "המשחק האחרון" : `${count} המשחקים האחרונים`}</small>
      </div>
      <button
        onClick={() => setFavorite(mine ? null : team)}
        aria-pressed={mine}
        className={`ms-auto flex h-9 items-center gap-1 rounded-full border px-3 text-[13px] hover:bg-surface ${
          mine ? "border-brand font-bold text-brand-ink" : "text-subtle"
        }`}
      >
        <Star className={`h-3.5 w-3.5 ${mine ? "fill-brand" : ""}`} />
        הקבוצה שלי
      </button>
      <button
        onClick={() => navigate("/")}
        aria-label="חזרה למשחקי הלילה"
        className="grid h-9 w-9 place-items-center rounded-full border text-subtle hover:bg-surface"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
