// Копирует WASM-файлы MediaPipe в public/, чтобы игра работала без внешних CDN.
// Папка с номером версии: после обновления пакета браузер не возьмёт старый wasm из кэша.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
const from = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url);
const ver = JSON.parse(readFileSync(new URL('../node_modules/@mediapipe/tasks-vision/package.json', import.meta.url), 'utf8')).version;
const to = new URL(`../public/mediapipe/wasm-${ver}/`, import.meta.url);
mkdirSync(to, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) copyFileSync(new URL(f, from), new URL(f, to));
console.log('MediaPipe wasm copied', ver);
