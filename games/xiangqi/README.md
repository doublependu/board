# Xiangqi

Chinese chess (象棋) in a pavilion on a floating island: captured pieces shatter, and the bot adapts to how you play. Play at [bo4.maize.live](https://bo4.maize.live).

## The rules

The standard moves: the horse's leg, the elephant's eye and the river, the palace, the cannon's screen. The generals may never face
each other on an open file. A player with no legal move loses. When a position comes round the third time, a side that got there
by perpetual check loses; if neither did, a side that perpetually chased the same unprotected piece loses; any other repetition is
a draw (a warning shows the second time round). 60 moves each with no capture, or no attacking pieces left on either side, draws.

The pieces carry their characters (帥 仕 相 傌 俥 炮 兵 / 將 士 象 馬 車 砲 卒), or, in the Pieces setting, a Western letter with a
diagram of how the piece moves. A move the rules refuse says why ("The horse's leg is blocked").

## The bot

Alpha-beta search (the shared `alphabeta.js`) over a mailbox board with Zobrist keys. Its evaluation counts material, piece-square
tables (adapted from ElephantEye's), the general's guard, and cannons and horses by the stage of the game; a small opening book
covers the Central Cannon and its answers. The top levels search with a node budget (about 1.2 s a move on a laptop).

## Lessons

21, in four tracks: Basic moves (6), Beginner (5), Intermediate (5) and Advanced (5: the iron bolt, smothered, double cannon and
horse-behind-cannon mates, chariot against advisors, soldier endgames, perpetual check and chase).

## Run and check

```bash
npm run dev                # this game's dev server, on port 5305
npm test                   # the rules (perft included), the bot, the explanations and every lesson
npm run build              # the build, the load budget and the dist check
npm run deploy -- --dry-run
```

The game's checks (`sim`, `balance`, `play`, `lessons`, `viewports`, `room`, `perf`, `loadtime`, `look`) are listed in the
[root README](../../README.md#checks).

What was built and measured: [`ai/next_0/xiangqi.md`](../../ai/next_0/xiangqi.md).

GPL-3.0-only; see the root [`LICENSE`](../../LICENSE) and [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
