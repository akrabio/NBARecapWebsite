import Link from "next/link";
import TopBar from "@/components/shell/TopBar";
import Footer from "@/components/Footer";
import { matchupText } from "@/utils/gameUtils";
import { nbaShortHe } from "@/utils/consts";

// A player link for a game that exists, but without that player in its box
// score: point back to the game instead of a dead end.
export default function PlayerMissing({ game }) {
  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="mb-2 text-2xl font-bold">השחקן לא נמצא במשחק הזה</h1>
        <p className="mb-6 text-subtle">ייתכן שהקישור שגוי. הסיכום של המשחק עדיין כאן.</p>
        <Link href={`/game/${game.id}`} className="inline-flex h-11 items-center rounded-full bg-brand px-5 font-bold text-on-brand hover:bg-brand-ink">
          לסיכום: {matchupText(game, (team) => nbaShortHe[team] || team)}
        </Link>
      </main>
      <Footer />
    </>
  );
}
