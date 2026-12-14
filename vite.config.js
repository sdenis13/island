import { defineConfig } from 'vite';
export default defineConfig({
  server: { proxy: { '/world': { target: 'ws://localhost:8787', ws: true } } },
  build: { sourcemap: true, chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
});
