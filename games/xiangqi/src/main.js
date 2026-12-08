// Xiangqi isn't built yet (Part of ai/plan_0.md's wave): the island with its board. The wave's session replaces this with the
// shared boot (see games/checkers/src/main.js and shared/API.md).
import { stub } from '@board/shared/shell/stub.js';
import { LineBoard } from '@board/shared/render/boards/lines.js';

stub({
  title: 'Xiangqi',
  board: (tier) => new LineBoard({ cols: 9, rows: 10, labels: null, margin: 0.7, textureSize: tier.boardTex ?? 2048 })
});
