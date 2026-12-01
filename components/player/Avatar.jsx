"use client";

import { useState } from "react";

/** "LeBron James" → "LJ". */
export function initials(name) {
  return (name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

/**
 * Ref callback for an <img>: an image that failed before hydration never
 * fires onError, so check it once it is attached.
 */
export const catchEarlyError = (setFailed) => (img) => {
  if (img?.complete && img.naturalWidth === 0) setFailed(true);
};

/**
 * ESPN's full headshots are 1040×760 PNGs (~200 KB). For small avatars, ask
 * ESPN's image combiner for a resized copy (2× the CSS size).
 */
export function smallHeadshot(src, cssPx) {
  const m = /^https:\/\/a\.espncdn\.com(\/i\/headshots\/[^?]+\.png)$/.exec(src || "");
  if (!m) return src;
  const w = Math.round(cssPx * 2 * (1040 / 760));
  return `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${w}&h=${cssPx * 2}`;
}

/**
 * Round headshot over a team-tinted circle with initials underneath, so a
 * missing or broken photo still reads as the player.
 * Lazy: below the fold or in the scrolled-in bar, so it loads after hydration.
 * @param {{ name: string, src?: string|null, color?: string, size?: number, className?: string }} props
 */
export default function Avatar({ name, src, color, size = 56, className = "size-14 text-base" }) {
  const [failed, setFailed] = useState(false);

  return (
    <span
      className={`relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full ${className}`}
      style={{
        background: `radial-gradient(circle at 50% 120%, color-mix(in srgb, ${color || "var(--brand)"} 55%, transparent), color-mix(in srgb, ${color || "var(--brand)"} 18%, var(--surface-2)))`,
      }}
      aria-hidden="true"
    >
      <span className="font-extrabold text-ink/70">{initials(name)}</span>
      {src && !failed && (
        <img
          src={smallHeadshot(src, size)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover object-[50%_12%]"
        />
      )}
    </span>
  );
}
