import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    watch: {
      // Ignore scratch / harness folders so transient browser profiles never crash the watcher.
      ignored: ['**/.tmp-*/**', '**/_tc_*/**', '**/dist/**', '**/.tmp*/**'],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
});
