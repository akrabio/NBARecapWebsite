"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/Toast";
import { navState } from "@/lib/navState";
import { getSeasonAverages } from "@/utils/api";
import { getTeamColors } from "@/utils/teamColors";
import PlayerHero, { PlayerBarIdentity } from "./PlayerHero";
import TopBar from "@/components/shell/TopBar";
import Footer from "@/components/Footer";
import PlayerLine from "./PlayerLine";
import PlayerStatGrid from "./PlayerStatGrid";
import ShotChart from "./ShotChart";
import ShotDetail from "./ShotDetail";
import ShotList from "./ShotList";
import ShotQuality from "./ShotQuality";
import AdvancedGrid from "./AdvancedGrid";
import MinutesTimeline from "./MinutesTimeline";
import MoreFromGame from "./MoreFromGame";
import SectionNav from "./SectionNav";
import { teamShortHe } from "./teams";

const SECTIONS = [
  ["stats", "סטטיסטיקה"],
  ["shots", "מפת זריקות"],
  ["adv", "מתקדם"],
  ["mins", "דקות ורבעים"],
];

const BAR_HEIGHT = 52;

/**
 * Season averages before this game, fetched after mount (plan §6). Returns
 * { status: "loading" | "ready" | "error", data }. Aborted on unmount or a
 * player change; a late response for an earlier player is ignored (the state
 * is keyed by request).
 */
export function useSeasonAverages(data) {
  const { player, season, espnGameId, gameDate, line } = data;
  const enabled = Boolean(line && season?.year && (season.type === 2 || season.type === 3) && espnGameId && gameDate);
  const key = enabled ? [player.id, season.year, season.type, espnGameId, gameDate].join("|") : null;
  const [state, setState] = useState({ key: null, status: "loading", data: null });

  useEffect(() => {
    if (!key) return undefined;
    const [id, year, type, before, date] = key.split("|");
    const controller = new AbortController();
    getSeasonAverages(id, { season: year, type, before, date }, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setState({ key, status: "ready", data: result });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, status: "error", data: null });
      });
    return () => controller.abort();
  }, [key]);

  if (!key) return { status: "error", data: null };
  return state.key === key ? state : { status: "loading", data: null };
}

function Section({ id, title, note, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-[120px]">
      <h2 id={`${id}-title`} className="mt-[18px] mb-2.5 flex items-baseline justify-between gap-2 text-lg font-bold">
        {title}
        {note && <small className="text-xs font-medium text-faint">{note}</small>}
      </h2>
      {children}
    </section>
  );
}

const panel = "rounded-[10px] border p-3.5";

/**
 * Player game page shell. Owns the selected shot and the map mode; loads the
 * season averages after the first render. `data` is the compact payload from
 * lib/player/build.js; `gameId` is the recap's id (for links).
 */
