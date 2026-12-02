// Отладочный «трекер» для проверки калибровки без лица: признаки строятся из положения мыши
// с шумом и нелинейностью. Включается параметром ?synthetic=1.
import { FEATURE_DIM } from './features';
import type { TrackerFrame } from './tracker';

export class SyntheticTracker {
  video = document.createElement('video');
  active = false;
  private cbs: ((f: TrackerFrame) => void)[] = [];
  private mouse: { x: number; y: number } | null = null;
  constructor(private noise = 0.004, private blinks = false) {}
  onFrame(cb: (f: TrackerFrame) => void) {
    this.cbs.push(cb);
  }
  ready = true;
  async init(_base: string) {}
  async startCamera() {
    this.active = true;
    window.addEventListener('mousemove', (e: MouseEvent) => (this.mouse = { x: e.clientX, y: e.clientY }));
    setInterval(() => {
      const t = performance.now();
      if (!this.mouse) return this.cbs.forEach((c) => c({ t, status: 'noface', features: null }));
      // ?blinks=1: моргание 0,25 с каждые 3 с и редкие потерянные кадры, как у веб-камеры
      if (this.blinks && (t % 3000 < 250 || Math.random() < 0.08)) return this.cbs.forEach((c) => c({ t, status: 'blink', features: null }));
      const n = () => (Math.random() - 0.5) * 2 * this.noise;
      const u = this.mouse.x / innerWidth - 0.5, v = this.mouse.y / innerHeight - 0.5;
      const ix = 0.12 * u + 0.02 * u * u + n(), iy = 0.05 * v + n();
      const f = new Array(FEATURE_DIM).fill(0).map(() => n() * 0.2);
      f[0] = ix + n(); f[1] = iy + n(); f[2] = ix + n(); f[3] = iy + n();
      f[4] = 0.3 - 0.04 * v; f[5] = 0.3 - 0.04 * v;
      f[6] = ix * ix; f[7] = iy * iy; f[8] = ix * iy;
      f[11] = 0.5 + ((globalThis as { __headShift?: number }).__headShift ?? 0); f[12] = 0.45; f[13] = 0.12; // __headShift — проверка подсказки «Верните голову»
      this.cbs.forEach((c) => c({ t, status: 'ok', features: f }));
    }, 33);
  }
  stop() {}
}
