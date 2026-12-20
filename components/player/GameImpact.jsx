"use client";

import React, { useEffect, useState } from "react";
import ImpactComparison from "./ImpactComparison";
import { ChevronDown } from "lucide-react";
import { bands, bandIndex, scalePosition, scaleStops, signed } from "./impactFormat";

const labels = {
  shooting: "זריקות מהשדה",
  assist: "מסירות שהובילו לסל",
  turnover: "איבודים ביחס לעומס",
  line: "עונשין וסחיטת עבירות",
  boards: "ריבאונדים",
  defense: "חטיפות, חסימות ועבירות",
};

function reading(score) {
  const n = Math.round(Math.abs(score));
  if (!n) return "לפי המודל, התרומה במשחק הזה הייתה קרובה לממוצע הליגה.";
  const amount = n === 1 ? "כנקודה אחת" : n === 2 ? "כשתי נקודות" : `כ־${n} נקודות`;
  return `לפי המודל, הפעולות של השחקן היו שוות לקבוצה ${amount} ${score > 0 ? "מעל ממוצע" : "מתחת לממוצע"} הליגה בדקות ששיחק.`;
}

export default function GameImpact({ entry, rows: players, playerId }) {
  if (!entry) return null;
  const { score, minutes, parts } = entry;
  const active = bandIndex(score);
  const rows = Object.entries(parts ?? {}).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const scale = Math.max(1, ...rows.map(([, value]) => Math.abs(value)));
  return (
    <details dir="rtl" className="group col-span-2 min-w-0 rounded-[10px] border">
      <summary className="grid cursor-pointer list-none gap-1.5 rounded-[10px] p-3 focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        <span className="flex items-center justify-between gap-2 text-[12.5px] font-semibold text-subtle">
          <span>
            <bdi>EGI</bdi> · תרומה משוערת למשחק
          </span>
          <span className="text-[11.5px] font-normal">ניסיוני</span>
        </span>
        <span className="flex items-baseline gap-2">
          <bdi dir="ltr" className="text-2xl leading-none font-bold tabular-nums">
            {signed(score, 1)}
          </bdi>
          <span className="text-sm font-semibold">{bands[active]}</span>
          <span className="ms-auto flex items-center gap-1 text-xs font-semibold text-brand-ink">
            <span className="group-open:hidden">הסבר והשוואה</span>
            <span className="hidden group-open:inline">סגירה</span>
            <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
          </span>
        </span>
        <span dir="ltr" aria-hidden="true" className="relative mt-1 flex h-1.5 rounded-full">
          {["bg-bad", "bg-bad/45", "bg-subtle/30", "bg-good/45", "bg-good"].map((color, i) => (
            <span
              key={color}
              className={`first:rounded-l-full last:rounded-r-full ${color}`}
              style={{ width: `${scaleStops[i + 1] - scaleStops[i]}%` }}
            />
          ))}
          <span className="absolute -inset-y-0.5 left-1/2 w-px bg-ink/60" />
          <span
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink ring-1 ring-ink"
            style={{ left: `${scalePosition(score)}%` }}
          />
        </span>
        <span
          dir="ltr"
          aria-hidden="true"
          className="grid grid-cols-3 text-[11.5px] leading-snug text-faint tabular-nums"
        >
          <span>≤−10</span>
          <span className="text-center">0</span>
          <span className="text-right">≥+10</span>
        </span>
        {minutes < 12 && (
          <span className="text-xs text-subtle">פחות מ־12 דקות משחק. כדאי לפרש את הציון בזהירות.</span>
        )}
      </summary>
      <div className="mx-3 grid gap-2 border-t py-3 text-sm leading-relaxed text-body">
        <p className="font-semibold text-ink">{reading(score)}</p>
        <p>
          העיגול מסמן את הציון. אפס הוא ממוצע הליגה לדקות ששיחק השחקן. באיבודים מובא בחשבון גם מספר המהלכים שבהם
          היה מעורב.
        </p>
        <p>
          הצבעים מסמנים חמש דרגות, מחלש ועד מצוין. כ־5% מההופעות בעונה הסדירה <bdi dir="ltr">2025/26</bdi> דורגו
          כמצוינות. הדירוג נקבע לפני העיגול.
        </p>
        {players?.length > 1 && <ImpactComparison rows={players} playerId={playerId} />}
        {rows.length > 0 && (
          <>
            <h4 className="mt-1 font-bold text-ink">מה השפיע על הציון?</h4>
            <dl className="my-2 grid gap-2 text-sm">
              {rows.map(([key, value]) => (
                <div key={key} className="grid grid-cols-[minmax(0,1fr)_32%_3rem] items-center gap-2">
                  <dt>{labels[key]}</dt>
                  <dd className="contents">
                    <span aria-hidden="true" className="relative h-2 rounded-sm bg-surface-2" dir="ltr">
                      <span className="absolute inset-y-0 left-1/2 w-px bg-subtle" />
                      <span
                        className={`absolute inset-y-0 rounded-sm ${value >= 0 ? "left-1/2 bg-good" : "right-1/2 bg-bad"}`}
                        style={{ width: `${(50 * Math.abs(value)) / scale}%` }}
                      />
                    </span>
                    <bdi dir="ltr" className="text-right font-bold tabular-nums">
                      {signed(value, 1)}
                    </bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-xs leading-relaxed text-subtle">
              כל רכיב מוצג ביחס לממוצע. למשל, פחות איבודים מהצפוי יכולים להוסיף נקודות. הסכום עשוי להשתנות מעט
              בגלל עיגול.
            </p>
          </>
        )}
        <p>
          המודל מעריך כמה נקודות צפויות עד סוף ההתקפה ובודק איך כל פעולה משנה את ההערכה. למשל, המוסר והקולע
          יכולים לחלוק קרדיט על סל.
        </p>
        <p>
          פלוס־מינוס מודד את השינוי בהפרש הקבוצתי כשהשחקן על המגרש. <bdi>Game Score</bdi> משקלל את נתוני המשחק
          לפי נוסחה קבועה. <bdi>EGI</bdi> מתחשב גם בהקשר של המהלך.
        </p>
        <p className="text-xs text-subtle">
          יומני המהלכים של <bdi>NBA</bdi> ו־<bdi>ESPN</bdi> לא תמיד מתעדים מסירה שהובילה להחטאה, חסימה ללא כדור
          או הגנה שמנעה זריקה.
        </p>
      </div>
    </details>
  );
}

// The surrounding page is cached. Refresh EGI independently so a later hold wins.
export function PlayerImpact({ gameId, playerId }) {
  const [impact, setImpact] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/egi/" + gameId + "?player=" + playerId, { cache: "no-store", signal: controller.signal })
      .then(response => response.status === 200 ? response.json() : null)
      .then(result => {
        if (!controller.signal.aborted) setImpact(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setImpact(null);
      });
    return () => controller.abort();
  }, [gameId, playerId]);
  return impact ? <GameImpact entry={impact.entry} rows={impact.rows} playerId={playerId} /> : null;
}
