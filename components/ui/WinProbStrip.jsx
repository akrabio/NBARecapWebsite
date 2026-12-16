"use client";

import { useState } from "react";
import { gameLength, STORY_STEP } from "@/lib/story";
import { matchupColors } from "@/utils/teamColors";
import { nbaShortHe } from "@/utils/consts";

const W = 300;
const HEIGHT = { sm: 32, lg: 96 };

const periodStart = (k) => (k <= 4 ? k * 720 : gameLength(k));
const periodLabel = (k) => (k <= 4 ? `ר${k}` : k === 5 ? "הארכה" : `הארכה ${k - 4}`);
const teamFill = (color) => `color-mix(in oklch, ${color} 75%, var(--ink))`;

// "ר3 · 4:12" for a moment in the game
function clockAt(seconds) {
  const regulation = seconds < 2880;
  const length = regulation ? 720 : 300;
  const start = regulation ? 0 : 2880;
  let period = Math.floor((seconds - start) / length) + (regulation ? 1 : 5);
  let left = length - ((seconds - start) % length);
  if (seconds > 0 && left === length) [period, left] = [period - 1, 0]; // the buzzer, not the next tip-off
  return `${periodLabel(period)} · ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
}

// Desktop only (mouse): the minute, the score and the win chance under the pointer.
function Readout({ game, story, at, x }) {
  const i = Math.min(at, (story.wp || story.margin).length - 1);
  const [away, home] = story.score?.[i] || [];
  const wp = story.wp?.[i];
  const away1 = nbaShortHe[game.away_team] || game.away_team;
  const home1 = nbaShortHe[game.home_team] || game.home_team;
  const leader = wp == null ? null : wp >= 0.5 ? { name: home1, pct: wp } : { name: away1, pct: 1 - wp };
  const flip = x > 60; // keep the box inside the chart
  return (
    <>
      <span className="pointer-events-none absolute inset-y-0 w-px bg-ink/40" style={{ left: `${x}%` }} />
      <span
        className={`pointer-events-none absolute -top-2 z-10 rounded-md border bg-app px-2 py-1 text-[12px] leading-snug whitespace-nowrap shadow-float tabular-nums ${
          flip ? "-translate-x-full -ml-2" : "ml-2"
        }`}
        style={{ left: `${x}%` }}
      >
        <span className="block text-faint">{clockAt(i * STORY_STEP)}</span>
        {away != null && (
          <b className="block font-bold">
            {away1} {away} · {home1} {home}
          </b>
        )}
        {leader && (
          <span className="block text-subtle">
            {leader.name} {Math.round(leader.pct * 100)}% לנצח
          </span>
        )}
      </span>
    </>
  );
}

// How the game went, as a line over time: win probability, or the score
// margin when ESPN has none. Time runs right to left. Above the dashed
// midline the away team is ahead, below it the home team, matching the
// away-over-home rows on the cards. Renders nothing without a story.
// `palette` ({ away, home, opacity }) replaces the team colours (the game
// page draws the away side in ink and the home side in brand red).
export default function WinProbStrip({ game, size = "sm", palette, className = "" }) {
  const [hover, setHover] = useState(null);
  const story = game.story;
  const series = story?.wp || story?.margin;
  if (!series?.length) return null;

  const h = HEIGHT[size];
  const mid = h / 2;
  const total = gameLength(story.periods);
  const scale = story.wp ? 0 : Math.max(12, ...series.map(Math.abs));
  const y = (v) => (story.wp ? v * h : mid + (v / scale) * mid);
  const x = (seconds) => W - (Math.min(seconds, total) / total) * W;
  const points = series.map((v, i) => [x(i * STORY_STEP), y(v)]);
  const line = (clamp) => "M" + points.map(([px, py]) => `${px.toFixed(1)},${clamp(py).toFixed(1)}`).join("L");
  const area = (clamp) => `${line(clamp)}L${points.at(-1)[0].toFixed(1)},${mid}L${points[0][0].toFixed(1)},${mid}Z`;
  const team = matchupColors(game.away_team, game.home_team);
  const colors = palette || { away: teamFill(team.away), home: teamFill(team.home), opacity: 0.5 };
  const periods = Array.from({ length: story.periods }, (_, i) => i + 1);
  const big = size === "lg";

  // The winner's lowest point, marked on the big chart
  const low = big && story.wp && story.winner_min_wp < 0.35 && story.winner_min_wp_at != null;
  const homeWon = game.home_score > game.away_score;

  const onMove = (e) => {
    if (!big || e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fromLeft = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const seconds = (1 - fromLeft) * total;
    const at = Math.round(seconds / STORY_STEP);
    setHover({ at, x: (x(at * STORY_STEP) / W) * 100 });
  };

  return (
    <div className={className}>
      <div className="relative" style={{ height: h }} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg
          viewBox={`0 0 ${W} ${h}`}
          preserveAspectRatio="none"
          className="block h-full w-full overflow-visible"
          role="img"
          aria-label={story.wp ? "סיכויי הניצחון לאורך המשחק" : "הפרש הנקודות לאורך המשחק"}
        >
          {periods.slice(0, -1).map((k) => (
            <line key={k} x1={x(periodStart(k))} x2={x(periodStart(k))} y1="0" y2={h} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
          ))}
          <path d={area((py) => Math.min(py, mid))} style={{ fill: colors.away }} opacity={colors.opacity} />
          <path d={area((py) => Math.max(py, mid))} style={{ fill: colors.home }} opacity={colors.opacity} />
          <line x1="0" x2={W} y1={mid} y2={mid} stroke="var(--faint)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <path
            d={line((py) => py)}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={1.4}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {low && (
          <span
            className="absolute -mt-[5px] -ml-[5px] h-2.5 w-2.5 rounded-full border-2 border-app bg-brand"
            style={{
              left: `${(x(story.winner_min_wp_at) / W) * 100}%`,
              top: `${(homeWon ? story.winner_min_wp : 1 - story.winner_min_wp) * 100}%`,
            }}
          />
        )}
        {hover && <Readout game={game} story={story} {...hover} />}
      </div>
      {big && (
        <div className="mt-1 flex text-[11px] text-faint">
          {periods.map((k) => (
            <span key={k} className="text-center" style={{ flex: k <= 4 ? 12 : 5 }}>
              {periodLabel(k)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
