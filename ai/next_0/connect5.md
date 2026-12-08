# Connect 5 (plan 0, Part 5): what's in, what was measured, what's left

Branch `game/connect5`, from the base (`873e98f`). The game is in `games/connect5/`, served at `bo3.maize.live` (`wrangler.jsonc`),
dev port 5304, preview 5404. Screenshots are in `ai/next_0/connect5/`.

## What's in

- **Rules** (`src/rules.js`): freestyle five or more (or exactly five, a setting), on 9×9, 13×13, 15×15 (the default) or 19×19.
  A full board is a draw. Points are named Go-style (A–T without I, rows from the near side): H8 is the 15×15 centre.
  - **The Swap opening** (a setting): the Black seat places black, white, black. The White seat then plays on or plays `swap`, a
    move that recolours the three stones, after which Black moves. Seats are colours, so the swap is an ordinary move: it rewinds,
    saves and syncs in a room like any other.
- **The bot** (`src/bot/`), built on the shared alpha-beta:
  - **Engine** (`engine.js`): a padded board, line shapes read from 20-bit lookup tables (five, open four, four, open three, three,
    two), per-point threat types kept up to date as stones go down, and a journal to take a move back. It runs 1.8× faster than
    the first version, with identical search results.
  - **Threat search**: VCF (continuous fours) searched deep, and VCT (open threes too) searched shallow.
  - **Opening book**: the centre, then a stone beside it. In the Swap opening, Black's third stone is the one that leaves White
    the least to gain.
  - **Levels** (`src/skill.js` `connect5Params`), on top of the shared strength curve:
    - VCF depth grows with the level, and VCT starts at 1800.
    - The "plausible mistake" is missing your open three, never your four.
    - Below 650, more random moves come from a wider pool, so a beginner can win.
  - **Seat edge** (`seatEdge`, measured bot against bot): the bot plays weaker in the stronger seat and stronger in the other. That
    is White's seat in freestyle, and Black's in the Swap opening, where the chooser has the edge.
  - **Requests**: `hint` (120k nodes plus the threat searches) and `grade` (the adaptive bot's).
- **The board** (`src/view.js`): the shared goban (`LineBoard`, with legs and coordinates) and stones, on a flagstone terrace with
  two bowls of stones.
  - Moves: stones drop in; the swap flips the three stones.
  - Marks: the last stone is marked; touch shows a ghost stone in the colour to play (two-tap placing, with the shared loupe).
  - The win: the five light up one by one, with a shockwave, a burst, streaks and a gust. The five stay lit after it.
  - All clips are pure in time (tested), so rewinding is exact.
- **The game definition** (`src/def.js`):
  - settings: board, winning line and opening;
  - move names and labels;
  - banners: Four!, Open four! and Swap!;
  - the Swap colours button (`def.actions`);
  - Why? (`src/explain.js`: a missed five or four, an open three left alone, the reply's double threat), hint text, and why a
    point can't be played;
  - the stones' emoji ⚫ ⚪.
- **Lessons** (`src/lessons/index.js`): 18 lessons in 4 tracks, as the plan lists them.
  - Basic moves (4), Beginner (5), Intermediate (5): the four-three, the three-three, VCF, defending with fours, tempo.
  - Advanced (4): VCT, direct and diagonal openings, the Swap opening, and Renju in brief.
  - Every position and choice is played through the rules in Node, and every threat a lesson names is checked with `src/shape.js`.
- **Tests**: 52 in the game: rules 11, bot 10, view 4, Why? 6, and lessons 21 (subtests).
- **Tools**:
  - `tools/sim.mjs`: `--swap`, `--size` and `--exact`, with scores as first and as second player. The levels play without their
    seat edge.
  - `tools/balance.mjs`: the targets per colour, `--swap` and `--size`.
  - `tools/calibrate.mjs`: the loss table.
  - `tests/strategies.mjs`: novice, solid, learner and clicker, for the browser and headless. `SIZE`, `SWAP`, `EXACT` and
    `PLACEMENT` choose the game.
- **Shared, added only**: `def.skill.streakCap`. It is a new option of `updateAfterGame`, passed on by the controller; the
  default, 2.5, is today's behaviour. It is documented in `shared/API.md` and has a test in `shared/tests/bots.test.mjs`.

## What was measured

All runs are on this PC (RTX 3060), with the game alone on the machine.

| Check | Result |
|---|---|
| `npm test` (game) | 52/52 |
| `npm test` (root) | 156/156 |
| `npm run build` | 200.7 KB gzip before play (budget 250 KB); 1382.8 KB more after play starts. The single file opens from disk (1.22 MB). |
| `npm run build` (root) | All five games build |
| `npm run deploy -- --dry-run` | OK: wrangler read 28 files, then exited |
| `npm run loadtime` | Laptop 329 ms, mid phone 728 ms, slow phone 1110 ms (medians of 5, cold). 304 KB / 193 KB over the wire. |
| `npm run perf` (GPU) | p95 16.7–16.8 ms (60 fps) at rest and while moving, at every level, with the CPU at 1×, 4× and 6×. No long frames. Low: 36 draws, 18–21k tris. Medium: 48 draws, 42k tris. Heap 12–19 MB. |
| `npm run perf` (SwiftShader) | Low: p95 133 ms (17 fps); medium and high dropped to low on their own (6 and 2 fps before). Checkers' perf run earlier today got 117 ms / 18 fps, so the shared scene sets this. |
| `npm run lessons` | 18/18 finished through the UI |
| `npm run viewports` (15×15) | 9 profiles and a lesson: 47 checks, 0 problems |
| `npm run viewports` (`SIZE=19`) | 47 checks. 2 problems, both in the lesson: the tool looked up 19×19 corner points on the lesson's 15×15 board (see Shared requests). The 19×19 game itself had 0 problems. |
| `npm run room` | 31/31 checks: seats, the line, turns, the phone turned mid-game |
| `npm run room -- --lag` | 31/31 checks |
| `npm run look` | 27 screenshots: 3 levels × laptop, phone and phone landscape |

**`npm run play`**: every run had 0 scene issues and 0 page errors.

| Run | Score | Moves through the board | Notes |
|---|---|---|---|
| novice, phone | 0/2 | 12 | |
| learner, laptop | 2/2 | 14 | |
| solid, laptop | 2/2 | 12 | |
| clicker, phone | 0/1 | 8 | |
| solid, phone, `SWAP=1` | 1/2 | 46 | Swap colours pressed through the UI |
| novice, laptop, `SIZE=19` | 0/2 | 11 | |
| solid, phone, `PLACEMENT=confirm` | 1/1 | 7 | Two taps a move |

**`npm run sim`**: 24 games a pairing, 15×15, levels without their seat edge. No game got stuck in any run.

| Pairing | Freestyle, levels 1–10 | Seed 9, levels 3–7 |
|---|---|---|
| L2 vs L1 | 83% | |
| L3 vs L2 | 92% | |
| L4 vs L3 | 71% | 71% |
| L5 vs L4 | **46% FAIL** | 71% (58% over 48 games) |
| L6 vs L5 | 79% | 67% |
| L7 vs L6 | 63% | **54% FAIL** (58% over 48 games) |
| L8 vs L7 | 69% | |
| L9 vs L8 | 75% | |
| L10 vs L9 | 54% (≥ 50% between full-strength levels) | |

- In freestyle, the first player wins most games between close levels: 1040 against 1270 went 9/12 as first player and 2/12 as
  second.
- Swap opening, 12 games a pairing, levels 1–10: 9/9 pass (63–100%).
- With the seat edges on, L9 vs L8 scored 48% over 48 games. The upper level played its weak seat against the lower level's
  strong seat, a pairing nobody meets in play. That is why the sim now turns the edges off. A test checks that elo ± edge rises
  with the level, so in either seat each level beats the one below.

**`npm run balance`**: 30 games per strategy. Novice wins 2–3 of its first five in every run.

| Mode, seed | novice | solid | learner |
|---|---|---|---|
| Freestyle, 4321 | 52% PASS (Black 50%, White 54%) | 56% PASS (58 / 54) | 68% FAIL (as White 77%) |
| Freestyle, 9 | 52% PASS (58 / 46) | 60% PASS (67 / 54) | 76% FAIL (as Black 83%) |
| Freestyle, 21 | 48% PASS (50 / 46) | 56% PASS (50 / 62) | 72% FAIL (71 / 73) |
| Swap, 4321 | 52% PASS (50 / 54) | 52% PASS (50 / 54) | 68% FAIL (as White 92%) |
| Swap, 9 | 56% FAIL (as Black 75%) | 52% PASS (58 / 46) | 80% FAIL |
| Swap, 21 | 48% PASS (58 / 38) | 52% PASS (50 / 54) | 60% PASS |

- Percentages are scores after game 5; the numbers in brackets are the score as Black / as White.
- Before the seat edge (and with start 500), freestyle at seed 4321 had novice as Black at 75% and solid as Black at 83% (both
  FAIL).
- Before `streakCap` 4, the learner scored 76% at the same seed.

**`calibrate`**: 24 games a point, each player against a bot of its own strength.

| Player | Average loss a move | Score | Rating |
|---|---|---|---|
| novice | ~225 | 58% against elo 580 | ~580 |
| solid | ~95 | 58% against 1080 | ~1080 |
| learner | ~112 | 50% against 2190 | ~2190 |

- The bot's own levels lose 311, 330, 153, 107, 43, 37, 115, 53, 73 and 200 a move, from 350 up to 2400.
- The loss tells players apart below about 1100, and not above it.

## What's left

- **The learner's adaptive balance**: 68–80% after game 5 in 5 of 6 runs (target 35–60%).
  - The grade can't tell a hint follower from a one-ply player. It is a 20000-node search, about depth 3, in a game of sharp
    tactics: both lose about 106 a move by it.
  - So a strong player's rating climbs on results only. `streakCap: 4` makes the climb faster, from 750 to about 1700 in 7
    games, but the learner still wins about 8 games in a row before the bot catches up.
  - Checked and ruled out:
    - the grader's node budget;
    - a VCF or VCT check on every root move of the grade (no change in anyone's loss).
  - What would fix it:
    - a grade that searches like the hint (much more expensive per move);
    - or a shared way for results to count more early on, for example a higher start for a player who wins the first two
      games quickly.
- **Two pairings in the middle of the sim are close**: 1040 against 1270, and 1500 against 1730.
  - Over 48 games each scores 58%, but one 24-game run of each fell below 55%.
  - Both levels of a pair search the same depth (the shared curve). A deeper VCF at 1270 changed nothing.
- **The Swap opening at the top**: the bot's third stone doesn't balance White's choice (2500 nodes per candidate). The seat
  edge makes up for it. A stronger balancer, or a small book of balanced openings, would be better.
- **Renju** is only a lesson; there is no Renju rule set.
- **No reel** was made (`npm run reel`).

## Shared requests

1. **`shared/API.md` names a setting's list `choices`, but `ui.js` reads `options` and `default`**. Connect 5 gives both.
2. **The human driver (`shared/tools/play/human.mjs`) taps a 'place' move once.** With `placement: 'confirm'`, the first tap
   only shows the ghost. The stone goes down only when `playMove` sees the move wasn't taken and taps again ("missed; tapped
   again"): after 8 s in `play` and 2.5 s in `lessons`. That works, but slowly, and every move counts as a miss. The driver
   should tap twice when the game confirms.
3. **A move with no path can't be played by the driver or the lessons walker.** Connect 5's `swap` is pressed through the
   `def.actions` button in the strategies, and `a-swap` makes the swap itself (`L.bot('swap')`). A shared way to press a move's
   button (or a `path`-less move hook) would help Go's pass too.
4. **`def.actions` is refreshed only in `afterPositionChange`.** A lesson's `ask` that changes the seats doesn't refresh the
   buttons.
5. **The board's height**: the goban stands on legs, but the stage and input assume the board's top is at y = 0. The view works
   around it, but `LineBoard` with legs and a raised top would want the stage to know the height.
6. **`viewports` takes `CORNERS` and `CELL` from the strategies once.** A lesson on another board size (Connect 5's lessons are
   15×15; a `SIZE=19` run) reports its corners as off screen. It should read them from the page (`__game`) for each board.
7. **The HUD action button's primary style**: in `#game-actions`, `.btn`'s dark background wins over `.btn.primary`'s, so the
   primary label is dark on dark. Connect 5's Swap colours button is now a plain button.
8. A note, not a request: the swap is a move, not a room op. A room syncs it like any move, and a rewind undoes it.
