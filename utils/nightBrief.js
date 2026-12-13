// The home page's "night in 30 seconds" pieces beyond the lead headline
// (see getNightSummary): counts that name the games, the "הבולטים" rows and
// what changed in the standings. Pure, so it runs on the server and in tests.
import { describeGameTime, getGameFacts, isComeback } from "./gameStory";
import { formatRecord, getWinner } from "./gameUtils";
import { nbaEnToHe, nbaShortHe } from "./consts";

const short = (team) => nbaShortHe[team] || nbaEnToHe[team] || team;
const CONF_NAME = { E: "במזרח", W: "במערב" };
const MAX_NAMED = 3;

function sides(game) {
  const w = getWinner(game);
  if (!w) return null;
  const l = w === "home" ? "away" : "home";
  return {
    winner: game[`${w}_team`],
    loser: game[`${l}_team`],
    // "116:106": winner first, the way the recaps write scores
    score: `${game[`${w}_score`]}:${game[`${l}_score`]}`,
    winnerSide: w,
  };
}

// [{ label: "3 מהפכים", teams: "הורנטס, ווריורס, הוקס" }, ...], winners named.
export function namedCounts(games) {
  const rows = games.map((game) => ({ game, f: getGameFacts(game), s: sides(game) })).filter((r) => r.s);
  const named = (test, one, many) => {
    const hits = rows.filter(test);
    if (!hits.length) return null;
    const names = hits.slice(0, MAX_NAMED).map((r) => short(r.s.winner));
    if (hits.length > MAX_NAMED) names.push(`ועוד ${hits.length - MAX_NAMED}`);
    return { label: hits.length === 1 ? one : `${hits.length} ${many}`, teams: names.join(", ") };
  };
  return [
    named((r) => isComeback(r.f), "מהפך", "מהפכים"),
    named((r) => r.f.overtimes > 0, "הארכה", "הארכות"),
    named((r) => r.f.margin <= 5 && r.f.overtimes === 0, "הוכרע ב־5 או פחות", "הוכרעו ב־5 או פחות"),
    named((r) => Boolean(r.f.matchup?.isUpset), "הפתעה", "הפתעות"),
    named((r) => r.f.margin >= 20, "דריסה", "דריסות"),
  ].filter(Boolean);
}

// Up to four superlatives, each with the number that proves it:
// { key, gameId, title, name?, line, value, unit, pic: { player } | { team } }.
// `name` (a player's Latin name) goes before the title, isolated for RTL.
export function getStandouts(games, { standings = null } = {}) {
  const rows = games.map((game) => ({ game, f: getGameFacts(game), s: sides(game) })).filter((r) => r.s);
  const used = new Set();
  const out = [];
  const take = (row, item) => {
    used.add(row.game.id);
    out.push({ gameId: row.game.id, ...item });
  };
  const fresh = (list) => list.filter((r) => !used.has(r.game.id));

  // Comeback: the winner's lowest win probability
  const comeback = rows.filter((r) => isComeback(r.f)).sort((a, b) => a.f.winnerMinWp - b.f.winnerMinWp)[0];
  if (comeback) {
    const pct = Math.max(1, Math.round(comeback.f.winnerMinWp * 100));
    take(comeback, {
      key: "comeback",
      title: `${short(comeback.s.winner)} חזרו מפיגור ${comeback.f.deficit}`,
      line: `${comeback.s.score} על ה${short(comeback.s.loser)}. ${describeGameTime(comeback.game.story.winner_min_wp_at)} היה להם ${pct}% סיכוי לנצח.`,
      value: `${pct}%`,
      unit: "בשפל",
      pic: { team: comeback.s.winner },
    });
  }

  // Performance: the night's top scorer, 30 points or more
  const scorer = rows
    .map((r) => ({ ...r, p: r.f.topScorer }))
    .filter((r) => r.p?.pts >= 30)
    .sort((a, b) => b.p.pts - a.p.pts)[0];
  if (scorer) {
    const team = scorer.game[`${scorer.p.side}_team`];
    const won = team === scorer.s.winner;
    const shooting = [scorer.p.fg && `${scorer.p.fg.replace("-", "/")} מהשדה`, scorer.p.tp && `${scorer.p.tp.replace("-", "/")} לשלוש`]
      .filter(Boolean)
      .join(" ו־");
    // Shares a game with the comeback when it has to: it's a different story
    out.push({
      gameId: scorer.game.id,
      key: "performance",
      name: scorer.p.name,
      title: `קלע ${scorer.p.pts} ב${won ? "ניצחון" : "הפסד"}`,
      line: `${shooting ? `${shooting}, ` : ""}${scorer.s.score} ל${short(scorer.s.winner)}.`,
      value: String(scorer.p.pts),
      unit: "נק׳",
      pic: scorer.p.id ? { player: scorer.p.id, team } : { team },
      playerId: scorer.p.id || null,
    });
    used.add(scorer.game.id);
  }

  // Upset: the biggest gap in win percentage
  const upset = fresh(rows.filter((r) => r.f.matchup?.isUpset)).sort((a, b) => b.f.matchup.diff - a.f.matchup.diff)[0];
  if (upset) {
    const loserStanding = standings?.[upset.s.loser];
    const target = loserStanding?.rank === 1 ? `המובילה ${CONF_NAME[loserStanding.conf]}` : short(upset.s.loser);
    const record = formatRecord(upset.game.title, upset.s.loser);
    take(upset, {
      key: "upset",
      title: `${short(upset.s.winner)} ניצחו את ${target}`,
      line: `${upset.s.score}${upset.s.winnerSide === "away" ? " בחוץ" : ""}.${record ? ` ל${short(upset.s.loser)} מאזן ${record}.` : ""}`,
      value: `+${upset.f.margin}`,
      unit: "הפרש",
      pic: { team: upset.s.winner },
    });
  }

  // Battle (the closest game), or the biggest blowout when nothing was close
  const close = fresh(rows.filter((r) => r.f.margin <= 3 || r.f.overtimes > 0)).sort(
    (a, b) => b.f.overtimes - a.f.overtimes || a.f.margin - b.f.margin
  )[0];
  if (close) {
    const changes = close.f.leadChanges;
    take(close, {
      key: "battle",
      title: `${short(close.s.winner)} ניצחו את ${short(close.s.loser)} ${close.f.overtimes ? "בהארכה" : `בהפרש ${close.f.margin}`}`,
      line: `${close.s.score}.${changes ? ` ${changes} חילופי הובלה.` : ""}`,
      value: String(close.f.margin),
      unit: "הפרש",
      pic: { team: close.s.winner },
    });
  } else {
    const blowout = fresh(rows.filter((r) => r.f.margin >= 20)).sort((a, b) => b.f.margin - a.f.margin)[0];
    if (blowout) {
      const maxLead = blowout.game.story?.max_lead?.[blowout.s.winnerSide];
      take(blowout, {
        key: "blowout",
        title: `${short(blowout.s.winner)} דרסו את ${short(blowout.s.loser)}`,
        line: `${blowout.s.score}${maxLead ? `, עם יתרון של ${maxLead} בשיא` : ""}.`,
        value: `+${blowout.f.margin}`,
        unit: "הפרש",
        pic: { team: blowout.s.winner },
      });
    }
  }

  return out;
}

