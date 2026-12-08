# Go (plan 0, Part 4): what's in, what was measured, what's left

Branch `game/go`, from `main` after Connect 5 (`564ce6f`). The game is in `games/go/`, served at `bo2.maize.live` (`wrangler.jsonc`),
dev port 5303, preview 5403. Screenshots are in `ai/next_0/go/`.

Two sessions built it. The first wrote the rules, the bot, the board, the 21 lessons and the tools, then paused before the levels were
tuned. The second, run alone in the main checkout (plan 0 went to one game at a time), tuned the levels, measured the skill table and
the balance, and ran the checks that were left.

## What's in

- **Rules** (`src/rules.js`, `src/board.js`): boards 5, 7, 9, 13 and 19. Chinese area scoring, positional superko, no suicide,
  komi 7.5 (9×9 and up), 9 on 7×7 (a tie can happen), 0.5 with a handicap. Handicap stones go on the star points (White moves first).
  Capture Go is the default on 5×5 and a mode on any size, won at the first capture (or 3 or 5 stones, a setting). After two passes
  comes the count: the rules' dead-stone estimate (engine playouts seeded by the board, so every page of a room proposes the same
  marking) marks the stones. A tap on a group toggles it (`mark:D4`, an instant move). Done ends the game once both agree, and Play on
  (`resume`) goes back to play. 18 tests.
