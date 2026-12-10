import { defineConfig } from 'vite';
export default defineConfig({
  server: { proxy: { '/world': { target: 'ws://localhost:8787', ws: true } } },
  build: { chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
});
