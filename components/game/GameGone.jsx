import Link from "next/link";
import PageShell from "@/components/shell/PageShell";
import Footer from "@/components/Footer";
import { formatDayMonth, shiftDateKey, toDateKey } from "@/lib/dates";

// Recaps are kept two weeks, so old shared links are common. A recap id is a
// Mongo ObjectId, which carries the time the recap was written: the morning
// (Israel) after the US game date.
const KEPT_DAYS = 13;

// The game date an expired recap id points to, or null if it isn't one
export function goneGameDate(id) {
  if (!/^[a-f0-9]{24}$/i.test(id || "")) return null;
  const written = new Date(parseInt(id.slice(0, 8), 16) * 1000);
  if (Number.isNaN(written.getTime()) || Date.now() - written.getTime() < KEPT_DAYS * 86400000) return null;
  return shiftDateKey(toDateKey(written), -1);
}

export default function GameGone({ date }) {
  return (
    <PageShell>
      <main className="mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="mb-2 text-2xl font-bold">הסיכום מ־{formatDayMonth(date)} כבר לא באתר</h1>
        <p className="mb-6 text-subtle">אנחנו שומרים את הסיכומים שבועיים אחורה.</p>
        <Link href="/" className="inline-flex h-11 items-center rounded-full bg-brand px-5 font-bold text-on-brand hover:bg-brand-ink">
          למשחקי הלילה
        </Link>
      </main>
      <Footer />
    </PageShell>
  );
}
