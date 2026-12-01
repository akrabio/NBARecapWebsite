"use client";

import { useEffect, useState } from "react";
import { prefersReducedMotion } from "./format";

/**
 * Sticky section chips with a scrollspy. The current section is the last one
 * whose top has passed under the sticky bars (an IntersectionObserver over a
 * band at the top of the viewport). Sections set their own scroll-margin-top.
 * @param {{ sections: [id: string, label: string][] }} props
 */
export default function SectionNav({ sections }) {
  const [active, setActive] = useState(sections[0]?.[0]);

  useEffect(() => {
    const els = sections.map(([id]) => document.getElementById(id)).filter(Boolean);
    if (!els.length) return undefined;
    const visible = new Set();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        // Topmost section in the band; past the last one, keep the last.
        const hit = sections.find(([id]) => visible.has(id));
        if (hit) setActive(hit[0]);
      },
      // A band from just under the bars to 55% down the viewport.
      { rootMargin: "-120px 0px -45% 0px" }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [sections]);

  const go = (id) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  };

  return (
    <nav aria-label="חלקי העמוד" className="sticky top-[calc(56px+env(safe-area-inset-top))] z-20 border-b bg-app px-4 py-1 lg:px-0">
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
        {sections.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={active === id ? "true" : undefined}
            onClick={() => go(id)}
            className="group flex h-11 shrink-0 items-center rounded-full focus-visible:outline-3 focus-visible:outline-brand"
          >
            <span className="flex h-9 items-center rounded-full border bg-surface px-3.5 text-[13.5px] font-semibold text-subtle group-aria-[current=true]:border-ink group-aria-[current=true]:bg-ink group-aria-[current=true]:text-app">
              {label}
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}