// "W3" → 3 wins in a row, "L4" → -4
function streakOf(standing) {
  const m = /^([WL])(\d+)$/.exec(standing?.streak || "");
  if (!m) return 0;
  return m[1] === "W" ? Number(m[2]) : -Number(m[2]);
}
const streakText = (n) => (n > 1 ? `${n} ניצחונות ברצף` : n < -1 ? `${-n} הפסדים ברצף` : null);

const MAX_MOVES = 4;
const MIN_GAMES_FOR_MOVES = 10;

// What changed in the table for tonight's teams:
// [{ team, move, title, sub }], biggest moves first, then long streaks.
export function standingsMoves(games, standings) {
  if (!standings) return [];
  const played = [...new Set(games.flatMap((g) => [g.home_team, g.away_team]))].filter((t) => standings[t]);
  const holderOf = (conf, prevRank) =>
    Object.entries(standings).find(([, s]) => s.conf === conf && s.prevRank === prevRank)?.[0];
  const moved = [];
  const streaks = [];
  for (const team of played) {
    const s = standings[team];
    if (s.w + s.l < MIN_GAMES_FOR_MOVES) continue;
    const move = s.prevRank ? s.prevRank - s.rank : 0;
    const streak = streakText(streakOf(s));
    const where = `${CONF_NAME[s.conf]}`;
    if (move) {
      // Who held the new place before: passed (moving up) or passing (down)
      const other = holderOf(s.conf, s.rank);
      const passed = other && other !== team ? (move > 0 ? `עקפו את ${short(other)}` : `${short(other)} עקפו אותם`) : null;
      moved.push({
        team,
        move,
        title: `${short(team)} ${move > 0 ? "עלו" : "ירדו"} למקום ${s.rank} ${where}`,
        sub: [passed, streak].filter(Boolean).join(" · "),
      });
    } else if (Math.abs(streakOf(s)) >= 3) {
      streaks.push({ team, move: 0, title: `${short(team)}: ${streak}`, sub: `מקום ${s.rank} ${where}`, len: Math.abs(streakOf(s)) });
    }
  }
  moved.sort((a, b) => Math.abs(b.move) - Math.abs(a.move) || standings[a.team].rank - standings[b.team].rank);
  streaks.sort((a, b) => b.len - a.len);
  return [...moved, ...streaks].slice(0, MAX_MOVES).map(({ len, ...row }) => row);
}
