"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import TeamLogo from "@/components/ui/TeamLogo";
import { toast } from "@/components/ui/Toast";
import TopBar from "@/components/shell/TopBar";
import Footer from "@/components/Footer";
import RecapBody from "./RecapBody";
import BoxScore from "./BoxScore";
import LineScore from "./LineScore";
import GameOverview, { TextToggle } from "./GameOverview";
import { navState } from "@/lib/navState";
import { getReadingMinutes, parseRecap } from "@/lib/recap";
import { formatNightTitle } from "@/lib/dates";
import { getBoxScore, getGameXfg } from "@/utils/api";
import { buildPlayerIndex } from "./playerLinks";
import { getTags } from "@/utils/gameStory";
import { formatRecord, formatScore, getWinner, matchupText } from "@/utils/gameUtils";
import { nbaEnToHe, nbaShortHe } from "@/utils/consts";

const TABS = [
  ["recap", "סיכום"],
  ["box", "נתונים"],
  ["replay", "שחזור"],
];

// Replay UI + data load on demand: the chunk is requested only when the
// replay tab is first selected (readers who stay in recap/stats never load it).
const ReplayView = dynamic(() => import("./replay/ReplayView"), {
  ssr: false,
  loading: () => <p className="py-10 text-center text-[15px] text-body">טוען שחזור…</p>,
});

const shortName = (team) => nbaShortHe[team] || nbaEnToHe[team] || team;

// One side of the score header: logo and name, the record under the name.
// Stacked under the logo on narrow phones.
function HeroTeam({ team, record, end }) {
  return (
    <div
      className={`flex min-w-0 items-center gap-2.5 max-[520px]:flex-col max-[520px]:gap-1 max-[520px]:text-center ${
        end ? "justify-end text-end max-[520px]:flex-col-reverse" : ""
      }`}
    >
      {!end && <TeamLogo teamName={team} hebrewName={nbaEnToHe[team]} className="!h-11 !w-11 shrink-0" />}
      <div className="min-w-0">
        <b className="block truncate text-[17px] font-bold">{shortName(team)}</b>
        {record && <small className="text-xs text-subtle tabular-nums">{record}</small>}
      </div>
      {end && <TeamLogo teamName={team} hebrewName={nbaEnToHe[team]} className="!h-11 !w-11 shrink-0" />}
    </div>
  );
}

// Away score first (it sits on the away side), the loser's in grey
function Score({ game, className = "" }) {
  const winner = getWinner(game);
  return (
    <div className={`flex items-center gap-2 font-extrabold whitespace-nowrap tabular-nums ${className}`}>
      <span className={winner === "home" ? "text-faint" : ""}>{formatScore(game.away_score)}</span>
      <span className="text-faint">:</span>
      <span className={winner === "away" ? "text-faint" : ""}>{formatScore(game.home_score)}</span>
    </div>
  );
}

