"use client";

import { useNavigation } from "@/components/NavigationProvider";

// The pager above already shows the date.
export default function EmptyDay({ previousDate, message }) {
  const { navigate } = useNavigation();

  return (
    <div className="px-2 py-14 text-center leading-relaxed text-subtle">
      <b className="mb-1.5 block text-[19px] font-bold text-ink">{message || "אין משחקים ביום הזה"}</b>
      {previousDate && (
        <div>
          <button
            onClick={() => navigate(`/?date=${previousDate}`)}
            className="mt-4 h-11 rounded-full border px-5 font-bold text-ink hover:bg-surface"
          >
            ליום המשחקים הקודם
          </button>
        </div>
      )}
    </div>
  );
}
