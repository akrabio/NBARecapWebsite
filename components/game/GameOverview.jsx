"use client";

import { useState } from "react";
import Link from "next/link";
import WinProbStrip from "@/components/ui/WinProbStrip";
import { headshotSrc } from "@/components/player/headshotSrc";
import { navState } from "@/lib/navState";
import { STORY_STEP } from "@/lib/story";
import { getLowPoint } from "@/utils/gameStory";
import { getWinner } from "@/utils/gameUtils";
import { nbaShortHe } from "@/utils/consts";
import { findPlayerId } from "./playerLinks";
import { xfgVerdict } from "./xfgVerdict";

const short = (team) => nbaShortHe[team] || team;
// The game page's chart colours (DESIGN.md §3, open point): away in ink, home in brand red
export const FLOW_PALETTE = { away: "var(--ink)", home: "var(--brand)", opacity: 0.3 };

function Section({ title, aside, children }) {
  return (
    <section className="border-b py-3">
      <h3 className="mb-1.5 flex items-baseline justify-between text-sm font-bold">
        {title}
        {aside && <small className="text-xs font-medium text-faint">{aside}</small>}
      </h3>
      {children}
    </section>
  );
}

// A sentence-level toggle ("פירוט ▾"), as in the score header
export function TextToggle({ open, onClick, children }) {
  return (
    <button
      onClick={onClick}
      aria-expanded={open}
      className="min-h-10 text-sm font-bold text-brand-ink hover:underline hover:underline-offset-4"
    >
      {children} {open ? "▴" : "▾"}
    </button>
  );
}

// "מאז ניצחו את המחצית השנייה 65:49", when the low point came before the half
function secondHalf(game, low) {
  const score = game.story?.score;
  const half = 1440 / STORY_STEP;
  if (!low || !score?.[half] || game.story.winner_min_wp_at >= 1440) return null;
  const [a, h] = score[half];
  const away = game.away_score - a;
  const home = game.home_score - h;
  const winnerAway = getWinner(game) === "away";
  const [w, l] = winnerAway ? [away, home] : [home, away];
  return w > l ? `מאז ניצחו את המחצית השנייה ${w}:${l}.` : null;
}

function Flow({ game }) {
  const story = game.story;
  const low = getLowPoint(game);
  const changes = story.lead_changes;
  return (
    <Section title="איך המשחק התגלגל" aside={story.wp ? "סיכויי ניצחון" : "הפרש נקודות"}>
      <div className="flex justify-between text-xs font-bold">
        <span className="text-ink">▲ {short(game.away_team)}</span>
        <span className="text-brand-ink">▼ {short(game.home_team)}</span>
      </div>
      <WinProbStrip game={game} size="lg" palette={FLOW_PALETTE} className="mt-1 mb-0.5" />
      {(low || changes != null) && (
        <p className="mt-2 text-sm leading-relaxed text-body">
          {low && (
            <>
              <b className="text-ink">נקודת השפל של ה{low.team}:</b> {low.pct}% סיכוי לנצח {low.when}.{" "}
              {secondHalf(game, low)}{" "}
            </>
          )}
          {changes != null && (changes ? `${changes} חילופי הובלה.` : "בלי חילופי הובלה.")}
        </p>
      )}
    </Section>
  );
}

const madeOf = (s) => (s ? s.replace("-", "/") : null);

