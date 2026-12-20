"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowUpDown, X } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import { signed } from "./impactFormat";

export default function ImpactComparison({ rows, playerId }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      title="השוואת EGI במשחק"
      trigger={
        <button
          type="button"
          className="flex min-h-11 items-center justify-center gap-2 rounded-[10px] border text-sm font-bold text-brand-ink hover:bg-surface-2"
        >
          <ArrowUpDown size={16} aria-hidden="true" />
          השוואה לשאר השחקנים במשחק
        </button>
      }
    >
      <button
        type="button"
        aria-label="סגירת ההשוואה"
        onClick={() => setOpen(false)}
        className="absolute end-2 top-1 grid size-11 place-items-center rounded-full hover:bg-surface-2"
      >
        <X size={18} aria-hidden="true" />
      </button>
      <div className="mx-4 grid grid-cols-[1fr_3rem_3.5rem] gap-2 border-b py-2 text-xs font-semibold text-subtle">
        <span>שחקן וקבוצה</span>
        <span className="text-center">דקות</span>
        <span className="text-end">EGI</span>
      </div>
      <ol
        className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-3"
        aria-label="שחקני שתי הקבוצות לפי ציון"
      >
        {rows.map((p) => (
          <li key={p.id}>
            <Link
              href={p.href}
              prefetch={false}
              onClick={() => setOpen(false)}
              aria-current={p.id === String(playerId) ? "page" : undefined}
              className="grid min-h-12 grid-cols-[minmax(0,1fr)_3rem_3.5rem] items-center gap-2 rounded-lg px-1 py-1 text-sm tabular-nums hover:bg-surface-2 aria-[current=page]:bg-surface-2 aria-[current=page]:text-brand-ink"
            >
              <span className="min-w-0">
                <bdi className="block truncate font-semibold">{p.name}</bdi>
                <span className="block text-xs text-subtle">
                  {p.team}
                  {p.id === String(playerId) && " · השחקן הנבחר"}
                </span>
              </span>
              <span className="text-center text-subtle">{p.minutes.toFixed(1)}</span>
              <bdi dir="ltr" className="text-left font-bold">
                {signed(p.score, 1)}
              </bdi>
            </Link>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
