"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useNavigation } from "@/components/NavigationProvider";
import { formatNightTitle } from "@/lib/dates";

// One night at a time (DESIGN.md §7): earlier on the right, later on the
// left. The arrows jump to the nearest night that has games and are disabled
// at the newest night and at the oldest one still kept.
// `prevHref` / `nextHref` are null at either end; `count` null hides the count.
export default function DatePager({ date, count, prevHref, nextHref }) {
  const { navigate } = useNavigation();
  const arrow = "grid h-11 w-11 place-items-center rounded-full border text-ink hover:bg-surface disabled:opacity-35 disabled:hover:bg-transparent";

  return (
    <nav className="grid grid-cols-[44px_1fr_44px] items-center pt-3.5 pb-1.5" aria-label="בחירת לילה">
      <button
        className={arrow}
        disabled={!prevHref}
        onClick={() => navigate(prevHref)}
        aria-label="הלילה הקודם"
      >
        <ChevronRight className="h-5 w-5" />
      </button>
      <h1 className="text-center text-[22px] leading-tight font-bold">
        {formatNightTitle(date)}
        {count != null && (
          <small className="block text-[13px] font-medium text-subtle">
            {count === 1 ? "משחק אחד" : count ? `${count} משחקים` : "אין משחקים"}
          </small>
        )}
      </h1>
      <button
        className={arrow}
        disabled={!nextHref}
        onClick={() => navigate(nextHref)}
        aria-label="הלילה הבא"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
    </nav>
  );
}
