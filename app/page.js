import { redirect } from "next/navigation";
import Footer from "@/components/Footer";
import DatePager from "@/components/games/DatePager";
import GamesList from "@/components/games/GamesList";
import TeamBar from "@/components/games/TeamBar";
import { TeamPickerProvider } from "@/components/games/TeamPicker";
import TopBar from "@/components/shell/TopBar";
import { NavigationProvider, PendingFade } from "@/components/NavigationProvider";
import { getBrowseData } from "@/lib/browse";
import { readFavorite } from "@/lib/favorite-server";
import { warmGames } from "@/lib/games";
import { todayKey } from "@/lib/dates";
import { nbaEnToHe } from "@/utils/consts";

export default async function Home({ searchParams }) {
  const params = await searchParams;

  // Old shared links were /?game=<id>; games now have their own page.
  if (params.game) redirect(`/game/${encodeURIComponent(params.game)}`);

  const today = todayKey();
  const team = nbaEnToHe[params.team] ? params.team : null;
  const { favorite, showPrompt } = await readFavorite();
  const data = await getBrowseData({ date: params.date, team, favorite, today });

  // Readers pick a game from this list next; get each one ready meanwhile.
  warmGames(data.ordered);

  return (
    <NavigationProvider>
      <TeamPickerProvider favorite={favorite}>
        <TopBar />
        <main className="mx-auto max-w-[1040px] px-4">
          {team ? (
            <TeamBar team={team} count={data.games.length} />
          ) : (
            <DatePager date={data.date} count={data.missing ? null : data.ordered.length} {...data.pager} />
          )}
          <PendingFade>
            <GamesList data={data} favorite={favorite} showPrompt={showPrompt} />
          </PendingFade>
        </main>
        <Footer />
      </TeamPickerProvider>
    </NavigationProvider>
  );
}
