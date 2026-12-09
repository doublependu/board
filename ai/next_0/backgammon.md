# Backgammon (plan 0, Part 7): what's in, what was measured, what's left

Branch `game/backgammon`, from `main` after Go (`ba16d0c`). The game is in `games/backgammon/`, served at `bo0.maize.live`
(`wrangler.jsonc`), dev port 5301. Screenshots are in `ai/next_0/backgammon/`.

Two sessions built it, alone in the main checkout (plan 0 goes one game at a time). The first wrote the rules, the bot (expectimax
over a hand-written evaluation), the strategies and the tools, and committed them (`484f071`, `28f93fb`). The second, after a context
summary, wrote the front end (board, input, lessons, the room's dice), brought in the trained network, and tuned and measured
everything below.

## What's in

- **Rules** (`src/rules.js`): standard Backgammon. The opening roll decides who starts, with those two numbers. Both dice must be used
  if they can, else the higher. Hits, the bar, entering, bearing off (a higher number from the highest point held). Gammons and
  backgammons. The doubling cube (no Jacoby, no beavers, no automatic doubles). Matches to 3, 5 or 7 with the Crawford rule. Dice
  from the game's seed, so a replay, a checkpoint and a room all see the same rolls. A resignation concedes what the game would
  count now (`kindNow`: a gammon or a backgammon until a checker is off), so resigning never dodges a gammon. 15 tests.
- **Moves as steps**: a play is made a checker step at a time. `nextSteps` offers only the steps that can still end in a legal play,
  so the both-dice rule is kept as you go and a step that would break it is never offered.
- **The score** (`src/score.js`): single games keep a running score (points, the cube and gammons included); matches keep the match
  score and the Crawford game. Kept per mode (against the bot, or with a friend here) in localStorage; a game is counted once.
- **Board and pieces** (`src/view.js`): a wooden case open on the table. Felt weave, painted points, the numbers turned to the side
  whose turn it is. 30 checkers, two pairs of dice, the cube. A step hops from point to point; a hit knocks the blot spinning onto
  the bar; bearing off tips the checker onto its edge in the tray. Dice are thrown with the shared analytic tumble, baked once per
  roll (cached by its key, so a rewind throws the same). The cube floats when offered and sits by its owner once taken.
- **Input** (`src/input.js`, plan 0's list):
  - tap the dice's place (or 🎲 Roll) to roll, the cube (or Double) to double;
  - tap a checker to see where each die takes it (a ring on each point, with one die or more), then tap a ring, or drag the checker;
  - a double tap on the checker picked up moves it by the higher die;
  - steps stay undoable (↶ Undo step) until ✓ Confirm, or a tap on the dice (the **confirm** setting, on; off, the last step plays;
    never in a lesson);
  - bearing off goes by itself once there's no contact and all your checkers are home (the **autoBear** setting, on): the play that
    bears off the most, then leaves the fewest pips, then covers the most points (`rules.bearOffPlay`, tested);
  - **the magnet**: a point is a column 19–26 CSS px wide on a phone, under the 28 px touch minimum. No 15-column board is wider on a
    390 px screen, so a tap that misses snaps to the nearest legal point within 1.25 columns: a target of the checker picked up first,
    else a checker that can move (`view.nearest`). A drop that misses never picks up another checker. Checked in the browser on the
    smallest phone: 5 of 5 plays made with every tap 0.75 of a column off its point;
  - taps and drags that come while a step still hops are queued and played when it lands;
  - on a landscape screen the game's buttons (Roll, Double, Confirm, Undo step, Take, Drop) stand under the plates, clear of the board
    (the shell puts them at the bottom right, over White's home points).
- **The bot** (`src/bot/brain.js`, `src/bot/net.js`, `src/bot/weights.js`):
  - **the evaluation is a neural network** in the TD-Gammon style (plan 0's stretch goal): 32 sigmoid units over Tesauro's encoding,
    three outputs (win, gammon won, gammon lost). Trained by self-play (`tools/train.mjs`, TD(λ)) for 240 000 games, shipped int8
    (8.6 KB of base64). At one ply it beats the hand-written evaluation (`eval.js`, kept as the fallback and the trainer's yardstick)
    in 62% of 400 games. Three sizes trained for an hour each: 32 units reached 65–67.5%, 48 units 61–65%, 80 units 62–65%;
  - every level plays one ply over its own plays with the network, the top level two plies (the opponent's 21 rolls, the best 10
    plays). Two plies over one: 59.5% (200 games), 57–58% in sim. 53 ms a move on this PC (worst 176 ms);
  - the book openings: 9 of the 15 opening rolls played as the books do, at one ply and at two (`tools/openings.mjs`);
  - **the cube**: Janowski's take point for money play, `(L − 0.5) / (W + L + 0.5x)` with cube efficiency x = 0.68 (25% with a dead
    cube, 21.4% live and gammonless, higher with gammons against the taker). A double comes once the other side is within 9% of its
    take point (gammonless from about 70%), and not when too good (play on for the gammon). The first rules (double at 68%, take at a
    cubeless equity above −0.52) met exactly once the network's gammon rates (25–30% of wins, realistic) came in: every double was a
    drop, and balance games ended after a few turns;
  - the bot resigns only a race it can't win with a checker already off (a single). The director's chess rule (four moves of it
    hopeless) had it resign 40 of the Learner's 200 games, conceding gammons and backgammons it wasn't losing (once 12 points);
  - the hint and the analysis are one ply, L9's search with no noise (below);
  - tests: 9 (legal plays at every level, determinism, book openings, cube decisions, the take point, the director's curve, grade,
    hint, the ladder).
- **Levels** (`src/skill.js`): a ladder of measured rows at the fixed levels' elos (350 + 230 × (L − 1)). Below the top, a level is the
  network at one ply plus noise on each play's score, now and then an oversight (a random play) at the bottom, and noise on the cube's
  lines:

  | Elo | Level | Plies | Noise (points) | Oversight | Cube noise |
  | --- | --- | --- | --- | --- | --- |
  | 300 | (floor) | 1 | 1.2 | 75% | 0.4 |
  | 350 | L1 | 1 | 0.92 | 42% | 0.35 |
  | 580 | L2 | 1 | 0.72 | 15% | 0.25 |
  | 810 | L3 | 1 | 0.57 | 6% | 0.18 |
  | 1040 | L4 | 1 | 0.46 | 2% | 0.13 |
  | 1270 | L5 | 1 | 0.37 | 0 | 0.09 |
  | 1500 | L6 | 1 | 0.30 | 0 | 0.06 |
  | 1730 | L7 | 1 | 0.225 | 0 | 0.04 |
  | 1960 | L8 | 1 | 0.14 | 0 | 0.02 |
  | 2190 | L9 | 1 | 0.04 | 0 | 0.01 |
  | 2400 | L10 | 2 (best 10) | 0 | 0 | 0 |

- **The adaptive bot**: the shared director, with two Backgammon parts.
  - **`directorCp`** (a new optional `def.skill` hook): the bot's equity → the director's centipawns. A plain scale put "clearly
    ahead" (250) at 0.375 points, a 63–65% favourite, just past the doubling point, so the bot doubled and then played up to 300 below
    its level. Now 250 is 0.85 points (about an 80–85% favourite), 950 is 1.2, and past 1.45 the game is decided.
  - **`streakCap` 4**: the grade can't see the cube (cube decisions aren't graded), so results move the rating faster, as Connect 5's
    do.
  - The skill table, measured (`tools/calibrate.mjs`, 12 games a level, each player against a bot of its own strength; a play's loss
    is best − chosen by the one-ply grade, forced plays, rolls and the cube left out):
    [[213.9, 330], [208.1, 350], [132.5, 580], [103.5, 810], [79.2, 985], [63.9, 1270], [58.6, 1500], [31.8, 1730], [24.7, 1960],
    [8, 2290]]. The strategies' strength on the bot's scale (`--vs`): Novice 330 (75% against 300, 40% against 350), Solid 930 (60%
    against 810, 43% against 1040), the Learner 2280 (59% against 2190, 44% against 2400), all with the cube off.
- **Lessons** (`src/lessons/index.js`): 20, in plan 0's four groups. Basics (6): the board, moving, blots and hits, the bar, doubles,
  bearing off. Beginner (5): the openings, shots, a prime, the race, the cube. Intermediate (5): priming, anchors, the blitz, bearing
  off safely, the take. Advanced (4): gammons, too good to double, running, match play and Crawford. 41 tests (15 checkers a side in
  every setup, the dice, says).
- **Online** (`src/roomdice.js`, plan 0's Decision 9): the dice come from both players, through hash chains, so neither can choose
  them.
  - Each page keeps a chain (800 links from a random secret, in localStorage) and logs its head for the game (`chain` op).
  - To roll, the roller shows its next link, then the other page answers with its own (`link` ops); each link must hash to the last
    one shown from that chain (`verifyNext`). The roll is the two links combined: `1 + int % 6` for each die.
  - The roller commits first, and the answer comes from a chain fixed before the roll began, so neither link can be chosen after
    seeing the other. A roll can't be played as a move op (`def.opOnly`), and a new head is refused while a roll is being made.
  - The other page answers by itself (on the op, and every second from `def.roomTick`); the auto-roll setting rolls for you online
    too. Rooms play single games with the cube.
  - 3 tests at a real `Table` (a roll from both links; a link out of its chain, a roll as a move, a new head mid-roll refused; a whole
    game, the same after a snapshot round trip).
- **Settings**: single games or a match to 3, 5 or 7; the cube on or off; roll for me when I can't double (off); confirm each play (on);
  bear off for me once there's no contact (on).
- **The look**: the sunset palette; olive, conifer and plum trees; White `#f7f3ea`, Black `#3a2a2e`.

## What was measured

- **Tests**: game `npm test` 68/68 (rules 15, bot 9, lessons 41, room dice 3). Root `npm test`: 287/287 (every game).
- **Build**: 216.3 KB gzip before play (budget 250 KB; the network adds 9 KB); check-dist ok, `backgammon.html` 1.26 MB opens from
  disk. The root `npm run build` builds every game within budget. `npm run deploy -- --dry-run`: 27 files read from `dist`, stopped
  before upload, as it should.
- **`npm run sim`** (400 games a pairing, the cube off, sides alternating): every step passes.

  | Pairing | Wins | Points a game |
  | --- | --- | --- |
  | L2 vs L1 | 78.0% | 1.25 |
  | L3 vs L2 | 67.5% | 0.79 |
  | L4 vs L3 | 68.5% | 0.74 |
  | L5 vs L4 | 58.3% | 0.43 |
  | L6 vs L5 | 58.3% | 0.36 |
  | L7 vs L6 | 56.8% | 0.31 |
  | L8 vs L7 | 60.8% | 0.40 |
  | L9 vs L8 | 55.3% | 0.23 |
  | L10 vs L9 | 58.0% (57.0% on another seed, 600 games) | 0.22 |

  On the way: the hand-written evaluation's upper steps were too close (two plies over one only 53%); the network's first ladder
  failed L8–L10 (48–53%) until the noise was spread up the ladder and the bottom, which had room (84%, 73%), was compressed.
- **The top level against Solid**, the cube on (`sim --vs solid --levels 10 --cube`, 400 games): Solid wins 15.5%, the top level
  2.71 points a game (target: 0.3 or more).
- **Solid against the levels, the cube on** (200 games each): 77.5% against L2 (+1.26 points a game), 66.0% L3 (+0.07), 62.0% L4
  (−0.28), 54.5% L5 (−0.53), 43.5% L6 (−0.83). With the cube Solid wins like a 1350 player and loses points like an 800 one.
- **`npm run balance`** (200 games a strategy: 4 fresh players of 50; targets: every strategy 35–60% after game 5, Solid 40–60%, Novice
  25% or more and at least one win in its first five):

  | Seed | Solid after game 5 | Learner after game 5 | Novice |
  | --- | --- | --- | --- |
  | 4321 | 61% (60, 58, 64, 60 by player) | 55% | 48% after game 5 (47, 47, 51, 49), 40% in its first five, rating 401 |
  | 9 | 57% | 57% | |
  | 777 | 58% | 56% | |

  Before the cube and director fixes (above): the Learner 64–68% (a two-ply hint as strong as the top), games ending after a few
  turns in a dropped double, and 40 resignations in 200 games.
- **Calibration**: the table and the strategies' elos above.
- **Through the interface** (`npm run play`): Solid against the adaptive bot on a phone (50 moves through the board, 17 plays with
  Confirm; on the final code, 2 more games, 100 moves) and on a laptop (78 moves, by drags); the Learner on a laptop (35, the play read
  from 💡's toast); the clicker on a phone (50) and a laptop (33). 0 scene issues, 0 page errors. On the phone held sideways, after the move of the buttons: a game, 30 moves. `npm run lessons`:
  20/20. With the shared changes, Go (laptop) and Checkers (phone) still play cleanly through the board, and Go's room check passes.
- **`npm run viewports`**: 9 profiles and a lesson, 0 problems. First there were 58: the corners were an 8×8 board's (Backgammon now
  exports its own). The check doesn't see a plate over the board, so by eye: on the 640×360 phone the plates covered White's
  13-point. The plate's caps now take two lines, and on landscape screens up to 840 px wide the bot's name ("Bot · adaptive") wraps,
  so the plate fits the 28% of the width the camera keeps clear beside the board.
- **`npm run room`** (four pages, 30 plies, the dice from both chains): every check passes, `--lag` too (150 ms ± 50 each way, the
  connection cut every 45 s).
- **The magnet** (a browser script on the smallest phone): 5 of 5 plays made with every tap 0.75 of a column off its point.
- **`npm run perf`** (this PC's RTX 3060 at CPU ×1, ×4 and ×6, then SwiftShader): with the GPU, 60 fps (p95 16.7–16.8 ms) at every
  level, at rest, during a play and during a hit, at every CPU throttle, no long frames. Low draws 107–109 calls (29 000 triangles),
  Medium 118 (69 000); High shows 1, the post-processing pass that ends the frame. Heap 12–19 MB. SwiftShader (no GPU): Low 15 fps at
  rest (p95 83 ms), 14 during a play, 16 during a hit; Medium and High dropped to Low by themselves, as in Go and Checkers. Plays now
  list their hits as `capturePoints`, so perf and look find a hit to measure.
- **`npm run loadtime`** (median of 5 cold loads): laptop 413 ms, phone 742 ms, slow phone 1132 ms; 211–215 KB over the wire.
- **`npm run look`**: 36 screenshots. One miss, on the phone held sideways: a play from the bar ending on White's 1-point wasn't taken.
  Replayed from its seed, it failed every time on landscape screens: the shell's game buttons sit at the bottom right there, over
  White's points 1–3, and the tap on the 1-point pressed ↶ Undo step. Backgammon's buttons now go under the plates in landscape
  (`index.html`); checked on eight profiles (the play taken, no board point under a button). The full look again: 36 screenshots, no misses.

## What's left

- **Solid wins 57–61% after game 5** (three seeds of 200 games), near the top of the 40–60% target. It takes most doubles a strong
  player would drop, which wins games and loses points: the bot itself, taking every double, won 61.7% of its games against itself at
  L5 and lost 0.51 points a game. The grade leaves the cube out, so Solid's rating rests on results. Its new drops (two on the bar,
  25% behind, or one on the bar against a five-point board) are what a solid player does, but they rarely come up.
- **The top step is the narrowest**: two plies over this network are worth 55–58% over one (52.3% on one 300-game run, 53.8% with the
  best 16 plays instead of 10). A bigger or longer-trained network (Tesauro's extra inputs: the pip count, hit chances), or a deeper
  search at the top, would widen it and give a stronger hint.
- **The one-ply grade can't place players above about 2200**: the top level's two-ply plays "lose" 21 mp a play by it.
- **Online**: single games only (no matches), and automatic bearing off isn't online (rooms don't use `def.auto`).
- **Resigning**: a player who resigns concedes what the game would count now (mid-game a gammon or a backgammon), and the confirm box
  doesn't say how many points that is. Offering a resignation at a level (single, gammon, backgammon) is the Backgammon way.
- **Pausing drops the steps made** (the controller clears the input on pause).
- **The plates show the score before the game until it ends**; once it's over, the winner's plate counts the game too (fixed late:
  the plate said 0 while the result said 2–2).
- Novice's games are long, 622 plies on average (it hits everything, and so does the bot at the bottom).

## Shared requests

Done on `main` after the merge: the viewports check (3, its last part: every board point against the interface; Go, Checkers and
Connect 5 pass it as they are, so the shell keeps its layout) and the review of the new hooks (1, in `shared/API.md`). The rest are
open.

1. **The new hooks are new shared interface** (all optional, default behaviour unchanged): `def.options(settings, ctx)`, `def.opOnly`,
   `def.roomTick`, `def.skill.directorCp`, the input's `takesWhileBusy` (a press during the game's own animation is a drag, not an
   orbit) and `awaitsConfirm` (`__game.awaitsConfirm`, which `lib.playMove` answers by pressing the game's Confirm button), a move's
   `drags` (the human driver drags each in turn), `__game.draws()`, viewports' `SNAP`, and two-line plate caps (`white-space: pre`).
   Review them as such.
2. **The director's resignation is chess's**: four hopeless moves and the bot resigns. Where a resignation concedes more than the loss
   (Backgammon's gammons), the game needs a say; Backgammon keeps its score above the line elsewhere (`brain.js`). A
   `def.skill.canResign(match)` would be cleaner.
3. **The landscape layout** can put the interface over the board, and no check sees it:
   - `computeInsets` doesn't count a plate wider than 35% of the screen, and caps the left inset at 28%, so a plate past 28% covers
     the board. Backgammon narrowed its plates (`index.html`);
   - `#game-actions` sit at the bottom right, over the board's near corner. Backgammon moves them under the plates, in the column the
     camera keeps clear (`index.html`); the shell could do this for every game;
   - `npm run viewports` checks that the corners are on screen, not that the interface leaves them visible. It could check each board
     point against the HUD's rectangles (Backgammon's look found the button only by a missed play).
4. **Pause clears the input**, steps made included. Clearing only the selection would keep a half-made play.
5. **A points board reports no `cell`** to `__game.board()`, so viewports used 1 world unit unless the game exports `CELL` (a point
   column is 0.68). `board()` could report `col` for a points board.
6. **Go's clicker** can pinch the points it needs off the screen before its move; Backgammon's resets the view first. Go's could too,
   or `lib.playMove` could reset the view when a point is off screen.
7. **`DieView`** sorted faces from an index buffer that RoundedBoxGeometry no longer has in this three.js: fixed (non-indexed geometry
   uses its vertices in order). Any game with dice needed it.
8. **The room check** now handles a first mover in either seat, a move the room decides (the dice: it records the move the table
   took), a game with no draws (seat 0 resigns from the menu instead), and waits for the next game as long as its timer.
9. Backgammon's balance runs several fresh players per strategy (`--players`, 4) to use every core; Go's and Connect 5's could too.
