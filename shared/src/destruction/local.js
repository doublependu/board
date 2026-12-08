// The fracture and bake on the main thread, for when no worker will start (the single file opened from disk in a strict browser).
import { destroy } from './fracture.js';

export function destroyLocal(payload) {
  return destroy(payload, null);
}
