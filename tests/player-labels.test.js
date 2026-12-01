import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { periodLabel, SHOT_LABELS, shotTypeLabel } from "@/lib/player/labels";

describe("shotTypeLabel", () => {
  it.each([
    ["Driving Layup Shot", 2, "לייאפ"],
    ["Driving Finger Roll Layup", 2, "לייאפ"],
    ["Layup Driving Reverse", 2, "לייאפ"],
    ["Tip Shot", 2, "לייאפ"],
    ["Alley Oop Dunk Shot", 2, "הטבעה"],
    ["Putback Dunk Shot", 2, "הטבעה"],
    ["Driving Floating Bank Jump Shot", 2, "פלואטר"],
    ["Floating Jump Shot", 2, "פלואטר"],
    ["Turnaround Hook Shot", 2, "הוק"],
    ["Hook Driving Bank", 2, "הוק"],
    ["Pullup Jump Shot", 2, "זריקה מהקפצה"],
    ["Turnaround Fadeaway Bank Jump Shot", 2, "זריקה מהקפצה"],
    ["Jump Shot Bank", 2, "זריקה מהקפצה"],
    ["Jump Shot", 3, "שלשה"],
    ["Step Back Jump Shot", 3, "שלשה"],
    ["Heave Jump Shot", 3, "שלשה"],
    ["Free Throw - 1 of 2", 1, "עונשין"],
  ])("%s (%i) → %s", (text, value, label) => {
    expect(shotTypeLabel(text, value)).toBe(label);
  });

  it("falls back for unknown types", () => {
    expect(shotTypeLabel("Something New", 2)).toBe("זריקה");
    expect(shotTypeLabel("Something New", 3)).toBe("שלשה");
    expect(shotTypeLabel(undefined, 2)).toBe("זריקה");
  });

  it("labels every field-goal type in the replay fixtures without falling back", () => {
    const manifest = JSON.parse(readFileSync("tests/fixtures/replay/manifest.json", "utf8"));
    const known = new Set(Object.values(SHOT_LABELS).filter((l) => l !== SHOT_LABELS.two));
    for (const id of Object.keys(manifest.fixtures)) {
      const { plays = [] } = JSON.parse(readFileSync(`tests/fixtures/replay/${id}.json`, "utf8"));
      for (const p of plays) {
        if (!p.shootingPlay || /free throw/i.test(p.type?.text)) continue;
        expect(known.has(shotTypeLabel(p.type.text, 2)), p.type.text).toBe(true);
      }
    }
  });
});

describe("periodLabel", () => {
  it("names quarters and overtimes", () => {
    expect([1, 2, 3, 4].map(periodLabel)).toEqual(["רבע 1", "רבע 2", "רבע 3", "רבע 4"]);
    expect(periodLabel(5)).toBe("הארכה");
    expect(periodLabel(6)).toBe("הארכה 2");
    expect(periodLabel(0)).toBeNull();
  });
});
