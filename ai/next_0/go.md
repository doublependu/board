# Go (plan 0, Part 4): what's in, what was measured, what's left

Paused before it was finished (the user paused plan 0). The game plays from start to end, on every board size, against the bot, with a
friend and in a room (room not yet checked by its tool). The 21 lessons are in and pass. The parts still open: the bot's levels and
the adaptive bot's balance (not yet tuned or measured), and the checks that haven't run yet. "Where I stopped" at the end gives the
exact next step.

## What's in

- **Rules** (`src/rules.js`, `src/board.js`): boards 5, 7, 9, 13 and 19. Chinese area scoring, positional superko, no suicide,
  komi 7.5 (9×9 and up), 9 on 7×7 (a tie can happen), 0.5 with a handicap. Handicap stones go on the star points (White moves first).
  Capture Go is the default on 5×5 and a mode on any size, won at the first capture (or 3 or 5 stones, a setting). After two passes
  comes the count: the rules' dead-stone estimate (engine playouts, `estimateDead`) marks the stones. A tap on a group toggles it
  (`mark:D4`, an instant move). Done ends the game once both agree, and Play on (`resume`) goes back to play. 18 tests.
- **Bot** (`src/engine.js`, `src/patterns.js`, `src/bot/brain.js`): MCTS (`shared/src/bots/mcts.js`, UCT + RAVE). Its priors come
  from MoGo-style 3×3 patterns plus tactics: captures, saving a chain in atari, and ladders read in the priors (no ladder reads inside
  playouts, which kept it at about 7.6k playouts/s on 9×9). Measured raw playouts/s: 5×5 20k, 9×9 7.6k, 13×13 3.9k, 19×19 1.8k.
  - It passes when the borders are closed (`endgame()`), and closes borders when the game is decided.
  - It marks dead stones in the count. After Play on, the side that called stones dead must capture them before it passes. After
    two Play ons it accepts the other side's marking, so a disputed count always ends.
  - The grade (for the adaptive bot) scores every legal stone as (winrate − 0.5) × 2000, so `evalScale` is 0.84.
  - Levels come from `goParams` in `src/skill.js`: playouts by size (top level: 9×9 9000, 19×19 1800), temperature, and oversight
    (slips). Effort is in playouts. In the browser only, a time cap of 2.5–5.5 s is kept as a safety net.
  - 11 tests.
- **Board** (shared `shared/src/render/goban.js`, new): the goban on legs on a stone terrace with two bowls (`dressGoban`). Stones
  are instanced. The base class `GobanView` covers the stone drop with its clack, the ghost, the last-stone marker, picking, the
  scene check and `screenOf`. Go's `src/view.js`:
  - a captured chain trembles, cracks and crumbles into pebbles (`crumbleClip`), in order of distance from the capturing stone;
  - the count's squares show on every owned point and on dead stones, after two passes, and with the score-estimate setting while
    playing;
  - the finale sweeps the count in.
  - All clips are pure in time: 5 tests, the rewind included.
