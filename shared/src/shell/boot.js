// The boot order every game shares (from Sky Arena Chess's main.js): probe the device → renderer, island and board → shell → first
// frame (time to interactive) → deferred work (the physics worker, the trees, the room client). A game's main.js is one call:
//   boot({ def, createView, createBot, env })
import { probeDevice, chooseTier, stepTier, idleMotion, TIERS } from '../quality.js';
import { Stage } from '../render/stage.js';
import { Synth } from '../audio/synth.js';
import { UI } from './ui.js';
import { Controller } from '../game/controller.js';
import { attachInput } from '../game/input.js';
import { Saves } from '../save/slots.js';
import { installTestHooks } from './testHooks.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

/**
 * @param o.def        the game definition (API.md)
 * @param o.createView (stage) → the game's view
 * @param o.createBot  () → a BotClient
 * @param o.env        the island's options (palette, banners, trees, dress)
 * @param o.room       () => import('…/net/company.js') when the game plays online (optional until then)
 */
export async function boot({ def, createView, createBot, env = {}, room = null, defaults = {} }) {
  const game = typeof __GAME__ !== 'undefined' ? __GAME__ : { id: def.id, title: def.title, repo: '', singleName: `${def.id}.html` };
  const audio = new Synth();
  const ui = new UI({ audio, def, game });
  try {
    ui.progress(12, 'Checking your device…');
    const info = probeDevice();
    if (!info.webgl2) {
      ui.fatal('<h2>WebGL 2 is not available</h2><p>This game needs a browser with WebGL 2 (any up-to-date Chrome, Edge, Firefox or Safari). Hardware acceleration may be turned off.</p>');
      return;
    }
    const saves = new Saves(def.id, def.rules, defaults);
    const settings = saves.loadSettings();
    const autoTier = chooseTier(info);
    const params = new URLSearchParams(location.search);
    const forced = params.get('quality');
    const tierName = forced && TIERS[forced] ? forced : settings.graphics === 'auto' ? autoTier : settings.graphics;
    audio.setVolume(settings.volume);
    audio.setMuted(!settings.sound);

    ui.progress(35, 'Raising the island…');
    await nextFrame();
    const canvas = document.getElementById('gl');
    const stage = new Stage(canvas, { tierName, info, settings, env });
    const view = createView(stage);
    stage.setView(view);
    view.setLabels?.(settings.coords);
    const bot = createBot();
    const ctrl = new Controller({ def, stage, view, ui, bot, audio, settings, saves });
    stage.computeInsets = () => computeInsets(stage);
    stage.onRebuilt = () => ctrl.updateHighlights();
    stage.view = view;

    ui.progress(70, 'Setting up the board…');
    await nextFrame();
    try { await stage.renderer.compileAsync(stage.scene, stage.rig.camera); } catch { /* older drivers */ }
    ui.progress(92, 'Almost there…');
    stage.rig.intro = params.has('test') ? 0 : 1;
    stage.start();
    stage.listeners.add((dt) => { if (stage.rig.intro > 0) stage.rig.intro = Math.max(0, stage.rig.intro - dt / 2.4); });
    await nextFrame();
    await nextFrame();
    performance.mark('tti');
    window.__tti = performance.now() - (window.__t0 || 0);
    ui.progress(100, '');
    ui.hideLoading();
    attachInput(canvas, stage, ctrl, ui);
    const showTitle = () => {
      ctrl.phase = 'title';
      ui.showHud(false);
      ui.setActions([]);
      ui.showTitle({ hasAutosave: !!saves.loadAutosave(), hasSlots: saves.loadSlots().some(Boolean), rating: ctrl.player.games ? ctrl.player.rating : null });
    };
    ctrl.showTitle = showTitle;
    showTitle();

    // ---- what the shell's buttons do ----
    let tutorial = null;
    const lessons = async () => (tutorial ??= await import('../tutorial/engine.js').then((m) => m.createTutorial({ def, ctrl, ui, stage, saves })));
    ui.on('newGame', (side) => { audio.ensure(); ctrl.newGame({ mode: 'bot', side }); });
    ui.on('local', () => { audio.ensure(); ctrl.newGame({ mode: 'local' }); });
    ui.on('practice', (level) => { audio.ensure(); ctrl.newGame({ mode: 'bot', side: 0, level }); });
    ui.on('continue', () => { audio.ensure(); const s = saves.loadAutosave(); if (s) ctrl.restore(s); });
    ui.on('pause', () => ctrl.pause());
    ui.on('resume', () => ctrl.resume());
    ui.on('save', () => ctrl.openSave());
    ui.on('load', () => ctrl.openLoad());
    ui.on('undo', () => ctrl.undo());
    ui.on('hint', () => ctrl.hint());
    ui.on('resetView', () => { stage.rig.resetView(); stage.rig.refit(); });
    ui.on('resign', async () => { if (await ui.confirm('Resign this game?', 'Resign')) ctrl.resign(); });
    ui.on('rematch', () => (ctrl.mode === 'local' ? ctrl.newGame({ mode: 'local' }) : ctrl.newGame({ mode: 'bot', side: ctrl.humanSide, level: ctrl.practiceLevel, variant: ctrl.variant })));
    ui.on('switchSides', () => ctrl.newGame({ mode: 'bot', side: ctrl.humanSide ^ 1, variant: ctrl.variant }));
    ui.on('menuItem', (id) => { audio.ensure(); def.menuItems?.find((it) => it.id === id)?.run(ctrl, ui); });
    ui.on('menu', () => { ctrl.resume(); ctrl.token++; ctrl.bot.cancel(); tutorial?.stop(); ui.closeAll(); showTitle(); });
    ui.on('settings', () => openSettings());
    ui.on('stats', () => ui.showStats(saves.loadStats(), ctrl.player.games ? ctrl.player.rating : null));
    ui.on('learn', async () => { const t = await lessons(); t.openMenu(); });
    let company = null;
    ui.on('online', async () => {
      ui.close('pause');
      ctrl.resume();
      if (!room) { ui.toast('Online play is coming soon.'); return; }
      // a file:// page has a null origin, which a room server may refuse: play online on the website
      if (location.protocol === 'file:') { window.open(game.site, '_blank', 'noopener'); return; }
      company ??= (await room()).openCompany(ctrl, ui, def);
      company.open();
    });
    ctrl.onLeftRoom = showTitle;

    function openSettings() {
      ui.showSettings(settings, {
        autoTier, tier: stage.tierName, gpu: info.gpu.slice(0, 60), fps: Math.round(1000 / stage.governor.ema),
        pixelRatio: (stage.pixelRatio || 1).toFixed(2),
        idleAuto: idleMotion('auto', { coarse: info.coarse, tier: stage.tierName, reducedMotion: settings.reducedMotion })
      }, (key, value) => {
        settings[key] = value;
        saves.saveSettings(settings);
        if (key === 'graphics') { stage.setTier(value === 'auto' ? autoTier : value); ui.toast(`Graphics: ${stage.tierName}`); }
        else if (key === 'sound') { audio.setMuted(!value); if (value) audio.ensure(); }
        else if (key === 'reducedMotion') stage.rig.reducedMotion = value;
        else if (key === 'coords') view.setLabels?.(value);
        else if (key === 'view') ctrl.placeCamera(false);
        else if (key === 'difficulty' || key === 'hints') ctrl.afterPositionChange();
        ctrl.updateHighlights();
        ctrl.plates();
      });
    }

    // ---- the quality governor ----
    stage.onTierDrop = (why) => {
      if (settings.graphics !== 'auto' || stage.tierName === 'low') return;
      const next = stepTier(stage.tierName, -1);
      stage.setTier(next);
      ui.toast(`Graphics lowered to ${next} to keep things smooth: change it in Settings.`, 4000);
      ctrl.log('tierDrop', { why, to: next });
    };
    stage.onContextLost = () => ui.toast('Graphics were reset by the browser: restoring…');
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !ctrl.room && !ctrl.lesson && ctrl.phase !== 'title' && !ctrl.paused && ctrl.phase !== 'over') ctrl.pause();
    });
    window.addEventListener('resize', () => stage.refreshInsets());

    // ---- deferred work, once play is possible ----
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
    idle(() => stage.destruction.start({ physics: !info.saveData }), { timeout: 1500 });
    idle(() => stage.warmup(), { timeout: 2500 });
    idle(() => stage.env.loadTrees(), { timeout: 3000 });
    // Back into a room after a reload (p3p2 keeps its session in sessionStorage), or an invite link (?room=): load the room client,
    // which rejoins (or asks "Join?") without opening its panel. Any other visit loads nothing of it and asks no server anything.
    let inRoom = false;
    try { inRoom = !!sessionStorage.getItem(`p3p2:session:sky-arena-${def.id}`); } catch { /* storage blocked */ }
    if (room && (params.has('room') || inRoom) && location.protocol !== 'file:') {
      room().then((m) => { company ??= m.openCompany(ctrl, ui, def); }).catch((e) => console.warn('room client', e));
    }

    installTestHooks({ stage, ctrl, ui, info, settings, lessons, def });
    return { stage, ctrl, ui };
  } catch (e) {
    console.error(e);
    ui.fatal(`<h2>Something went wrong</h2><p>${String(e?.message || e)}</p><p><a href="">Reload</a></p>`);
  }
}

/** The screen areas the HUD covers, so the camera fits the board in the free space */
export function computeInsets(stage) {
  const W = stage.width, H = stage.height;
  const ins = { top: 8, right: 8, bottom: 8, left: 8 };
  const hud = document.getElementById('hud');
  if (!hud || hud.hidden) return ins;
  const portrait = H > W * 1.05;
  for (const id of ['p-top', 'p-bottom', 'btn-menu', 'hud-actions-top', 'hud-actions', 'game-actions', 'coach']) {
    const el = document.getElementById(id);
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    if (portrait) {
      if (r.bottom < H * 0.4) ins.top = Math.max(ins.top, r.bottom + 4);
      else if (r.top > H * 0.6) ins.bottom = Math.max(ins.bottom, H - r.top + 4);
    } else if (r.right < W * 0.35 && r.height < H * 0.7) {
      ins.left = Math.max(ins.left, Math.min(r.right + 6, W * 0.3));
    }
  }
  if (!portrait) { ins.left = Math.min(ins.left, W * 0.28); ins.right = Math.max(ins.right, 60); ins.top = 10; ins.bottom = 10; }
  return ins;
}
