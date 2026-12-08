// Fracture and bake off the main thread. Rapier (Apache-2.0) loads lazily, after play starts; until it has (and always in the single
// file, which leaves it out), the JS fallback baker simulates the shards.
import { destroy } from './fracture.js';

let RAPIER = null;
let rapierPromise = null;
let rapierFailed = false;
function loadRapier() {
  if (__SINGLE__) return null;
  if (!rapierPromise) {
    rapierPromise = import('@dimforge/rapier3d')
      .then((m) => { RAPIER = m.default || m; return RAPIER; })
      .catch((e) => { rapierFailed = true; console.warn('Rapier failed to load, using the fallback physics', e); return null; });
  }
  return rapierPromise;
}

self.onmessage = async (e) => {
  const { id, type, payload } = e.data;
  try {
    if (type === 'warm') {
      if (payload?.physics) loadRapier();
      self.postMessage({ id, ok: true, result: true });
      return;
    }
    if (type === 'bake-dice') {
      const { bakeDice } = await import('./dice.js');
      if (!RAPIER && !rapierFailed && rapierPromise && payload.waitPhysicsMs > 0) {
        await Promise.race([rapierPromise, new Promise((r) => setTimeout(r, payload.waitPhysicsMs))]);
      }
      const result = bakeDice(payload, RAPIER);
      self.postMessage({ id, ok: true, result }, [result.bake.buffer]);
      return;
    }
    if (type !== 'destroy') throw new Error('unknown request ' + type);
    // Wait briefly for Rapier if it is already loading; otherwise the fallback simulator
    if (!RAPIER && !rapierFailed && rapierPromise && payload.waitPhysicsMs > 0) {
      await Promise.race([rapierPromise, new Promise((r) => setTimeout(r, payload.waitPhysicsMs))]);
    }
    const result = destroy(payload, RAPIER);
    const transfer = [result.bake.buffer];
    for (const f of result.fragments) { transfer.push(f.pos.buffer, f.nrm.buffer); if (f.idx) transfer.push(f.idx.buffer); }
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.stack || err) });
  }
};
