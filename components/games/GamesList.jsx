import { GameCard } from "./GameCard";
import EmptyDay from "./EmptyDay";
import { FavoritePrompt, FavoriteTitle } from "./FavoriteTeam";
import FavoriteCard from "./FavoriteCard";
import NightBrief from "./NightBrief";
import PendingNote from "./PendingNote";
import SectionTitle from "./SectionTitle";
import ShootingVsExpected from "./ShootingVsExpected";
import Standouts from "./Standouts";
import StandingsSheet from "./StandingsSheet";
import TableMoves from "./TableMoves";

const Cards = ({ games, showDate }) => (
  <div className="grid gap-2.5 min-[720px]:grid-cols-2 lg:grid-cols-3">
    {games.map((game) => (
      <GameCard key={game.id} game={game} showDate={showDate} />
    ))}
  </div>
);

// The home page under the pager: my team, the night brief, the standouts,
// the table, then every game. Or a team's recent games.
export default function GamesList({ data, favorite, showPrompt }) {
  if (data.mode === "team") {
    if (data.games.length === 0) return <EmptyDay message="לא נמצאו סיכומים לקבוצה הזו" />;
    return <Cards games={data.games} showDate />;
  }

  if (data.ordered.length === 0) {
    return (
      <EmptyDay previousDate={data.previousDate} message={data.missing ? "הסיכומים של הלילה הזה חסרים" : undefined} />
    );
  }

  const {
    favoriteGame,
    favoriteRecent,
    favoriteStanding,
    standings,
    nextGame,
    summary,
    standouts,
    moves,
    shooting,
    others,
  } = data;
  return (
    <>
      {data.pending && <PendingNote count={data.pending.count} />}
      {favorite && (
        <section className="mt-2">
          <FavoriteTitle />
          <FavoriteCard
            team={favorite}
            game={favoriteGame}
            recent={favoriteRecent}
            standing={favoriteStanding}
            nextGame={nextGame}
            date={data.date}
          />
        </section>
      )}
      {summary.show && <NightBrief summary={summary} progress={data.progress} />}

      {standouts.length > 1 && (
        <section aria-labelledby="standouts">
          <SectionTitle id="standouts" title="הבולטים" />
          <Standouts items={standouts} />
        </section>
      )}

      {(shooting || standings) && (
        <div className="min-[900px]:grid min-[900px]:grid-cols-[1.1fr_1fr] min-[900px]:gap-8">
          {shooting && (
            <section aria-labelledby="shooting">
              <SectionTitle id="shooting" title="קליעה מול הצפי" aside="לפי איכות הזריקות (xFG)" />
              <ShootingVsExpected data={shooting} />
            </section>
          )}
          {standings && (
            <section
              aria-labelledby="table-moves"
              className={shooting ? "" : "min-[900px]:col-span-2 min-[900px]:max-w-[520px]"}
            >
              <SectionTitle id="table-moves" title={moves.length ? "מה השתנה בטבלה" : "טבלת הליגה"} />
              {moves.length > 0 && <TableMoves rows={moves} />}
              <StandingsSheet standings={standings} favorite={favorite} />
            </section>
          )}
        </div>
      )}

      {showPrompt && (
        <div className="mt-6">
          <FavoritePrompt />
        </div>
      )}
      {others.length > 0 && (
        <section aria-labelledby="all-games">
          <SectionTitle id="all-games" title={favorite ? "שאר המשחקים" : "כל המשחקים"} />
          <Cards games={others} />
        </section>
      )}
    </>
  );
}
