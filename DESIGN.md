# Design system

**Status: visual direction approved (13 Dec 2026).** The look is direction F from the design review (`mockups/style-f.html`), based on the brand board: Open Sans, near-black and brand red. Nothing here is in the code yet; it's implemented once the review is done. The approved values live in `mockups/style-f.html` (`mockups/tokens.css` still holds the old palette that the earlier mockups use).

## 1. Product principles

The site is a daily "what happened in the NBA last night" catch-up for Hebrew-speaking fans: a modern, better alternative to old-school sports sites. People use it mostly on a phone, in the morning or evening. Nobody uses it live.

Every design decision is judged against these, in order:

1. **Last night in 10–30 seconds.** Someone opening the home page understands the night (results, the stories, which games are worth a look) without scrolling far or opening anything.
2. **About 5 minutes per game.** For one or two games, the reader goes through the recap, then the box score, then maybe a player's card. Each step is one tap away from the previous one.
3. **Secondary:** watching spoiler-free (replay), sharing a player's stat card.

Practical rules that follow:

- **Mobile first.** Design at 390px wide, then adapt for desktop. Desktop is the same pages using the extra width (side panels), not a list → detail split.
- **Numbers are the content.** Scores and stats get the strongest type. Chrome and labels stay quiet.
- **One meaning per color.** Red is the brand and highlights; in stats, green is better and red is worse (the convention every sports reader knows). A color that marks one thing isn't reused for decoration.
- **Not template-like.** No boxes around everything, no small labels above every heading, no icon squares, no gradients except the one brand glow.

## 2. Language and direction

- `lang="he" dir="rtl"`. Layouts use logical properties (`ps`/`pe`, `ms`/`me`, `start`/`end`), never left and right.
- Player and team names may stay in Latin script. Put them in `dir="auto"` or `<bdi>` elements so the punctuation around them doesn't get scrambled.
- Stats and scores use `tabular-nums` so columns line up.

## 3. Color

Dark is the brand's main look; light follows the system, and either can be forced with `<html data-theme>`. Components use the token names only, never raw hex or Tailwind palette colors.

Brand colors: near-black **#1E1C1C**, red **#CA282D**, deep red **#6E1F1C**, white.

| Token | Light | Dark | Use |
|---|---|---|---|
| `app` | #ffffff | #161414 | Page background |
| `surface` | #f4f2f2 | #1e1c1c | Hover fills, sheets, picture backings |
| `surface-2` | #ebe7e7 | #282525 | Insets, table stripes, hatch lines |
| `line` | #e4dfdf | #2f2b2b | Borders, dividers, card outlines |
| `ink` | #1e1c1c | #ffffff | Headings, scores, primary text |
| `body` | #353131 | #e6e1e1 | Running text (the recap) |
| `subtle` | #6b6464 | #a39b9b | Secondary text, labels |
| `faint` | #6f6868 | #928a8a | Tertiary text, metadata |
| `brand` | #ca282d | #ca282d | Logo, active tab, the red title line, fills |
| `brand-ink` | #b42227 | #ff5a5f | Red text: links, tags, standout numbers |
| `deep` | #6e1f1c | #6e1f1c | Deep red for large fills |
| `good` | #1e7a46 | #4cc38a | Better: above expected/average, wins, moving up |
| `bad` | #b42227 | #ff5a5f | Worse: below expected/average, losses, moving down |
| `subtle` (neutral) | #6b6464 | #a39b9b | No comparison: a value with no average to compare with (e.g. USG%, Game Score bars) |
| `glow` | red at 10% | red at 32% | The one radial glow, under the night summary |

All text pairs pass 4.5:1 (secondary text is 5.4–6.8:1; green 5.3:1 light, 8.3:1 dark; red 6.6:1 light, 6.0:1 dark). The red title line is 5.5:1 in light and 3.4:1 in dark, which is allowed only because it's large text.

**Tags** are plain colored text (`brand-ink`, bold), not pills.

**Open point:** the home side of the win-probability chart and the team comparison is drawn in brand red. Switch it to `deep` or grey if red should stay brand-only.

**Decided:** `subtle` and `faint` stay as two steps.

## 4. Typography

Font: **Open Sans** (Hebrew + Latin), loaded through `next/font`. One family for everything.

### Scale

Replaces about 37 sizes in use today. Each step has a fixed line height.

| Step | Size / line height | Typical use |
|---|---|---|
| `micro` | 11 / 14 | Chart axes, tiny labels |
| `caption` | 12 / 16 | Metadata, table headers, tags |
| `small` | 13 / 18 | Box-score cells, secondary lines |
| `body` | 15 / 22 | UI text, list rows, buttons |
| `lead` | 17 / 28 | Recap paragraphs (line height ≈1.8) |
| `title` | 19 / 26 | Section titles (with a small red dot) |
| `heading` | 24–30 | Page and lead headlines |
| `display` | 34 / 36 | "הלילה / ב־30 שניות" (second line red) |
| `score` | 40–54 | Scores in the game header |

### Weights

- **400:** body text, the recap, secondary lines.
- **500:** labels, tabs.
- **600:** the lead headline.
- **700:** headings, names, emphasis, numbers.
- **800:** only the night-summary title and the scores.

## 5. Spacing

A 4px grid with half steps where needed: 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32px (Tailwind `0.5` to `8`). The code already follows this; keep it that way.

- Page side padding: 16px on phones.
- Gap inside a card: 12px. Gap between cards: 12px. Gap between sections: 24px.

## 6. Shape

### Radius

| Token | Value | Use |
|---|---|---|
| `chip` | 4–6px | Bars, score-rail chips |
| `card` | 10px | Game cards (outlined), buttons, video and photos |
| `sheet` | 20px | Bottom sheets (top corners) |
| `full` | 9999px | Logo mark, avatars, round pager buttons |

### Elevation

Flat: surfaces separate by a 1px `line` outline or a hover fill, not shadow. Game cards are outlined, not filled. Two levels only:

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

- **Brand mark:** red circle with a white basketball line drawing, next to "סיכומי NBA" (the logo itself is redesigned later).
- **Hatch:** the diagonal stripe pattern from the brand board, used once (the full-standings button).

Existing building blocks (`components/ui/`): `Sheet` (bottom sheet on phones), `Toast`, `TeamLogo` (black logos get a light backing in dark mode), `WinProbStrip`, `.tag`.

To be documented here as they're reviewed page by page.

## 10. Changelog

- 13 Dec 2026: first draft from an inventory of the current code.
- 13 Dec 2026: better/worse in stats changed from ink/grey to green/red (user feedback after implementation).
- 13 Dec 2026: visual direction F approved (brand board: Open Sans, #1E1C1C, #CA282D). Color, type, weights, radius, focus and hover updated to match.
