// Xiangqi: the shared boot with this game's definition, view, bot and island (a board in a small pavilion with lanterns, at night,
// plum and cherry trees round it).
import { boot } from '@board/shared/shell/boot.js';
import { BotClient } from '@board/shared/bots/client.js';
import plum from '@board/shared/assets/trees/plum.bin?url';
import cherry from '@board/shared/assets/trees/cherry.bin?url';
import broadleaf from '@board/shared/assets/trees/broadleaf-b.bin?url';
import def from './def.js';
import { XiangqiView, BOARD, CELL } from './view.js';
import { pavilionDress } from './pavilion.js';

boot({
  def,
  createView: (stage) => new XiangqiView(stage),
  createBot: () => new BotClient({
    spawn: () => (__SINGLE__
      ? import('./bot/worker.js?worker&inline').then((m) => new m.default())
      : new Worker(new URL('./bot/worker.js', import.meta.url), { type: 'module' })),
    local: () => import('./bot/brain.js').then((m) => m.createBrain())
  }),
  room: () => import('@board/shared/net/company.js'),
  env: {
    palette: 'night',
    banners: [['#b01e28', '#f2d38a'], ['#1d1916', '#e9dcc0']],
    dress: pavilionDress({ hx: ((BOARD.cols - 1) / 2 + BOARD.margin) * CELL, hz: ((BOARD.rows - 1) / 2 + BOARD.margin) * CELL }), // the corner lanterns stand just outside
    trees: () => import('@board/shared/render/environment/trees.js').then((m) => m.loadTrees([plum, cherry, broadleaf]))
  }
});
