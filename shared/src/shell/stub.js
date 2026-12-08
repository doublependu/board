// A game not built yet: the island with the game's board, and a card saying so. Its folder has no wrangler.jsonc, so it isn't deployed;
// the wave's session replaces main.js with the real boot.
import { probeDevice, chooseTier } from '../quality.js';
import { Stage } from '../render/stage.js';
import { DEFAULT_SETTINGS } from '../save/slots.js';
import { h } from './ui.js';

/** @param o.board (tier) → a board with .group, .hx, .hz (a SquareBoard, LineBoard or PointsBoard) */
export async function stub({ title, sub, board, env = {} }) {
  const info = probeDevice();
  if (!info.webgl2) return;
  const canvas = document.getElementById('gl');
  const tierName = chooseTier(info);
  const stage = new Stage(canvas, { tierName, info, settings: { ...DEFAULT_SETTINGS }, env });
  const b = board(stage.tier);
  stage.scene.add(b.group);
  stage.setBoard({ hx: b.hx, hz: b.hz, height: 0.45 });
  stage.rig.intro = 0;
  stage.start();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__tti = performance.now() - (window.__t0 || 0);
  const loading = document.getElementById('loading');
  loading?.classList.add('fade');
  setTimeout(() => loading?.remove(), 600);
  document.getElementById('ui').append(h('div', { class: 'overlay' }, h('div', { class: 'panel' },
    h('h2', {}, title), h('p', { class: 'lead' }, sub ?? 'Coming soon to the sky island.'),
    h('p', { class: 'links' }, h('a', { href: 'https://maize.live/', target: '_blank', rel: 'noopener' }, 'More games on Maize.Live')))));
  window.__game = { tti: () => window.__tti, stub: true };
}
