// Backgammon: the shared boot with this game's definition, view, bot and island (a backgammon case on the table, olives and cypresses
// round it, at sunset).
import { boot } from '@board/shared/shell/boot.js';
import { BotClient } from '@board/shared/bots/client.js';
import olive from '@board/shared/assets/trees/olive.bin?url';
import cypress from '@board/shared/assets/trees/conifer-b.bin?url';
import plum from '@board/shared/assets/trees/plum.bin?url';
import def from './def.js';
import { BackgammonView } from './view.js';

boot({
  def,
  createView: (stage) => new BackgammonView(stage),
  createBot: () => new BotClient({
    spawn: () => (__SINGLE__
      ? import('./bot/worker.js?worker&inline').then((m) => new m.default())
      : new Worker(new URL('./bot/worker.js', import.meta.url), { type: 'module' })),
    local: () => import('./bot/brain.js').then((m) => m.createBrain())
  }),
  room: () => import('@board/shared/net/company.js'),
  env: {
    palette: 'sunset',
    banners: [['#efe4cf', '#9c3b2f'], ['#3a2a2e', '#e9d3a6']],
    trees: () => import('@board/shared/render/environment/trees.js').then((m) => m.loadTrees([olive, cypress, plum]))
  }
});