// "שחקני המשחק": the top two of each team, linking to their player cards
function Players({ game, players }) {
  const top = game.story?.top_players || {};
  const sides = [
    ["away", game.away_team],
    ["home", game.home_team],
  ].filter(([side]) => top[side]?.length);
  if (!sides.length) return null;
  return (
    <Section title="שחקני המשחק" aside="לכרטיס השחקן">
      <div className="tabular-nums">
        {sides.map(([side, team], n) => (
          <div key={side} className={n ? "mt-1 border-t pt-1" : ""}>
            {top[side].slice(0, 2).map((p) => {
              const id = p.id || findPlayerId(players, team, p.name);
              const line = [`${p.reb} ריב׳`, `${p.ast} אס׳`, p.fg && `${madeOf(p.fg)} מהשדה`].filter(Boolean).join(" · ");
              const body = (
                <>
                  <span className="h-10 w-10 overflow-hidden rounded-full bg-surface-2">
                    {id && <img src={headshotSrc(id, 96)} alt="" loading="lazy" className="h-10 w-10 object-cover object-top" />}
                  </span>
                  <div className="min-w-0">
                    <b className="block truncate text-[14.5px] font-bold">
                      <bdi>{p.name}</bdi>
                    </b>
                    <small className="text-xs text-subtle">{line}</small>
                  </div>
                  <span className="text-center text-[22px] leading-none font-bold">
                    {p.pts}
                    <small className="block text-[11px] font-medium text-subtle">נק׳</small>
                  </span>
                  <span className="text-faint" aria-hidden="true">
                    {id ? "‹" : ""}
                  </span>
                </>
              );
              const row = "grid grid-cols-[40px_1fr_auto_14px] items-center gap-2.5 rounded-[10px] px-1 py-[7px]";
              return id ? (
                <Link
                  key={p.name}
                  href={`/game/${game.id}/player/${id}`}
                  prefetch={false}
                  onClick={() => {
                    navState.cameFromGame = true;
                  }}
                  className={`${row} hover:bg-surface`}
                >
                  {body}
                </Link>
              ) : (
                <div key={p.name} className={row}>
                  {body}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Section>
  );
}

const pct1 = (v) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "—");

// "לפי איכות הזריקות, קאבלירס היו אמורים לנצח 118:103."
function expectedLine(game, away, home) {
  const xa = Math.round(away.xScore);
  const xh = Math.round(home.xScore);
  if (xa === xh) return "לפי איכות הזריקות, המשחק היה אמור להסתיים בתיקו.";
  const expected = xa > xh ? game.away_team : game.home_team;
  const actual = getWinner(game) === "away" ? game.away_team : game.home_team;
  const score = `${Math.max(xa, xh)}:${Math.min(xa, xh)}`;
  return expected === actual
    ? `גם לפי איכות הזריקות ה${short(expected)} היו אמורים לנצח, ${score}.`
    : `לפי איכות הזריקות, ה${short(expected)} היו אמורים לנצח ${score}.`;
}

// "איכות הזריקות": what the shots were worth, and where the game was decided
function ShotQuality({ game, xfg }) {
  const [open, setOpen] = useState(false);
  if (xfg?.status === "loading") {
    return (
      <Section title="איכות הזריקות" aside="xFG">
        <i className="block h-4 w-full rounded animate-shimmer" />
        <i className="mt-2 block h-4 w-3/4 rounded animate-shimmer" />
      </Section>
    );
  }
  const teams = xfg?.status === "ready" ? xfg.data?.teams : null;
  if (!teams?.away || !teams?.home) return null;
  const { away, home } = teams;
  const winner = getWinner(game);

  return (
    <Section title="איכות הזריקות" aside="xFG">
      <p className="text-sm leading-relaxed text-body">
        <b className="text-ink">{expectedLine(game, away, home)}</b>{" "}
        {xfgVerdict({ name: short(game.away_team), diff: away.diff }, { name: short(game.home_team), diff: home.diff })}
      </p>
      <TextToggle open={open} onClick={() => setOpen(!open)}>
        פירוט
      </TextToggle>
      {open && (
        <div className="mt-1.5">
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="text-xs text-faint">
                <th className="p-1 text-start font-bold">
                  <span className="sr-only">נתון</span>
                </th>
                <th className="p-1 font-bold">{short(game.away_team)}</th>
                <th className="p-1 font-bold">{short(game.home_team)}</th>
              </tr>
            </thead>
            <tbody className="[&_td]:border-t [&_td]:p-1 [&_td]:text-center [&_td:first-child]:text-start">
              <tr>
                <td>תוצאה צפויה</td>
                <td>{Math.round(away.xScore)}</td>
                <td>{Math.round(home.xScore)}</td>
              </tr>
              <tr>
                <td>בפועל</td>
                <td className={winner === "away" ? "font-bold" : ""}>{away.score}</td>
                <td className={winner === "home" ? "font-bold" : ""}>{home.score}</td>
              </tr>
              <tr>
                <td>אחוז צפוי</td>
                <td dir="ltr">{pct1(away.xfgPct)}</td>
                <td dir="ltr">{pct1(home.xfgPct)}</td>
              </tr>
              <tr>
                <td>אחוז מהשדה</td>
                <td dir="ltr">{pct1(away.fgPct)}</td>
                <td dir="ltr">{pct1(home.fgPct)}</td>
              </tr>
            </tbody>
          </table>
          <div className="mt-2 grid gap-1 text-[13px] leading-relaxed text-subtle">
            <p>לכל זריקה יש סיכוי קליעה לפי המקום, סוג הזריקה ומצב המשחק, ביחס לליגה בעונה הזו.</p>
            <p>זריקות העונשין נספרות לפי אחוז העונשין הרגיל של כל זורק.</p>
            <p>התוצאה הצפויה היא מה שקבוצה ממוצעת הייתה קולעת מאותן זריקות.</p>
          </div>
        </div>
      )}
    </Section>
  );
}

// "המשחק במבט אחד" (game page, above the recap): how it went, the players
// of the game and the shot-quality verdict. A sticky side panel on desktop
// that scrolls on its own when it's taller than the window.
export default function GameOverview({ game, xfg, players }) {
  const hasFlow = Boolean(game.story?.wp || game.story?.margin);
  return (
    <aside
      aria-labelledby="overview-title"
      className="lg:sticky lg:top-[110px] lg:max-h-[calc(100dvh-122px)] lg:overflow-y-auto lg:overscroll-contain lg:pe-1"
    >
      <h2 id="overview-title" className="mt-4 mb-1 text-[17px] font-bold">
        המשחק במבט אחד
      </h2>
      {hasFlow && <Flow game={game} />}
      <Players game={game} players={players} />
      <ShotQuality game={game} xfg={xfg} />
    </aside>
  );
}
