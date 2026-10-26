import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
    minify: process.env.PRISM_NOMINIFY ? false : 'oxc',
  },
  server: { port: 5173, strictPort: true },
});
