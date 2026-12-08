// The worker side: answers the BotClient's requests with a brain. A brain is any object with handle(type, payload) (see brain.js);
// the same brain runs in Node for sim and balance, and on the main thread as the fallback.
//
//   // games/<id>/src/bot/worker.js
//   import { serve } from '@board/shared/bots/serve.js';
//   import { createBrain } from './brain.js';
//   serve(createBrain());
export function serve(brain, scope = self) {
  scope.onmessage = (e) => {
    const { id, type, payload } = e.data;
    try {
      const result = type === 'ping' ? 'pong' : brain.handle(type, payload);
      scope.postMessage({ id, ok: true, result });
    } catch (err) {
      scope.postMessage({ id, ok: false, error: String(err?.stack || err?.message || err) });
    }
  };
}
