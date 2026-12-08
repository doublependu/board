// The main thread's handle on a game's bot worker (from Sky Arena Chess's AIClient). A running search can't be interrupted by a
// message, so cancel() terminates the worker and starts a fresh one. If no worker will start (the single file opened somewhere that
// refuses even an inlined worker), the brain runs on the main thread instead, slower but working.
//
//   const bot = new BotClient({
//     spawn: () => __SINGLE__ ? import('./bot/worker.js?worker&inline').then((m) => new m.default())
//                             : new Worker(new URL('./bot/worker.js', import.meta.url), { type: 'module' }),
//     local: () => import('./bot/brain.js').then((m) => m.createBrain()),
//   });
//   const { id, score } = await bot.request('choose', { options, seed, moves, elo });
export class BotClient {
  constructor({ spawn, local = null }) {
    this.spawnFn = spawn;
    this.localFn = local;
    this.nextId = 1;
    this.pending = new Map();
    this.worker = null;
    this.brain = null;
    this.ready = this.spawn();
  }

  async spawn() {
    try {
      const w = await this.spawnFn();
      this.worker = w;
      w.onmessage = (e) => {
        const { id, ok, result, error } = e.data;
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        if (ok) p.resolve(result); else p.reject(new Error(error));
      };
      w.onerror = (e) => {
        console.error('bot worker error', e.message);
        const pend = [...this.pending.values()];
        this.pending.clear();
        w.terminate();
        this.worker = null;
        if (this.restarts++ > 2) { this.useLocal(pend); return; }
        this.ready = this.spawn().then(() => pend.forEach((p) => this.post(p)));
      };
    } catch (e) {
      console.warn('bot worker unavailable, thinking on the main thread', e);
      this.worker = null;
    }
  }

  restarts = 0;

  async useLocal(pend = []) {
    if (!this.localFn) { pend.forEach((p) => p.reject(new Error('no bot'))); return; }
    this.brain ??= await this.localFn();
    for (const p of pend) this.runLocal(p);
  }

  runLocal(p) {
    // let the frame paint first
    setTimeout(() => {
      try { p.resolve(this.brain.handle(p.type, p.payload)); } catch (e) { p.reject(e); }
    }, 30);
  }

  post(p) {
    this.pending.set(p.id, p);
    this.worker.postMessage({ id: p.id, type: p.type, payload: p.payload });
  }

  async request(type, payload) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const p = { id, type, payload, resolve, reject };
      if (this.worker) this.post(p);
      else this.useLocal([p]);
    });
  }

  choose(payload) { return this.request('choose', payload); }
  analyze(payload) { return this.request('analyze', payload); }
  hint(payload) { return this.request('hint', payload); }
  grade(payload) { return this.request('grade', payload); }

  get busy() { return this.pending.size > 0; }

  cancel() {
    if (!this.pending.size || !this.worker) return;
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
    this.pending.clear();
    this.worker = null;
    this.ready = this.spawn();
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
  }
}