- **Definition** (`src/def.js`, `src/explain.js`):
  - settings: board size, game (Go, Capture Go, or by size), Capture Go target, komi, handicap, and score estimate (off);
  - buttons: Pass in play; Done and Play on in the count;
  - Capture Go (5×5) is a title-menu entry with its own side picker;
  - after two lost games in a row at Adaptive, the result card offers a handicap game (2 stones, then one more each time);
  - the "Atari!" banner;
  - Why?, hint reasons, and why-not lines (the ko line is the plan's: "Ko: you can’t retake at once. Play elsewhere first.").
- **Lessons** (`src/lessons/index.js`): 21 lessons in four tracks, as in the plan: Basic 6, Beginner 5, Intermediate 5, Advanced 5.
  - The Node test plays every lesson, every choice. It also checks what the lessons claim: the ladder takes 8, the net 3, the race
    3, the snapback 5 for 1, the ko fight's three takes, the straight-three kill takes 8, the counts 15/10 and 28/21, and the dead
    stone A6.
  - While a lesson waits, the glowing points are exactly the moves it accepts. Pass and Done asks have nothing glowing.
    `tests/strategies.mjs` `lessonMove` relies on that.
- **Strategies** (`tests/strategies.mjs`): novice, solid and learner (headless and UI), clicker, and the lessons walker.
- **Tools** (`tools/`): sim, balance, calibrate (adapted from Connect 5), and tune (two parameter sets head to head).
- **Shared, add-only**: `def.menuItems`, `def.resultExtra`, `ctrl.newGame({ variant })` (kept by Rematch and Switch sides),
  `ui.showSidePicker({ title, lead, onSide })`, `instant` moves in the place input, and the new `shared/render/goban.js`. All are
  documented in `shared/API.md`.
- `wrangler.jsonc` (name `go`, `bo2.maize.live`, previews off), and the `index.html` description.

## What was measured

- `npm test` (game): 58/58: rules 18, bot 11, view 5, lessons 24. Root `npm test`: 190/190 (run before the lessons were added).
- `npm run build`: 207.2 KB gzip before play (budget 250 KB); check-dist ok, `go.html` 1.22 MB opens from disk.
- `npm run lessons` (laptop): 21/21 finished through the interface.
- `npm run play -- solid 3 2` (laptop, SPEED=6): 2/2 games, score 1/2, 89 moves through the board, 0 scene issues, 0 page errors.
  The counts went through the real Done buttons and the bot's marking.
- Before that, a run failed with "move J1 wasn't taken". The cause was in `lib.playMove`: `others` includes `undefined` for Pass, so
  the human driver's look aimed at NaN and the next press landed on the previous move's point. Worked around in the shared goban
  (`screenOf` returns null for a non-point). The tool fix is a shared request.
- `npm run sim` (9×9, 12 games a pairing, before the stuck-game fix): 6/9 pairings passed.

  | Pairing | Score | Result |
  | --- | --- | --- |
  | L2 vs L1 | 67% | pass |
  | L3 vs L2 | 50% | fail |
  | L4 vs L3 | 75% | pass |
  | L5 vs L4 | 100% | pass, but a strength cliff |
  | L6 vs L5 | 91% | fail: 1 stuck game |
  | L7 vs L6 | 67% | pass |
  | L8 vs L7 | 75% | pass |
  | L9 vs L8 | 55% | fail: 1 stuck game |
  | L10 vs L9 | 67% | pass |

  The two stuck games were a mark/resume loop, now fixed (`0b3013c`; the L6–L5 game 11 replay now ends).
- Tuning probes (`tools/tune.mjs`, 9×9, 16–24 games each):
  - With temperature 0 and no slips, playouts barely matter below about 40 (16 vs 8: 56%; 40 vs 16: 56%). 100 vs 40 gives 81%.
  - Slips at 0.3 cost about 69–31; temperature 0.5 costs about 63–37.
  - A candidate ladder, from {8, T 0.8, o 0.5} up to {400, 0, 0}, gave these step scores: 46%, 54%, 71%, 63%, 92% (80 → 170
    playouts with the temperature dropping: still a cliff), 75%.
- Not yet run: `balance` (only a one-game smoke test), `calibrate` in grade mode, `viewports`, `room`, `perf`, `loadtime`, `look`,
  and `deploy -- --dry-run`.

## What's left, in order

1. **Levels** (`src/skill.js` `goParams`). Make each step about 60–75% with no cliff:
   - at the bottom, separate the levels by slips and temperature (playouts under 40 don't matter);
   - in the middle, spread 40 → 400 playouts over L4–L7 in smaller steps, with the temperature fading slowly to 0 by about 1700;
   - at the top, about ×2.5–3 a level (400 → 1000 → 2800 → 9000).

   Probe with `node tools/tune.mjs`, then `npm run sim` (12 games, 2 seeds).
2. **Skill table**. Run `node tools/calibrate.mjs --vs …` to find each strategy's elo. Then `node tools/calibrate.mjs` (grade mode,
   not yet run) to measure `SKILL.table`, and set `start`. Check that the grader tells players apart; if it doesn't, set `reach`.
3. **Balance**: `npm run balance` with 30 games, on 2–3 seeds. Targets: after game 5 each strategy scores 35–60%, Novice wins at
   least 1 of its first 5, and each colour scores 25–70%.
4. **Checks**:
   - `npm run viewports`, including SIZE=19 on a small phone with the loupe (Part 2's leftover). Look at the screenshots.
   - `npm run room`: the marking online, and with `--lag`.
   - `npm run perf`, `npm run loadtime`, `npm run look`, and `npm run deploy -- --dry-run`.
   - `npm run play` with clicker and learner, on phone profiles, and SIZE=19, 13 and 5 (Capture Go).
   - Root `npm test`.
5. Screenshots of the crumble, the 19×19 phone view with the loupe, a lesson, and the handicap offer, into `ai/next_0/go/`.
6. Smaller things:
   - a Node test for the two-resume cap;
   - the result card's handicap offer, not yet exercised by a tool;
   - the score-estimate setting, seen only in code (it reads `stage.settings.rules.estimate`; check that the stage gets settings);
   - the bot passes rather than live when it is lost anyway (at the top levels in sim). That's harmless for the result, but a
     player may find it odd.

## Shared requests

1. **Connect 5 could use the shared goban**: `shared/src/render/goban.js` (`GobanView`, `dressGoban`, `gobanCell`) holds the board,
   stones, drop, ghost, marker, pick and scene check that `games/connect5/src/view.js` has its own copy of.
2. **`lib.playMove`'s `others`** (`shared/tools/play/lib.mjs`) should leave out moves with no point (Pass, Swap). Today the human
   driver's look at another move can aim at `screenOf(undefined)`, NaN, and the next press lands where the mouse last was. Go works
   around it: the goban's `screenOf` returns null for a non-point.
3. The add-only hooks above (`def.menuItems`, `def.resultExtra`, `newGame({ variant })`, `showSidePicker` options, `instant` moves)
   are new shared interface. The merge session should review them as such.
4. `controller.animate` always passes `view.forward`'s result to `animator.play`, which throws on null. A move with nothing to show
   needs an empty 0-second Clip; Go returns one (`still()` in `src/view.js`). Accepting null would be simpler for every game.
5. Lessons with a Pass or Done step need the game's own `lessonMove`. The shared walker's default tries every legal point first, 2.5 s
   each. Exposing the lesson's allowed moves on `__game.lesson()` would let the shared walker handle it.

## Where I stopped

- In the middle of tuning the levels (item 1 above). The probes are recorded above; `goParams` in `src/skill.js` is unchanged and is
  still the version the sim measured (6/9).
- **Exact next step**:
  1. Rewrite `goParams` from the probes: bottom levels by slips and temperature; 40 → 400 playouts over L4–L7; ×2.5–3 a level
     above.
  2. Check the steps with `node tools/tune.mjs` (low levels take seconds).
  3. Run `npm run sim` (about 15 minutes on 10 threads). Then calibrate, then balance.
- Nothing is half-done in the committed code, and nothing is left uncommitted except this summary's screenshots (committed with it).
