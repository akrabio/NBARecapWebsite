"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { useTeamPicker } from "@/components/games/TeamPicker";

// The same bar on every page (DESIGN.md §7): the logo (home) at the start,
// search at the end, and an optional middle (the game page's compact score).
// Slides away while scrolling down on phones and comes back on scroll up.
// `onSearch` is for pages outside the team-picker provider (404, errors).
// `hideOnScroll` is off on the game page, whose sticky tabs sit under the bar.
export default function TopBar({ children, onSearch, hideOnScroll = true }) {
  const { openPicker } = useTeamPicker();
  const search = useCallback(() => (onSearch ? onSearch() : openPicker("browse")), [onSearch, openPicker]);
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);

  useEffect(() => {
    if (!hideOnScroll) return undefined;
    const onScroll = () => {
      const y = window.scrollY;
      setHidden(y > lastY.current && y > 140 && window.innerWidth < 1024);
      lastY.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [hideOnScroll]);

  // "/" opens search, as on most sites
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "/" || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) || e.target.isContentEditable) return;
      e.preventDefault();
      search();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [search]);

  return (
    <header
      className={`sticky top-0 z-30 border-b bg-app pt-[env(safe-area-inset-top)] transition-transform duration-200 motion-reduce:transition-none ${
        hidden ? "-translate-y-full" : ""
      }`}
    >
      <div className="mx-auto flex h-[52px] max-w-[1040px] items-center gap-2 ps-4 pe-2">
        <Link href="/" className="shrink-0 rounded-md text-[18px] font-extrabold">
          סיכומי NBA
        </Link>
        <div className="flex min-w-0 flex-1 justify-center">{children}</div>
        <button
          onClick={search}
          aria-label="חיפוש קבוצה או שחקן"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-surface"
        >
          <Search className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}
