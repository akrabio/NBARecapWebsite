# Design system

**Status: visual direction C (switched 15 Dec 2026).** The look is direction C from the design review (`mockups/style-c.html`): the site's own colours and Heebo, with the template tells removed. Direction F (brand board) was implemented first and replaced by C after the user looked at the live site; its values stay in `mockups/style-f.html`. `mockups/tokens.css` holds C's palette.

## 1. Product principles

The site is a daily "what happened in the NBA last night" catch-up for Hebrew-speaking fans: a modern, better alternative to old-school sports sites. People use it mostly on a phone, in the morning or evening. Nobody uses it live.

Every design decision is judged against these, in order:

1. **Last night in 10–30 seconds.** Someone opening the home page understands the night (results, the stories, which games are worth a look) without scrolling far or opening anything.
2. **About 5 minutes per game.** For one or two games, the reader goes through the recap, then the box score, then maybe a player's card. Each step is one tap away from the previous one.
3. **Secondary:** watching spoiler-free (replay), sharing a player's stat card.

Practical rules that follow:

- **Mobile first.** Design at 390px wide, then adapt for desktop. Desktop is the same pages using the extra width (side panels), not a list → detail split.
- **Numbers are the content.** Scores and stats get the strongest type. Chrome and labels stay quiet.
- **One meaning per color.** Orange is the one accent (links, the active tab, focus); in stats, green is better and red is worse (the convention every sports reader knows). A color that marks one thing isn't reused for decoration.
- **Not template-like.** No boxes around everything, no small labels above every heading, no icon squares, no glows or gradient strips.

## 2. Language and direction

- `lang="he" dir="rtl"`. Layouts use logical properties (`ps`/`pe`, `ms`/`me`, `start`/`end`), never left and right.
- Player and team names may stay in Latin script. Put them in `dir="auto"` or `<bdi>` elements so the punctuation around them doesn't get scrambled.
- Stats and scores use `tabular-nums` so columns line up.

## 3. Color

Light follows the system by default, and either theme can be forced with `<html data-theme>`. Components use the token names only, never raw hex or Tailwind palette colors.

| Token | Light | Dark | Use |
|---|---|---|---|
| `app` | #f5f6f8 | #0b0d12 | Page background |
| `surface` | #ffffff | #141821 | Game cards, panels, sheets |
| `surface-2` | #eef0f3 | #1b202b | Hover fills on cards, insets, table stripes |
| `line` | #e2e5ea | #232a37 | Borders, dividers |
| `ink` | #11141a | #eef1f6 | Headings, scores, primary text, tags |
| `body` | #2f3541 | #cfd5e0 | Running text (the recap) |
| `subtle` | #555d6e | #a3abbc | Secondary text, labels |
| `faint` | #646b7c | #838b9d | Tertiary text, metadata, losing scores |
| `brand` | #c2410c | #ff7a1a | The accent: active tab, focus ring, fills |
| `brand-ink` | #c2410c | #ff7a1a | Accent text: links, text buttons |
| `good` | #137a43 | #4ccb85 | Better: above expected/average, wins, moving up |
| `bad` | #c22b2b | #ff6f6f | Worse: below expected/average, losses, moving down |
| `subtle` (neutral) | #555d6e | #a3abbc | No comparison: a value with no average to compare with (e.g. USG%, Game Score bars) |

All text pairs pass 4.5:1 on both `app` and `surface` (light, lowest on `app`: brand 4.8:1, faint 4.9:1, green 5.0:1, red 5.3:1; dark: 5.2:1 or more).

**Tags** are plain bold `ink` text, not pills.

The home side of the win-probability chart and the team comparison uses `brand`.

**Decided:** `subtle` and `faint` stay as two steps.

## 4. Typography

Font: **Heebo** (Hebrew + Latin), loaded through `next/font`. One family for everything.

### Scale

Replaces about 37 sizes in use today. Each step has a fixed line height.

