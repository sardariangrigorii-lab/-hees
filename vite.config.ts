import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// версия MediaPipe — в пути к wasm (scripts/copy-wasm.mjs кладёт файлы в mediapipe/wasm-<версия>)
const mp = JSON.parse(readFileSync(new URL('./node_modules/@mediapipe/tasks-vision/package.json', import.meta.url), 'utf8')).version;

// base './' — чтобы сборка работала из любой папки, в том числе на GitHub Pages.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    rollupOptions: { input: { main: 'index.html', bots: 'smart-bots/index.html', coach: 'smart-bots/coach.html' } },
  },
  worker: { format: 'es' },
  define: { __MP_VER__: JSON.stringify(mp) },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as any);