- **Bot** (`src/engine.js`, `src/patterns.js`, `src/bot/brain.js`): MCTS (`shared/src/bots/mcts.js`, UCT + RAVE). Its priors come
  from MoGo-style 3×3 patterns plus tactics: captures, saving a chain in atari, and ladders read in the priors (no ladder reads inside
  playouts). Raw playouts/s on this PC: 5×5 20k, 9×9 7.6k, 13×13 3.9k, 19×19 1.8k.
  - **The move** is the root child with the most visits, counting the prior's virtual playouts only once the search has tried the
    move. Counted for every move, a search with fewer playouts than moves picked whichever move the prior seeded most, self-ataris
    (seeded with losses) included. Against that: 91% at 60 playouts, 66% at 400.
  - **Exploration** is Go's own, `C = 0.1` (the shared default 0.45 spread the visits too thin with RAVE and the priors): 88% against
    0.45 at 1500 playouts. RAVE stays at 500.
  - It passes when the borders are closed (`endgame()`), and closes borders when the game is decided.
  - **The hint** (and the analysis) searches half the top level's budget (4500 playouts on 9×9, about 2300 on the scale). With the
    top's whole budget a hint follower played exactly as well as the top level, so at the top of the scale the adaptive bot had no
    room to play stronger in either seat: the Learner won 64–68% after game 5, 75% as Black, on two seeds of three. Half is still
    far above nearly every player, and twice as quick on a phone.
  - Counts of 81 to 0 between strong players are real: on 9×9 a lost fight can leave the loser nothing alive. In one, played out
    with every move logged, Black marked White's six chains dead and White's own search agreed (Done).
  - It marks dead stones in the count. After Play on, the side that called stones dead must capture them before it passes. After
    two Play ons it accepts the other side's marking, so a disputed count always ends.
  - The grade (for the adaptive bot) scores every legal stone as (winrate − 0.5) × 2000.
  - **What the director reads** (`choose`'s score) is the winrate mapped onto the director's centipawn thresholds
    (`directorScore` in `src/skill.js`): clearly ahead (250, a comeback window starts to open) at 85%, the window wide open (950) at
    97.5%, decided (it closes again) above that, and hopeless (−1000, four moves of it and the bot resigns) below about 2%. This search's
    winrate swings: against the Learner it came back from 8% and lost from 87–92% (40 games at the top, played out). With the earlier
    plain scale (`evalScale` 0.84: 250 was 61%) the window opened in most games, the bot played 300 below the top whenever it led, and
    the Learner scored 68–76% in balance; played out with no director it scores 33–45% against the top.
  - **The seat edge** (`seatEdge`): komi (7.5) is worth more than the first move to players who can't use it, so the bot plays 30 below
    the level as White and 30 above it as Black up to 1500, fading to none by 1800. At the top it turns round: from 2100 the bot plays
    40 above the level as White and 40 below as Black (Black won 57–60% of 120 games between equals from 2190 up: the bot against
    itself, and the Learner against the top level played out). Never further than the scale has room both ways (none at the floor
    and the top). Measured with the bot against itself, 80 games a point, both seats at the same elo, Black scored 43% at 350, 31% at
    580, 41% at 810, 24% at 1040, 35% at 1270, 38% at 1500, then 49% at 1730, 45% at 1960, 55% at 2190 and 53% at 2400 (40 games). With Black 40 above and
    White 40 below: 69% at 350 and 56% at 580; ±60: 63% at 810, 51% at 1040, 64% at 1270, 69% at 1500. `edge: false` (sim,
    calibrate) plays the level itself. The Solid strategy's colour gap hardly moves with the edge: at 700, as Black 30% with none,
    28% at ±30, 33% at ±60, 36% at ±90 (160 games each). It loses as Black by komi on a full board (44 to 37 + 7.5, over and
    over), whatever White's level, so a bigger edge would only tilt the bot's own games.
  - 14 tests.
- **Levels** (`src/skill.js` `goParams`): a ladder of measured anchors at the fixed levels' elos (350 + (L − 1) × 230), the playouts
  log-interpolated between them and scaled per board size by the top level's budget (9×9 9000, 19×19 1800). Effort is in playouts; in
  the browser only, a time cap of 2.5–5.5 s is kept as a safety net.

  | Elo | Level | Playouts (9×9) | Temperature | Slips | Slips' care |
  | --- | --- | --- | --- | --- | --- |
  | 300 | (floor) | 6 | 1 | 100% | 0 |
  | 350 | L1 | 6 | 1 | 100% | 0.45 |
  | 410 | | 6 | 1 | 100% | 1 |
  | 580 | L2 | 8 | 0.9 | 70% | 1 |
  | 810 | L3 | 10 | 0.7 | 50% | 1 |
  | 1040 | L4 | 18 | 0.45 | 30% | 1 |
  | 1270 | L5 | 30 | 0.3 | 16% | 1 |
  | 1500 | L6 | 55 | 0.14 | 7% | 1 |
  | 1730 | L7 | 110 | 0.06 | 3% | 1 |
  | 1960 | L8 | 300 | 0 | 1% | 1 |
  | 2190 | L9 | 1800 | 0 | 0 | 1 |
  | 2400 | L10 | 9000 | 0 | 0 | 1 |

  A slip is a random stone that doesn't fill an own eye; a sensible one (the care) also takes a capture half the time and mostly
  isn't a self-atari. At the bottom the slips decide everything. Against the Novice strategy (160 games a point) the bot scored 33%
  with every move a careless stone, 53% with half of them careless, 70% with all of them sensible, and 89% when one move in five
  is a 6-playout search. So the care rises over 110 points and the slips then thin out slowly: the Novice now scores 68% at 300,
  51% at 350, 33% at 400, 27% at 450 and 17% at 500. Before, care went from 0.3 to 1 in 50 points, and the Novice's score fell from
  58% at 300 to 25% at 350, right where its rating sits.
- **Board** (shared `shared/src/render/goban.js`, new): the goban on legs on a stone terrace with two bowls (`dressGoban`). Stones
  are instanced. The base class `GobanView` covers the stone drop with its clack, the ghost, the last-stone marker, picking, the
  scene check and `screenOf`. Its margin is 1.15 cells, so the coordinates show beside the edge stones (at 0.85 they sat under them).
  Go's `src/view.js`:
  - a captured chain trembles, cracks and crumbles into pebbles (`crumbleClip`), in order of distance from the capturing stone;
  - the count's squares show on every owned point and on dead stones, after two passes, and with the score-estimate setting while
    playing (the plates show the estimate too);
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
- **Strategies** (`tests/strategies.mjs`): novice, solid and learner (headless and UI), clicker, the lessons walker, and `roomMove`
  (the room check's player: Solid, and in the count it toggles a chain and back before it agrees).
- **Tools** (`tools/`): sim, balance, calibrate, and tune (two parameter sets head to head, with the search's `c` and `rave` too).
- **Shared, add-only**: `def.menuItems`, `def.resultExtra`, `ctrl.newGame({ variant })` (kept by Rematch and Switch sides),
  `ui.showSidePicker({ title, lead, onSide })`, `instant` moves in the place input, the new `shared/render/goban.js`, and
  `def.skill.floor` (`bots/skill.js` `updateAfterGame` and `bots/director.js` `observeLoss`: below the floor a loss in the table's
  flat bottom pulls a rating down to the floor and never up; no floor, the default, changes nothing), and `def.skill.informative`
  (the director's and `isInformative`'s limit for a decided position, default 600 as before). Both have tests in
  `shared/tests/bots.test.mjs`. All are documented in `shared/API.md`.
- **Shared tools** (changed on this branch):
  - `npm run room` seeds every page's settings from the game's `SETTINGS` (as the other play tools do), plays a game's own
    `roomMove` when there is one, and, with `--plies` above 24, lets the game end by its rules. Two new checks then follow: the same
    result on every page, and the table holds the moves played, in order.
  - `lib.playMove` taps an instant move once. On touch it placed with two taps (ghost, then place), and the second toggled Go's
    group again whenever the room had already confirmed the first. The table check found it.
- `wrangler.jsonc` (name `go`, `bo2.maize.live`, previews off), and the `index.html` description.

## What was measured

- **Tests**: game `npm test` 61/61 (rules 18, bot 14, view 5, lessons 24). Root `npm test` 218/218.
- **Build**: 207.6 KB gzip before play (budget 250 KB); check-dist ok, `go.html` 1.22 MB opens from disk.
- **`npm run deploy -- --dry-run`**: ok (28 asset files; nothing published).
- **Tuning** (`tools/tune.mjs`, 9×9):
  - before the fixes, more search barely helped: 520 vs 200 playouts 42%, 1350 vs 520 63%, 3500 vs 1350 50%, 9000 vs 3500 42%;
  - after them: 200 vs 60 84%, 600 vs 200 63%, 3000 vs 1000 59%. Above a few hundred playouts each ×3 is worth about 60%;
  - slips and temperature, at 40 playouts (64 games each): temperature 0.12 vs 0.35 84%, 0 vs 0.12 52%; slips 5% vs 22% 77%, none vs
    5% 66%. The last few percent of slips are the costliest, so they fade over L5–L8;
  - the final ladder's steps (40–48 games each): L2–L1 75%, L3–L2 78%, L4–L3 70%, L5–L4 80–85%, L6–L5 83%, L7–L6 77%, L8–L7 85%,
    L9–L8 75%.
- **`npm run sim`** (9×9, 12 games a pairing, no seat edge): 9/9 on seed 1234 and 9/9 on seed 9, no stuck games. Levels 1–3 again
  after the bottom of the ladder changed: 2/2 on both seeds (the rows below).

  | Pairing | Seed 1234 | Seed 9 |
  | --- | --- | --- |
  | L2 vs L1 | 100% | 100% |
  | L3 vs L2 | 58% | 67% |
  | L4 vs L3 | 83% | 100% |
  | L5 vs L4 | 100% | 75% |
  | L6 vs L5 | 67% | 83% |
  | L7 vs L6 | 75% | 58% |
  | L8 vs L7 | 83% | 75% |
  | L9 vs L8 | 92% | 83% |
  | L10 vs L9 | 67% | 75% |

- **The strategies on the bot's scale** (120–160 games a point, no seat edge): Novice 68% against the floor (300), 51% at 350 and 33%
  at 400, so about 350; Solid 59% at 580, 47% at 700 and 35% at 810, so about 680; Learner (the hint, then still the top level's
  own search) 96% against L9 and 33% against L10 (24 games each), so about 2300. By colour the Novice scored 15–25 points more as White and Solid
  25–30 more: the seat edge's reason.
- **The skill table** (`tools/calibrate.mjs`, 9×9, 8 games each, every player graded against a bot of its own strength, the moves
  counted while the best move's winrate is 5–95%), average loss a move in the grade's units: L1 75.7, Novice 84.3, L2 69.5, Solid
  78.9, L3 60.2, L4 57.4, L5 50.8, L6 50.4, L7 30.3, L8 18.0, L9 7.1, Learner 13.2, L10 8.7 (160–236 moves each). Below about 700
  the grade can't tell players apart: the Novice loses more a move than L1 at the same strength, and Solid more than L2 below it.
  So the table's bottom is flat there, and the new `floor` (700) makes it say only "no stronger than 700"; results place a player
  below it. `SKILL`: table [[74, 700], [60.2, 810], [57.4, 1040], [50.8, 1270], [50.4, 1500], [30.3, 1730], [18, 1960],
  [10.2, 2245], [8.7, 2400]], floor 700, informative 900, streakCap 4, start 450.
  - Mapped to one rating (500 at first), the moves pulled both strategies toward it. In each of the first five games the director
    moves the bot toward what the moves claim, and after them they still weigh about 5% a game: the Novice was pulled up into
    games it lost and Solid down into games it won (balance: the Novice 28–44% after game 5, Solid 52–64%).
  - `informative` 900 (the shared default is 600, a winrate of 20–80% here): against a bot far below them a strong player leaves
    80% within a few moves, so fewer than the 8 moves a game needs counted, and the Learner climbed on results alone, about 100 a
    game (it had won its first 6 games and stood at 916–1044). With 900, 70% more moves count at every level, and the losses are
    about the same. `streakCap` 4 (as Connect 5's) lets a run of wins or losses move faster too.
  - An earlier table, with the default limit: L1 76.6, Novice 76.9, L2 70.7, Solid 78.1, L3 65.0, L4 60.8, L5 50.2, L6 46.5, L7
    28.9, L8 17.7, L9 6.1, L10 8.5, Learner 10.7 (100–167 moves each).
- **`npm run balance`** (9×9, 30 games a strategy, a fresh player each): 9/9 on target. Scores after game 5 (as Black / as White):

  | Seed | Novice | Solid | Learner |
  | --- | --- | --- | --- |
  | 4321 | 44% (50 / 38), won 2 of its first 5 | 44% (25 / 62) | 52% (50 / 54) |
  | 9 | 40% (33 / 46), won 1 of its first 5 | 48% (33 / 62) | 52% (42 / 62) |
  | 77 | 44% (42 / 46), won 1 of its first 5 | 56% (58 / 54) | 52% (50 / 54) |

  The Learner reaches 2200–2420; the Novice ends at 350–445 and Solid at 480–910. How it got there, run by run (each three seeds):
  1. Before: 1/9. Novice 28–44% and 17% as Black on every seed; Solid White 77% twice; Learner 68–76% (the comeback window, the
     flat-bottom table, the cliff at the floor: see above).
  2. With the director's score, the seat edge, the gentler floor and the table's floor (`informative` still 600): the Learner climbed
     on results alone, about 100 a game; stopped after its first games to change that.
  3. With `informative` 900, the table measured again, `streakCap` 4: 8/9. The Learner 60%, 56%, 68% (seed 77: it lost game 5 and
     needed seven more games to reach the top).
  4. With `k` 100 as well: 7/9. The Learner 52%, 68%, 64%: it climbed faster but won too much at the top, 75% as Black (`k` taken
     out again).
  5. With the hint at half the top's budget and the edge turned round at the top: 9/9 (the table above).
- **`npm run sim`** isn't affected by the hint or the edge (the levels play with `edge: false`, and the hint isn't used).
- **`npm run viewports`**: 9 profiles and a lesson, 47 checks, 0 problems, on 9×9 and on 19×19. On 19×19 a small phone's cell is
  14.9 px, so the loupe is on (Part 2's leftover); a held finger shows it (`small-phone-19x19-loupe.jpg`).
- **`npm run lessons`**: 21/21 through the interface, on a laptop and on a phone.
- **`npm run room`**: all checks pass on 9×9 (12 plies, then a draw offer). On 7×7 with `--plies 200`, the game is played to its count
  and the marking online (57 plies, the toggles and Done through the room, the same result on every page, the table holding the moves
  played), with and without `--lag`.
- **`npm run play`** (SPEED=6): clicker on a phone 1 game; learner on a phone 2 games (won both); solid on 13×13 against L4 (157
  plies); novice on 5×5 Capture Go on a phone, 2 games; solid on 19×19 against L5 on a phone (359 plies, 180 moves through the board
  with the loupe). Every run: 0 scene issues, 0 page errors.
- **The handicap offer and the score estimate**, by a script in the real page: after two resigned games at Adaptive the card offers
  "⚫ Play with 2 stones", which starts a 2-stone game with Black to move after White's first; the estimate shows on the plates.
- **`npm run look`**: 27 screenshots (3 levels, laptop and phone both ways up), looked at.
- **`npm run perf`** (alone on the PC): on the GPU, p95 16.7–16.8 ms (60 fps) at rest and while a stone moves, at every level, with
  the CPU at 1×, 4× and 6×, and no long frames. Low: 26 draws, 33k triangles; medium: 34 draws, 78k triangles; heap 11–18 MB. On
  SwiftShader: low p95 117 ms (15 fps) at rest, 233 ms moving; medium and high dropped to low on their own, as in Checkers (117 ms) and
  Connect 5 (133 ms), so the shared scene sets this. Two gaps in the tool: the friend game it plays had no capture in its window, so the
  crumble wasn't timed (it was seen in `look` and `play`, with no scene issues), and at high it reports 1 draw call (the last
  post-processing pass resets the counters).
- **`npm run loadtime`** (5 cold loads a profile): laptop 409 ms, mid phone 646 ms, slow phone 1142 ms; 201–206 KB over the wire.

## What's left

- **Solid as Black**: 25–58% after game 5, at the bottom of the target on one seed. It loses as Black by komi on a full board, over
  and over, whatever White's level, so the seat edge hardly moves it (30% with none at 700, 36% at ±90). A player like it would find
  Black hard at every level. Komi 6.5 at the lower levels, or the handicap offer sooner, would be the Go way to help; neither is done.
- **Below 700 the grade can't place a player** (the floor): results alone do, so a beginner's first games are the bot guessing.
- **Only 9×9 is measured** by sim, calibrate and balance. The other boards scale the playouts by the top level's budget (a move costs
  about the same time on each), and `play` ran Solid on 13×13 against L4, but their levels, table and edge are 9×9's.
- **The skill table's middle is flat-ish**: L5 and L6 lose about the same a move (50.8 and 50.4), so a loss of 50 or so places a
  player anywhere from 1270 to 1500 by its moves; results settle it.
- **`perf`'s two gaps** (above): the crumble of a capture isn't timed (no capture in the friend game's window), and the high level's
  draw count reads 1.
- **The hint is half the top's budget** now: if a player wants the strongest possible hint, that's L10's search, not the hint.

## Shared requests

1. **Connect 5 could use the shared goban**: `shared/src/render/goban.js` (`GobanView`, `dressGoban`, `gobanCell`) holds the board,
   stones, drop, ghost, marker, pick and scene check that `games/connect5/src/view.js` has its own copy of. Its margin is now 1.15 cells
   (Connect 5's own is 0.85, with the same labels-under-stones problem).
2. **`lib.playMove`'s `others`** (`shared/tools/play/lib.mjs`) should leave out moves with no point (Pass, Swap). Today the human
   driver's look at another move can aim at `screenOf(undefined)`, NaN, and the next press lands where the mouse last was. Go works
   around it: the goban's `screenOf` returns null for a non-point.
3. The add-only hooks above (`def.menuItems`, `def.resultExtra`, `newGame({ variant })`, `showSidePicker` options, `instant` moves)
   are new shared interface. The merge session should review them as such.
4. `controller.animate` always passes `view.forward`'s result to `animator.play`, which throws on null. A move with nothing to show
   needs an empty 0-second Clip; Go returns one (`still()` in `src/view.js`). Accepting null would be simpler for every game.
5. Lessons with a Pass or Done step need the game's own `lessonMove`. The shared walker's default tries every legal point first, 2.5 s
   each. Exposing the lesson's allowed moves on `__game.lesson()` would let the shared walker handle it.
6. The room tool's changes above (settings, `roomMove`, a game that ends by its rules, the table check, one tap for an instant move)
   are in shared code: review them with the rest.
7. **`def.skill.floor` and `def.skill.informative`** are new shared behaviour in the rating code (both off by default). Checkers
   and Connect 5 could check whether their tables have a flat bottom too: a table that pools several strengths into one low rating
   pulls every player below it up and every player above it down. A game whose grade isn't in centipawns may want its own
   `informative` limit as well.