| Step | Size / line height | Typical use |
|---|---|---|
| `micro` | 11 / 14 | Chart axes, tiny labels |
| `caption` | 12 / 16 | Metadata, table headers, tags |
| `small` | 13 / 18 | Box-score cells, secondary lines |
| `body` | 15 / 22 | UI text, list rows, buttons |
| `lead` | 17 / 28 | Recap paragraphs (line height ≈1.8) |
| `title` | 19 / 26 | Section titles (800, no decoration) |
| `heading` | 24–30 | Page and lead headlines |
| `display` | 32 / 34 | The night's lead headline (under the small "הלילה ב־30 שניות" label) |
| `score` | 40–54 | Scores in the game header |

### Weights

- **400–500:** body text, the recap, secondary lines, losing team names.
- **700:** labels, tabs, names, emphasis.
- **800:** section titles, the lead headline, winning names and scores, tags.

## 5. Spacing

A 4px grid with half steps where needed: 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32px (Tailwind `0.5` to `8`). The code already follows this; keep it that way.

- Page side padding: 16px on phones.
- Gap inside a card: 12px. Gap between cards: 12px. Gap between sections: 24px.

## 6. Shape

### Radius

| Token | Value | Use |
|---|---|---|
| `chip` | 4–6px | Bars, score-rail chips |
| `card` | 12px | Game cards (filled `surface`), buttons, video and photos |
| `sheet` | 20px | Bottom sheets (top corners) |
| `full` | 9999px | Avatars, round pager buttons |

### Elevation

Flat: surfaces separate by a 1px `line` outline or a hover fill, not shadow. Game cards are filled `surface` on the `app` background, with `surface-2` on hover. Two levels only:

- `raised`: a subtle lift for interactive cards when needed. `0 1px 2px rgb(0 0 0 / .06)`, none in dark.
- `float`: sheets, popovers, toasts. `0 8px 24px rgb(0 0 0 / .12)`, `/ .5` in dark (exists as `.shadow-float`).

## 7. Layout

- **Phone (< 1024px):** a single column with a sticky, compact header that hides on scroll. Game pages are their own routes.
- **Desktop (≥ 1024px, `lg:`):** the same pages with the extra width used: game and player pages get a sticky side panel that scrolls on its own if it's taller than the window. Max content width 1040px. Running text at most ~680px wide.
- Respect the safe-area insets (`viewport-fit=cover`).

## 8. Interaction

- **Touch targets:** at least 44×44px (`h-11`). 36px is allowed only for dense secondary controls with spacing around them.
- **Focus:** one ring site-wide: 2px `brand` outline with a 2px offset. Never remove an outline without a replacement.
- **Hover:** everything clickable gets the same subtle `surface` fill on hover.
- **Motion:** 150–250ms, `cubic-bezier(0.2, 0.8, 0.2, 1)` for things entering, `ease-out` for state changes. Animate only transform and opacity. Everything is disabled under `prefers-reduced-motion`.
- **Loading:** skeletons with the shimmer, shaped like the content they replace.

## 9. Components

- **Logo:** the words "סיכומי NBA" in 800 (a real logo comes later).

Existing building blocks (`components/ui/`): `Sheet` (bottom sheet on phones), `Toast`, `TeamLogo` (black logos get a light backing in dark mode), `WinProbStrip`, `.tag`.

To be documented here as they're reviewed page by page.

## 10. Changelog

- 13 Dec 2026: first draft from an inventory of the current code.
- 13 Dec 2026: better/worse in stats changed from ink/grey to green/red (user feedback after implementation).
- 13 Dec 2026: visual direction F approved (brand board: Open Sans, #1E1C1C, #CA282D). Color, type, weights, radius, focus and hover updated to match.
- 15 Dec 2026: switched from F to direction C (Heebo, the original palette, filled game cards; no brand mark, glow, red dots or hatch). Green/red better/worse and the neutral grey stay.
