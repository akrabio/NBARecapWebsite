import React from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { exceptionalRows, signed } from "@/components/player/impactFormat";

export default function ImpactHighlights({ rows }) {
  const { high, low } = exceptionalRows(rows);
  if (!high.length && !low.length) return null;
  return (
    <section id="egi-highlights" aria-labelledby="egi-title" className="mt-7 scroll-mt-28 border-t">
      <h2
        id="egi-title"
        className="mt-7 mb-2 flex items-baseline justify-between gap-2 text-[19px] font-extrabold"
      >
        תרומה משוערת למשחק (EGI)
        <small className="text-xs font-medium text-faint">ניסיוני</small>
      </h2>
      {[
        [high, "גבוה במיוחד", "text-good"],
        [low, "נמוך במיוחד", "text-bad"],
      ].map(
        ([group, title, color]) =>
          group.length > 0 && (
            <div key={title} className="mt-2">
              <h3 className={`text-sm font-bold ${color}`}>{title}</h3>
              {group.map((p) => (
                <Link
                  key={p.id}
                  href={p.href}
                  prefetch={false}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-1 hover:bg-surface-2"
                >
                  <span className="flex min-w-0 flex-col items-start text-sm sm:flex-row sm:items-baseline sm:gap-2">
                    <bdi className="font-semibold">{p.name}</bdi>
                    <span className="text-xs text-subtle">
                      {p.team} · {p.minutes.toFixed(1)} דק׳
                    </span>
                  </span>
                  <bdi dir="ltr" className={`text-lg font-bold tabular-nums ${color}`}>
                    {signed(p.score, 1)}
                  </bdi>
                </Link>
              ))}
            </div>
          ),
      )}
      <details className="group text-sm">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 font-semibold text-brand-ink [&::-webkit-details-marker]:hidden">
          איך נבחרו השחקנים?
          <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
        </summary>
        <div className="grid gap-2 text-[13px] leading-relaxed text-body">
          <p>
            המדד מעריך בכמה נקודות התרומה האישית של השחקן הייתה מעל או מתחת לממוצע הליגה בדקות ששיחק. פלוס־מינוס
            רגיל מודד את השינוי בהפרש הקבוצתי באותן דקות.
          </p>
          <p>
            מוצגות עד שתי הופעות מכל קצה של הסולם, לפי ספי 5% העליונים והתחתונים של העונה הסדירה{" "}
            <bdi dir="ltr">2025/26</bdi>. הבחירה נעשית לפני עיגול הציון.
          </p>
          <p>
            המדד מבוסס על פעולות שתועדו. התרומה של הגנה ללא כדור ומסירות שהובילו להחטאה עשויה שלא להיכלל. לחיצה
            על שם השחקן תפתח את המדדים המתקדמים שלו.
          </p>
        </div>
      </details>
    </section>
  );
}
