# Go

Go on a floating island, 5×5 to 19×19: captured groups crumble to pebbles, and the bot adapts to how you play. Play at [bo2.maize.live](https://bo2.maize.live).

## The rules

Chinese area scoring, positional superko, no suicide. Komi 7.5 on 9×9 and up, 9 on 7×7 (a tie can happen), 0.5 with a handicap;
handicap stones go on the star points. Capture Go (first capture wins, or 3 or 5 stones) is the default on 5×5 and a mode on any
size. After two passes the game marks the dead stones; a tap on a group changes its marking, and Done ends the game once both
agree. On a phone held upright, a loupe magnifies the point under your finger on the larger boards.

## The bot

Monte Carlo tree search (the shared `mcts.js`, UCT with RAVE), its priors from 3×3 patterns and tactics: captures, saving a chain
in atari, ladders. The levels scale its playouts; the adaptive bot picks the level from how you play.

## Lessons

21, in four tracks: Basic (6), Beginner (5), Intermediate (5) and Advanced (5). A Node test plays every lesson and checks what it
claims (the ladder, the net, the race).

## Run and check

```bash
npm run dev                # this game's dev server, on port 5303
npm test                   # the rules, the engine, the bot, the view and every lesson
npm run build              # the build, the load budget and the dist check
npm run deploy -- --dry-run
```

The game's checks (`sim`, `balance`, `play`, `lessons`, `viewports`, `room`, `perf`, `loadtime`, `look`) are listed in the
[root README](../../README.md#checks).

What was built and measured: [`ai/next_0/go.md`](../../ai/next_0/go.md).

GPL-3.0-only; see the root [`LICENSE`](../../LICENSE) and [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
