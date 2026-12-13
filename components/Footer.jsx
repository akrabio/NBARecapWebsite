"use client";

import { useSyncExternalStore } from "react";
import { THEMES, applyTheme, readTheme, saveTheme, subscribeTheme } from "@/lib/theme";

const LABELS = { auto: "לפי המכשיר", light: "בהיר", dark: "כהה" };

// Colour theme (DESIGN.md §7: moved out of the bar). The choice is kept per
// device and applied before paint by the script in app/layout.js.
function ThemeChoice() {
  // The saved choice lives in localStorage; the server renders "auto".
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "auto");
  return (
    <div role="radiogroup" aria-label="ערכת צבעים" className="flex rounded-full border p-0.5 text-[13px]">
      {THEMES.map((key) => (
        <button
          key={key}
          role="radio"
          aria-checked={theme === key}
          onClick={() => {
            applyTheme(key);
            saveTheme(key);
          }}
          className={`h-9 rounded-full px-3.5 ${theme === key ? "bg-surface-2 font-bold text-ink" : "text-subtle hover:text-ink"}`}
        >
          {LABELS[key]}
        </button>
      ))}
    </div>
  );
}

export default function Footer() {
  return (
    <footer className="mx-auto mt-10 flex max-w-[1040px] flex-col items-center gap-3 border-t px-4 pt-6 pb-[calc(32px+env(safe-area-inset-bottom))] text-center">
      <ThemeChoice />
      <a
        href="https://x.com/NRecaps84077"
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-11 items-center gap-2 rounded-full px-3 text-sm text-subtle hover:text-ink"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
        עקבו אחרינו ב־X
      </a>
      <p className="text-xs text-faint">© {new Date().getFullYear()} סיכומי NBA בעברית</p>
    </footer>
  );
}
