import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SUMMARY_REVALIDATE } from "@/lib/espn";

// Segment config must be a literal, so it can't import SUMMARY_REVALIDATE.
// Keep the player page's ISR period aligned with the summary's data cache.
describe("player page segment config", () => {
  const source = readFileSync(new URL("../app/game/[id]/player/[playerId]/page.js", import.meta.url), "utf8");

  it("revalidates on the ESPN summary's period", () => {
    const match = /export const revalidate = (\d+);/.exec(source);
    expect(match).not.toBeNull();
    expect(Number(match[1])).toBe(SUMMARY_REVALIDATE);
  });

  it("generates pages on demand (empty generateStaticParams)", () => {
    expect(source).toMatch(/export async function generateStaticParams\(\) \{\s*return \[\];\s*\}/);
  });
});
