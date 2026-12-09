# Connect 5

Five in a row (gomoku) on a goban, on a floating island: the bot reads threats deep, and adapts to how you play. Play at [bo3.maize.live](https://bo3.maize.live).

## The rules

Freestyle: five or more in a row wins (or exactly five, a setting), on 9×9, 13×13, 15×15 (the default) or 19×19. Black moves
first. A full board is a draw. The Swap opening (a setting) evens out Black's advantage: the first player places black, white,
black, and the second then plays on or swaps colours.

## The bot

Alpha-beta search (the shared `alphabeta.js`) over line shapes read from lookup tables, with a threat search: continuous fours
searched deep, open threes shallow. Its lower levels make plausible mistakes (missing your open three, never your four).

## Lessons

18, in four tracks: Basic moves (4), Beginner (5), Intermediate (5) and Advanced (4, the Swap opening among them).

## Run and check

```bash
npm run dev                # this game's dev server, on port 5304
npm test                   # the rules, the bot, the view, the explanations and every lesson
npm run build              # the build, the load budget and the dist check
npm run deploy -- --dry-run
```

The game's checks (`sim`, `balance`, `play`, `lessons`, `viewports`, `room`, `perf`, `loadtime`, `look`) are listed in the
[root README](../../README.md#checks).

What was built and measured: [`ai/next_0/connect5.md`](../../ai/next_0/connect5.md).

GPL-3.0-only; see the root [`LICENSE`](../../LICENSE) and [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
