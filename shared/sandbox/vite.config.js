// The sandbox (npm run sandbox): every board kind and size, discs and stones, captures with shatter and crumble, and the rewind.
import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export default defineConfig({
  define: { __SINGLE__: 'false', __APP_VERSION__: '"sandbox"', __GAME__: JSON.stringify({ id: 'sandbox', title: 'Sandbox', repo: '', singleName: '' }) },
  optimizeDeps: { exclude: ['@dimforge/rapier3d', '@p3p2/client'] },
  worker: { format: 'es', plugins: () => [wasm()] },
  resolve: { dedupe: ['three'] },
  server: { port: 5300, strictPort: true, fs: { allow: [ROOT] } }
});
