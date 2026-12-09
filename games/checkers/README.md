# Checkers

English draughts on a floating island: jumped men shatter, and the bot adapts to how you play. Play at [bo1.maize.live](https://bo1.maize.live).

## The rules

English draughts: 8×8, dark squares, dark moves first. Captures are forced, and any capture may be chosen, not only the longest;
a multi-jump must be finished. Men move and capture forward only; kings move one square along any diagonal. A man that's crowned
ends its move. A player with no move loses. A draw by threefold repetition, or after 40 moves each with no capture and no man moved.

## The bot

Alpha-beta search (the shared `alphabeta.js`) over bitboards on the 32 dark squares, shared with the rules. Its evaluation counts
material (a man 100, a king about 140), the back-rank guard, the centre, mobility, tempo, runaway men and kings trapped in a
corner; a small opening book adds variety. Below full strength the shared curve softens it, and the mistake filter keeps out
two-for-ones in plain sight, except at the lowest levels.

## Lessons

19, in four tracks: Basic moves (5), Beginner (5), Intermediate (5: the two-for-one shot, the breeches, trapping a king, …) and
Advanced (4: the Move, First and Second Position, the breakthrough).

## Run and check

```bash
npm run dev                # this game's dev server, on port 5302
npm test                   # the rules, the bot, the explanations and every lesson
npm run build              # the build, the load budget and the dist check
npm run deploy -- --dry-run
```

The game's checks (`sim`, `balance`, `play`, `lessons`, `viewports`, `room`, `perf`, `loadtime`, `look`) are listed in the
[root README](../../README.md#checks).

GPL-3.0-only; see the root [`LICENSE`](../../LICENSE) and [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
