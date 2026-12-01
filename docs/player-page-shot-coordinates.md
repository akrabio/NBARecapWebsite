# Player page: shot coordinate audit (Phase 0)

Source: `node scripts/audit-shot-coordinates.mjs` over the 14 fixtures in
`tests/fixtures/replay/` (2,438 field-goal attempts classified by `normalizeGame`,
joined to raw `summary.plays[]` by `sourcePlayId`). Transform code: `lib/player/coords.js`.

## Transform

ESPN `coordinate` is integer feet, already normalized to one basket. `x` runs 0-50
across the court with the rim at `x = 25`. `y` is measured from the rim (`y = 0`),
negative toward the baseline (minimum seen: -5) and up to 83 for back-court heaves.

```
court.x = espn.x
court.y = espn.y + 5.25      // basket at (25, 5.25), baseline at y = 0
```

- **Valid bounds** (court feet, inclusive): `0 <= x <= 50`, `0 <= y <= 94`. The full
  length is valid so heaves keep a position. Cropping at 35 ft is left to the renderer.
  Outside these bounds `toCourtFeet` returns `null`.
- **Sentinel:** `{ x: -214748340, y: -214748365 }`. This is the only value seen, on 767
  shooting plays, all of them free throws. No field-goal attempt in the corpus has it.
  `isSentinel` also rejects missing values, non-numbers and anything with `|v| >= 1e6`.
- **Usable share:** 2,438 of 2,438 FGA (100%). None were missing, sentinel, ambiguous
  (conflicting duplicate play ids) or out of range.

## Basket offset fit (item 3)

1,773 attempts state a distance ("24-foot"). The basket is fitted in ESPN's frame.

| basket y (ESPN) | RMSE vs stated | floor(d) == stated | round(d) == stated |
|---|---|---|---|
| 0 (chosen) | 0.77 | 64.7% | 42.9% |
| 0.25 | 0.64 | 71.7% | 53.8% |
| 0.8 (least squares) | 0.50 | 57.8% | 69.1% |

A free fit puts the basket at x = 25.05. The candidates differ by less than 1 ft,
which is within the integer quantization of the coordinates. The chosen value, `y = 0`,
uses the rim as ESPN's origin. It also keeps the deepest corner shots (`y = -5`) inside
the baseline (-5.25), which a basket at 0.8 would not. Stated distances look truncated,
so a positive mean residual is expected.

Residuals with the chosen transform (computed distance minus stated, ft): mean +0.62,
sd 0.46, min -1.00, max +1.68, p99 1.55. No shot is off by more than 3 ft, and the
residuals are flat across distance buckets (0-4, 5-14, 15-22, 23-30, 31+ ft).

## Arc sanity (item 4)

0 of 1,082 3PA are inside 22 ft (the closest is exactly 22.0, a corner three). 0 of
1,356 2PA are beyond 23.75 ft above the break, and 0 2PA fall in the corner-three lane.
The transform passes.

## Side flip (item 5)

**No flip is needed.** Home H1, home H2, away H1 and away H2 all have mean raw y of
about 9-10 ft and mean x of about 24-25. No non-heave shot appears in the far half that
a flipped side would produce (only one non-heave has y > 47). The |residual| against
stated distance is the same in all four groups (mean 0.62-0.67).

Not provable from the data: whether `x` is mirrored left to right relative to ESPN's
rendered chart. Distances are symmetric in x.

## FGA reconciliation (item 1)

Totals: box score 1126-2426, play-by-play 1126-2438. FGM always matches. All 12 extra
attempts are **missed heaves** (type 282, end of period). The box score does not count
them, and this explains every mismatch exactly.

| fixture | player | name | box | pbp |
|---|---|---|---|---|
| 401810791 | 4595400 | Olivier-Maxence Prosper | 4-6 | 4-7 |
| 401810791 | 5124612 | VJ Edgecombe | 7-15 | 7-16 |
| 401810798 | 4709138 | Brandin Podziemski | 3-8 | 3-9 |
| 401810799 | 4433287 | Brandon Miller | 7-18 | 7-19 |
| 401810799 | 4683021 | Deni Avdija | 8-18 | 8-19 |
| 401909290 | 4683766 | Isaiah Collier | 2-2 | 2-3 |
| 401909293 | 4277813 | Herbert Jones | 0-3 | 0-4 |
| 401909294 | 3945274 | Luka Doncic | 17-33 | 17-34 |
| 401909294 | 4433137 | Ziaire Williams | 3-5 | 3-6 |
| 401909931 | 4431893 | Jamison Battle | 3-5 | 3-6 |
| 401909968 | 4066354 | Payton Pritchard | 5-13 | 5-14 |
| 401909970 | 4065733 | Ty Jerome | 9-18 | 9-19 |

Rule for `lib/player/build.js`: the FG line should exclude missed heaves, or show them
separately, if it is to match the box score. Tests that compare play-by-play FGA with
the box score can either drop missed heaves or allowlist these pairs:

```js
const FGA_HEAVE_DISCREPANCIES = [
  ["401810791", "4595400"], ["401810791", "5124612"], ["401810798", "4709138"],
  ["401810799", "4433287"], ["401810799", "4683021"], ["401909290", "4683766"],
  ["401909293", "4277813"], ["401909294", "3945274"], ["401909294", "4433137"],
  ["401909931", "4431893"], ["401909968", "4066354"], ["401909970", "4065733"],
];
```

Heave coordinates (raw): y ranges 38-83. Several are under 47 (for example (44, 42) and
(27, 38)), so a heave is not always in the back court. Heaves beyond the 35 ft crop go in
the list as "מחוץ למפה".

## ESPN shot chart spot-check (item 6): manual follow-up

The fixtures do not include ESPN's rendered chart. Open
espn.com/nba/game/_/gameId/401810062 (Shot Chart tab) and compare these Q1 shots. This
check also settles the open question of left-right mirroring.

| play id | ESPN | court | text |
|---|---|---|---|
| 4018100627 | (11, 21) | (11, 26.25) | Egor Demin makes 24-foot three |
| 40181006215 | (12, 23) | (12, 28.25) | Immanuel Quickley makes 25-foot three |
| 40181006217 | (23, 1) | (23, 6.25) | Nic Claxton makes 2-foot shot |
| 40181006231 | (20, 6) | (20, 11.25) | RJ Barrett makes 7-foot shot |
| 40181006235 | (21, 12) | (21, 17.25) | Immanuel Quickley makes 12-foot shot |
