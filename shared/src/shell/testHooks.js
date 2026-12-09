// Read-only probes for the playtests (Playwright), from Sky Arena Chess: moves still go through the interface; these report state
// and where things are on screen. On in dev builds, or with ?test.
export function installTestHooks({ stage, ctrl, ui, info, settings, lessons, def }) {
  const enabled = import.meta.env?.DEV || new URLSearchParams(location.search).has('test');
  if (!enabled) return;
  const hooks = {
    version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev',
    game: def.id,
    tti: () => window.__tti,
    info: () => ({ ...info, tier: stage.tierName, pixelRatio: stage.pixelRatio, bench: stage.governor.benchResult || null, emaMs: stage.governor.ema }),
    state: () => ctrl.state(),
    legal: () => ctrl.match.legal().map((m) => ({ ...m, move: undefined })),
    /** false for a game with no draw offers (def.draws: the room tool resigns instead) */
    draws: () => ctrl.def.draws !== false,
    /** Where a board point is on screen (CSS px) */
    screenOf: (point, y) => ctrl.view.screenOf(point, y),
    pxPerUnit: () => stage.pxPerUnit(),
    /** The board on show: its cell (world units) and its corner points (a grid's; null for other boards), for the viewport checks */
    board: () => {
      const b = ctrl.view.board;
      if (!b) return null;
      const [cols, rows] = b.cols && b.rows ? [b.cols, b.rows] : b.size ? [b.size, b.size] : [0, 0];
      return { cell: b.cell ?? null, corners: cols ? [0, cols - 1, (rows - 1) * cols, rows * cols - 1] : null, points: cols ? cols * rows : null };
    },
    /** Whether a tap on a point only shows a ghost first (placing with confirm), for the driver */
    confirmsPlace: (pointerType) => !!ctrl.input?.confirmMode?.(pointerType),
    /** Whether a move made on the board waits for the game's Confirm button (Backgammon's play, its confirm setting), for the driver */
    awaitsConfirm: () => !!ctrl.input?.awaitsConfirm?.(),
    canvasSize: () => ({ css: [stage.canvas.clientWidth, stage.canvas.clientHeight], px: [stage.canvas.width, stage.canvas.height], dpr: window.devicePixelRatio, pixelRatio: stage.pixelRatio }),
    checkScene: () => ctrl.checkScene(),
    events: () => ctrl.events.slice(),
    overlay: () => ui.top || null,
    settings: () => ({ ...settings }),
    frameStats: () => ({ ema: stage.governor.ema, scale: stage.governor.scale, cpuUpdate: stage.cpuUpdate, cpuRender: stage.cpuRender, frames: stage.frames }),
    lastDestruction: () => stage.lastDestruction || null,
    renderInfo: () => ({ ...stage.renderer.info.render, ...stage.renderer.info.memory, programs: stage.renderer.info.programs?.length }),
    setTier: (t) => stage.setTier(t),
    holdClock: (t) => { stage.clock = t; stage.requestRender(); },
    trees: () => !!stage.env.bakedTrees,
    coach: () => document.getElementById('coach')?.getBoundingClientRect().toJSON() ?? null,
    lesson: () => ctrl.lesson ? { id: ctrl.lesson.id, step: ctrl.lesson.step, glow: ctrl.lesson.glow, moves: ctrl.lesson.moves, done: ctrl.lesson.done } : null,
    lessons: async () => (await lessons()).list(),
    idle: () => new Promise((resolve) => {
      const check = () => {
        const s = ctrl.state();
        if (stage.rig.settled && !s.busy && s.phase !== 'animating' && s.phase !== 'rewinding' && s.phase !== 'bot') resolve(s);
        else setTimeout(check, 50);
      };
      check();
    }),
    loseContext: () => {
      const ext = stage.renderer.getContext().getExtension('WEBGL_lose_context');
      ext?.loseContext();
      setTimeout(() => ext?.restoreContext(), 500);
    }
  };
  window.__game = hooks;
  window.__test = hooks;
}
