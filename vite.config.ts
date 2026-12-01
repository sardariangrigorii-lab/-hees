import { defineConfig } from 'vite';

// base './' — чтобы сборка работала из любой папки, в том числе на GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as any);