// initialTab: "recap" or "box" (from ?tab=box, e.g. the player page's back
// link). Never "replay", so a direct link can't open on a running replay.
export default function GameView({ game, media, initialTab }) {
  const router = useRouter();
  const recap = useMemo(() => parseRecap(game.content), [game.content]);
  // The series tag below already says "playoffs"
  const tags = getTags(game, { omit: recap.series ? ["playoffs"] : [] });
  const [tab, setTab] = useState(initialTab === "box" ? "box" : "recap");
  // Game id whose replay view has been opened; kept mounted (hidden) after.
  const [replayOpenedFor, setReplayOpenedFor] = useState(null);
  // (Game changed while the replay tab is open: adopt it, so it stays mounted.)
  if (tab === "replay" && replayOpenedFor !== game.id) setReplayOpenedFor(game.id);
  const replayMounted = tab === "replay" || replayOpenedFor === game.id;
  const [summary, setSummary] = useState({ status: game.espn_game_id ? "loading" : "missing" });
  const [showLines, setShowLines] = useState(false);
  const [heroVisible, setHeroVisible] = useState(true);
  // Callback ref: the hero unmounts on the replay tab and returns afterwards.
  const [heroEl, setHeroEl] = useState(null);
  const progressRef = useRef(null);
  // Zero-height marker at the tabs' in-flow position. (The sticky tabs' own
  // rect reports the stuck position, so it cannot tell whether they're stuck.)
  const tabsAnchorRef = useRef(null);
  // Set by switchTab: keep the tabs pinned under the top bar after the switch.
  const pinTabsRef = useRef(false);
  // Replay mode: the running replay scoreboard is the only score on the page,
  // so the final-score hero and the top bar's compact final score are hidden.
  const replayMode = tab === "replay";

  // Box-score players by team, so the recap's standout rows can link to player pages.
  const playerIndex = useMemo(() => (summary.status === "ready" ? buildPlayerIndex(summary.boxscore) : null), [summary]);

  // Team xFG for the recap's shot-quality card (hidden while loading fails or the game is live)
  const [xfg, setXfg] = useState({ status: game.espn_game_id ? "loading" : "error" });
  useEffect(() => {
    if (!game.espn_game_id) return;
    let cancelled = false;
    getGameXfg(game.espn_game_id)
      .then((data) => !cancelled && setXfg(data?.teams ? { status: "ready", data } : { status: "error" }))
      .catch(() => !cancelled && setXfg({ status: "error" }));
    return () => {
      cancelled = true;
    };
  }, [game.espn_game_id]);

  // Box score + quarter scores (one ESPN request, shared by both tabs).
  // `boxTry` re-runs it from the box score's "try again".
  const [boxTry, setBoxTry] = useState(0);
  useEffect(() => {
    if (!game.espn_game_id) return;
    let cancelled = false;
    getBoxScore(game.espn_game_id)
      .then((data) => !cancelled && setSummary({ status: "ready", ...data }))
      .catch(() => !cancelled && setSummary({ status: "error" }));
    return () => {
      cancelled = true;
    };
  }, [game.espn_game_id, boxTry]);

  // Compact score in the top bar once the hero scrolls away. Re-attached
  // whenever the hero node mounts (it is absent on the replay tab); the
  // observer's first callback reports the returning hero's real position.
  useEffect(() => {
    if (!heroEl) return undefined;
    const observer = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting), {
      rootMargin: "-52px 0px 0px 0px",
    });
    observer.observe(heroEl);
    return () => {
      observer.disconnect();
      setHeroVisible(true);
    };
  }, [heroEl]);

  // After a tab switch (the hero may have appeared or disappeared above the
  // tabs), keep the tabs pinned under the top bar if they were pinned before.
  useLayoutEffect(() => {
    if (!pinTabsRef.current) return;
    pinTabsRef.current = false;
    // Tabs land right under the top bar: the replay scoreboard (or the recap
    // start) is directly below them, never scrolled away.
    window.scrollTo(0, tabsAnchorRef.current.getBoundingClientRect().top + window.scrollY - 52);
  }, [tab]);

  // Reading progress. Written straight to the bar (no state), so scrolling
  // doesn't re-render the recap.
  useEffect(() => {
    const bar = progressRef.current;
    if (tab !== "recap") {
      bar.style.width = "0";
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.width = `${max > 0 ? Math.min(1, window.scrollY / max) * 100 : 0}%`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [tab]);

  const goBack = () => {
    if (navState.cameFromList) router.back();
    else router.push(`/?date=${game.date}`);
  };

  const share = async () => {
    const url = `${window.location.origin}/game/${game.id}`;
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

  const switchTab = (next) => {
    setTab(next);
    if (next === "replay") setReplayOpenedFor(game.id);
    // Keep the tabs pinned where they are instead of jumping to the top
    // (applied after render, once the header for the new tab is laid out).
    pinTabsRef.current = next !== tab && tabsAnchorRef.current.getBoundingClientRect().top < 52;
  };

  // Arrow keys move between tabs (reversed, since the page is right-to-left).
  const onTabsKeyDown = (e) => {
    const step = { ArrowLeft: 1, ArrowRight: -1, Home: -TABS.length, End: TABS.length }[e.key];
    if (!step) return;
    e.preventDefault();
    const current = TABS.findIndex(([key]) => key === tab);
    const [next] = TABS[Math.min(TABS.length - 1, Math.max(0, current + step))];
    switchTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  const hasLines = summary.status === "ready" && summary.linescores?.length === 2;
  const status = recap.series ? `סדרה ${recap.series}` : game.story?.periods > 4 ? "סיום בהארכה" : "סיום";

  return (
    <div className="min-h-dvh">
      <TopBar hideOnScroll={false}>
        {replayMode ? (
          // Game identity only — never the final result while replaying.
          <div className="flex min-w-0 items-center gap-1.5 text-[13.5px] font-bold">
            <TeamLogo teamName={game.away_team} hebrewName={nbaEnToHe[game.away_team]} alt="" size="xs" />
            <span className="truncate max-[400px]:hidden">{matchupText({ ...game, home_score: null, away_score: null }, shortName)}</span>
            <TeamLogo teamName={game.home_team} hebrewName={nbaEnToHe[game.home_team]} alt="" size="xs" />
          </div>
        ) : (
          <div
            className={`flex items-center gap-2 text-[15px] font-bold transition-opacity duration-200 ${heroVisible ? "pointer-events-none opacity-0" : "opacity-100"}`}
            aria-hidden={heroVisible}
          >
            <TeamLogo teamName={game.away_team} hebrewName={nbaEnToHe[game.away_team]} alt={nbaEnToHe[game.away_team]} size="xs" />
            <span className="hidden min-[720px]:inline">{shortName(game.away_team)}</span>
            <Score game={game} className="!font-bold" />
            <span className="hidden min-[720px]:inline">{shortName(game.home_team)}</span>
            <TeamLogo teamName={game.home_team} hebrewName={nbaEnToHe[game.home_team]} alt={nbaEnToHe[game.home_team]} size="xs" />
          </div>
        )}
      </TopBar>
      <div ref={progressRef} className="fixed top-[calc(52px+env(safe-area-inset-top))] right-0 z-30 h-0.5 w-0 bg-brand" />

      {/* Page heading, outside the hero so it survives the replay tab (which
          names the teams only — the result is not revealed while replaying). */}
      <h1 className="sr-only">
        {matchupText(replayMode ? { ...game, home_score: null, away_score: null } : game, (team) => nbaEnToHe[team] || team)}
      </h1>

      <div className="mx-auto max-w-[1040px] px-4">
        <button onClick={goBack} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-subtle hover:text-ink">
          › כל המשחקים
        </button>

        {/* Score header. Not rendered on the replay tab: the running replay
            scoreboard replaces it. */}
        {!replayMode && (
          <section ref={setHeroEl} className="pt-1.5 pb-1" aria-label="תוצאה">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5">
              <HeroTeam team={game.away_team} record={formatRecord(game.title, game.away_team)} />
              <Score game={game} className="text-[34px] leading-none min-[521px]:text-[40px] lg:text-[52px]" />
              <HeroTeam team={game.home_team} record={formatRecord(game.title, game.home_team)} end />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-3.5 py-2 text-[13px] text-subtle">
              <span>
                {formatNightTitle(game.date)} · {status}
              </span>
              {tags.map((tag) => (
                <span key={tag.key + tag.label} className="tag !text-[13px]">
                  {tag.label}
                </span>
              ))}
              {hasLines && (
                <TextToggle open={showLines} onClick={() => setShowLines(!showLines)}>
                  לפי רבעים
                </TextToggle>
              )}
              <button onClick={share} className="min-h-10 text-sm font-bold text-brand-ink hover:underline hover:underline-offset-4">
                שיתוף
              </button>
            </div>
            {hasLines && showLines && <LineScore game={game} linescores={summary.linescores} />}
          </section>
        )}
      </div>

      {/* Tabs */}
      <div ref={tabsAnchorRef} aria-hidden="true" />
      <div className="sticky top-[calc(52px+env(safe-area-inset-top))] z-20 border-b bg-app">
        <div className="mx-auto flex max-w-[1040px] px-4" role="tablist" aria-label="תוכן המשחק" onKeyDown={onTabsKeyDown}>
          {TABS.map(([key, label]) => (
            <button
              key={key}
              id={`tab-${key}`}
              role="tab"
              aria-selected={tab === key}
              aria-controls={key === "replay" ? "game-tabpanel-replay" : "game-tabpanel"}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => switchTab(key)}
              className={`-mb-px h-[46px] flex-1 border-b-2 text-[14.5px] hover:text-ink ${
                tab === key ? "border-brand font-bold text-ink" : "border-transparent font-medium text-subtle"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        id="game-tabpanel"
        role="tabpanel"
        aria-labelledby={tab === "box" ? "tab-box" : "tab-recap"}
        hidden={tab === "replay"}
        className={`mx-auto px-4 pb-[calc(40px+env(safe-area-inset-bottom))] ${tab === "box" ? "max-w-[680px] pt-4" : "max-w-[1040px]"}`}
      >
        {/* Explicit per-tab content. Kept in the DOM (empty, hidden) on the replay
            tab so every tab's aria-controls resolves; replay content lives only in
            #game-tabpanel-replay and can never render the final box score. */}
        {tab === "recap" && (
          <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-10">
            <GameOverview game={game} xfg={xfg} players={playerIndex} />
            <article className="max-w-[680px]">
              {game.headline && (
                <h2 className="mt-[18px] mb-2 text-[clamp(23px,5.2vw,30px)] leading-tight font-bold text-balance">{game.headline}</h2>
              )}
              {game.one_liner && <p className="mb-1.5 text-[17px] leading-relaxed text-body">{game.one_liner}</p>}
              <div className="mb-3.5 text-xs text-faint">{getReadingMinutes(game.content)} דק׳ קריאה</div>
              <RecapBody game={game} recap={recap} media={media} />
            </article>
          </div>
        )}
        {tab === "box" && (
          <BoxScore
            game={game}
            summary={summary}
            onRetry={() => {
              setSummary({ status: "loading" });
              setBoxTry((n) => n + 1);
            }}
          />
        )}
      </div>

      {/* Always present (empty until first opened) so aria-controls resolves */}
      <div
        id="game-tabpanel-replay"
        role="tabpanel"
        aria-labelledby="tab-replay"
        hidden={tab !== "replay"}
        inert={tab !== "replay"}
        // Wider than recap/stats: the replay uses the pane, and picks
        // side-by-side team tables from its own measured width (lib/replay/layout.js).
        className="mx-auto max-w-[1100px] px-4 pt-4 pb-[calc(40px+env(safe-area-inset-bottom))]"
      >
        {replayMounted && <ReplayView key={game.id} game={game} active={tab === "replay"} onSelectTab={switchTab} />}
      </div>
      {tab !== "replay" && <Footer />}
    </div>
  );
}
