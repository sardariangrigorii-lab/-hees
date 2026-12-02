// Сглаживание точки взгляда: фильтр One Euro (мало дрожит в покое, быстро догоняет при переводе взгляда)
// плюс отбрасывание одиночных выбросов медианой по трём последним точкам.

class LowPass {
  private y: number | null = null;
  filter(x: number, a: number): number {
    this.y = this.y === null ? x : a * x + (1 - a) * this.y;
    return this.y;
  }
  last(): number | null {
    return this.y;
  }
  reset() {
    this.y = null;
  }
}

function alpha(cutoff: number, dt: number) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuro {
  private x = new LowPass();
  private dx = new LowPass();
  private tPrev: number | null = null;
  constructor(public minCutoff = 1.0, public beta = 0.005, public dCutoff = 1.0) {}

  filter(v: number, tMs: number): number {
    // тот же кадр пришёл ещё раз — оставляем прежнее значение, без скачка
    if (this.tPrev !== null && tMs === this.tPrev) return this.x.last() ?? v;
    if (this.tPrev === null || tMs < this.tPrev) {
      this.tPrev = tMs;
      this.dx.filter(0, 1);
      return this.x.filter(v, 1);
    }
    const dt = Math.min((tMs - this.tPrev) / 1000, 0.5);
    this.tPrev = tMs;
    const prev = this.x.last() ?? v;
    const ed = this.dx.filter((v - prev) / dt, alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(ed);
    return this.x.filter(v, alpha(cutoff, dt));
  }
  reset() {
    this.x.reset();
    this.dx.reset();
    this.tPrev = null;
  }
}

export interface Point {
  x: number;
  y: number;
}

export class GazeSmoother {
  private fx: OneEuro;
  private fy: OneEuro;
  private hist: Point[] = [];
  private lastT = -Infinity;
  constructor(minCutoff = 0.8, beta = 0.004) {
    this.fx = new OneEuro(minCutoff, beta);
    this.fy = new OneEuro(minCutoff, beta);
  }

  push(p: Point, tMs: number): Point {
    // после долгой паузы (потеря лица) начинаем заново, без «хвоста»
    if (tMs - this.lastT > 600) this.reset();
    this.lastT = tMs;
    this.hist.push(p);
    if (this.hist.length > 3) this.hist.shift();
    const xs = this.hist.map((h) => h.x).sort((a, b) => a - b);
    const ys = this.hist.map((h) => h.y).sort((a, b) => a - b);
    const m = { x: xs[Math.floor(xs.length / 2)], y: ys[Math.floor(ys.length / 2)] };
    return { x: this.fx.filter(m.x, tMs), y: this.fy.filter(m.y, tMs) };
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
    this.hist = [];
  }
}