export default function PlayerGameView({ data, gameId, impact = null }) {
  const router = useRouter();
  const { player, team, line, advanced, shots, zones, periods, stints, coverage, others } = data;
  const opponent = useMemo(() => ({ ...data.opponent, color: getTeamColors(data.opponent.name).primary }), [data.opponent]);
  const dnp = player.didNotPlay || !line;
  const season = useSeasonAverages(data);

  const [selectedShotId, setSelectedShotId] = useState(null);
  const [mapMode, setMapMode] = useState("shots");
  const [heroEl, setHeroEl] = useState(null);
  const [heroVisible, setHeroVisible] = useState(true);

  // Solid top bar once the hero has scrolled under it (GameView's technique).
  useEffect(() => {
    if (!heroEl) return undefined;
    const observer = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting), {
      rootMargin: `-${BAR_HEIGHT + 120}px 0px 0px 0px`,
    });
    observer.observe(heroEl);
    return () => observer.disconnect();
  }, [heroEl]);

  const goBack = () => {
    if (navState.cameFromGame) router.back();
    else router.push(`/game/${gameId}?tab=box`);
  };

  const share = async () => {
    const url = `${window.location.origin}/game/${gameId}/player/${player.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: document.title, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast("הקישור הועתק");
      }
    } catch (error) {
      if (error?.name !== "AbortError") toast("לא ניתן לשתף כרגע");
    }
  };

  // xFG for this player's shots (server-computed; null hides every xFG piece).
  const xfgById = data.xfg?.byPlayId ?? null;
  const selectShot = (id) => {
    setSelectedShotId((prev) => (prev === id ? null : id));
    // The bubble lives on the shot views; the difficulty view stays as it is.
    setMapMode((m) => (m === "zones" ? "shots" : m));
  };
  const clearShot = useCallback(() => setSelectedShotId(null), []);
  const changeMode = (mode) => {
    setMapMode(mode);
    if (mode === "zones") setSelectedShotId(null);
  };
  const selectedShot = shots.find((s) => s.playId === selectedShotId) || null;
  // "ווריורס 116, קאבלירס 106": the game, winner first
  const backLabel = [team, opponent]
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .map((t) => `${teamShortHe(t.name)} ${t.score ?? ""}`.trim())
    .join(", ");

  const more = (
    <Section id="more" title="עוד מהמשחק">
      <MoreFromGame gameId={gameId} others={others} team={team} opponent={opponent} />
    </Section>
  );

  return (
    <div className="min-h-dvh">
      <TopBar>
        <PlayerBarIdentity player={player} team={team} line={line} show={!heroVisible} />
      </TopBar>

      <div className="mx-auto max-w-[1040px] px-4 lg:px-6">
        <button onClick={goBack} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-subtle hover:text-ink">
          › {backLabel}
        </button>
      </div>

      <div className="mx-auto max-w-[1040px] lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-7 lg:px-6">
        <div className="lg:sticky lg:top-[64px]">
          <PlayerHero ref={setHeroEl} player={player} team={team} opponent={opponent} advanced={advanced} onShare={share} />
          {!dnp && (
            <div className="px-4 lg:px-0">
              <PlayerLine line={line} season={season} />
            </div>
          )}
        </div>

        <div className="min-w-0">
          {dnp ? (
            <div className="grid gap-[22px] px-4 pt-4 pb-[calc(40px+env(safe-area-inset-bottom))] lg:px-0 lg:pt-0">
              <div className={`${panel} text-center`}>
                <p className="text-lg font-bold">לא שיחק במשחק הזה</p>
                <p className="mt-1 text-sm text-subtle tabular-nums">{backLabel}</p>
              </div>
              {more}
            </div>
          ) : (
            <>
              <SectionNav sections={SECTIONS} />
              <div className="grid grid-cols-[minmax(0,1fr)] gap-[22px] px-4 pb-[calc(40px+env(safe-area-inset-bottom))] lg:px-0">
                <Section id="stats" title="כל המספרים" note={`${line.min ?? 0} דקות · ${player.starter ? "פותח" : "ספסל"}`}>
                  <PlayerStatGrid line={line} season={season} />
                </Section>

                <Section id="shots" title="מפת זריקות" note={shots.length ? "לחצו על זריקה" : null}>
                  <div className={panel}>
                    <ShotChart
                      shots={shots}
                      zones={zones}
                      mode={mapMode}
                      onModeChange={changeMode}
                      selectedId={selectedShotId}
                      onSelect={selectShot}
                      onClear={clearShot}
                      teamColor={team.color}
                      xfg={xfgById}
                      coverage={coverage}
                      line={line}
                      leagueZones={data.league?.zones}
                    />
                    <ShotQuality xfg={data.xfg} line={line} season={season} leagueFt={data.league.ft} />
                    <ShotDetail shot={selectedShot} xfg={selectedShot ? xfgById?.[selectedShot.playId] : null} />
                    {shots.length > 0 && <ShotList shots={shots} selectedId={selectedShotId} onSelect={selectShot} xfg={xfgById} />}
                  </div>
                </Section>

                <Section id="adv" title="מדדים מתקדמים" note="הקו = ממוצע ליגה">
                  <AdvancedGrid impact={impact} advanced={advanced} line={line} teamScore={team.score} league={data.league} />
                </Section>

                <Section id="mins" title="דקות ורבעים" note={stints ? "+/- לכל קטע" : null}>
                  <div className={panel}>
                    <MinutesTimeline
                      stints={stints}
                      periods={periods}
                      teamColor={team.color}
                      playerName={player.shortName || player.name}
                      teamName={teamShortHe(team.name)}
                    />
                  </div>
                </Section>

                {more}
              </div>
            </>
          )}
        </div>
      </div>
      <Footer />
    </div>
  );
}
