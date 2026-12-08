// Go: the shared boot with this game's definition, view, bot and island (a goban on a stone terrace, pines round it, in the morning).
import { boot } from '@board/shared/shell/boot.js';
import { BotClient } from '@board/shared/bots/client.js';
import pine from '@board/shared/assets/trees/pine.bin?url';
import conifer from '@board/shared/assets/trees/conifer-a.bin?url';
import juniper from '@board/shared/assets/trees/juniper.bin?url';
import def from './def.js';
import { GoView, dressGoban } from './view.js';

boot({
  def,
  createView: (stage) => new GoView(stage),
  createBot: () => new BotClient({
    spawn: () => (__SINGLE__
      ? import('./bot/worker.js?worker&inline').then((m) => new m.default())
      : new Worker(new URL('./bot/worker.js', import.meta.url), { type: 'module' })),
    local: () => import('./bot/brain.js').then((m) => m.createBrain())
  }),
  room: () => import('@board/shared/net/company.js'),
  env: {
    palette: 'morning',
    banners: [['#2b2b33', '#c9a24a'], ['#f2ede2', '#7a4a24']],
    dress: dressGoban,
    trees: () => import('@board/shared/render/environment/trees.js').then((m) => m.loadTrees([pine, conifer, juniper]))
  }
});
