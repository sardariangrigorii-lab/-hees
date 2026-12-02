// Копирует WASM-файлы MediaPipe в public/, чтобы игра работала без внешних CDN.
import { copyFileSync, mkdirSync } from 'node:fs';
const from = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url);
const to = new URL('../public/mediapipe/wasm/', import.meta.url);
mkdirSync(to, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) copyFileSync(new URL(f, from), new URL(f, to));
console.log('MediaPipe wasm copied');
