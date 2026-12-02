// Выбор «следить за точкой» (Pursuits, Vidal и др., 2013): в каждой цели по кругу ходит точка,
// у каждой своя фаза. Игрок следит глазами за точкой в нужной цели, а программа сравнивает
// форму движения взгляда с движением каждой точки (корреляция), а не место взгляда.
// Сдвиг, растяжение и дрейф калибровки на корреляцию не влияют.

export interface PursuitTarget {
  id: string;
  /** центр круга и его радиус, px */
  cx: number;
  cy: number;
  r: number;
  /** путь: круг радиуса r или рамка цели (полуширина hw, полувысота hh) */
  shape?: 'circle' | 'rect';
  hw?: number;
  hh?: number;
  /** направление: 1 — по часовой, -1 — против */
  dir?: number;
  /** фаза, радианы */
  phase: number;
}

export interface PursuitOpts {
  periodMs: number;
  windowMs: number;
  /** порог корреляции для выбора и отрыв от второй цели */
  minScore: number;
  margin: number;
  /** сколько условие должно держаться */
  holdMs: number;
  /** взгляд почти неподвижен — «смотрю, но не слежу» */
  minStdPx: number;
  /** после выбора точки замирают */
  freezeMs: number;
}

export const PURSUIT_DEFAULTS: PursuitOpts = {
  periodMs: 2000,
  windowMs: 1600,
  minScore: 0.8,
  margin: 0.3,
  holdMs: 500,
  minStdPx: 15,
  freezeMs: 1000,
};

/** Сдвиги по времени (взгляд сглажен и запаздывает): берём лучший. */
const LAGS = [0, 80, 160, 240];

export function pearson(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3) return 0;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma, db = b[i] - mb;
    sab += da * db;
    saa += da * da;
    sbb += db * db;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}

/** Фазы для n целей: равномерно по кругу. */
/** Точка на пути цели при угле a (радианы, полный оборот — 2π). */
export function pathPoint(tg: PursuitTarget, a: number): { x: number; y: number } {
  const u0 = ((tg.dir ?? 1) * a) / (2 * Math.PI);
  if (tg.shape !== 'rect') {
    const b = 2 * Math.PI * u0;
    return { x: tg.cx + tg.r * Math.cos(b), y: tg.cy + tg.r * Math.sin(b) };
  }
  // по рамке по часовой стрелке от левого верхнего угла
  const w = 2 * (tg.hw ?? tg.r), h = 2 * (tg.hh ?? tg.r);
  const P = 2 * (w + h);
  let d = (((u0 % 1) + 1) % 1) * P;
  const x0 = tg.cx - w / 2, y0 = tg.cy - h / 2;
  if (d < w) return { x: x0 + d, y: y0 };
  d -= w;
  if (d < h) return { x: x0 + w, y: y0 + d };
  d -= h;
  if (d < w) return { x: x0 + w - d, y: y0 + h };
  d -= w;
  return { x: x0, y: y0 + h - d };
}

/** Где на рамке точка: сторона (для поворота полоски). */
export function onVerticalEdge(tg: PursuitTarget, a: number): boolean {
  const p = pathPoint(tg, a);
  const hw = tg.hw ?? tg.r;
  return Math.abs(Math.abs(p.x - tg.cx) - hw) < 0.5 && Math.abs(p.y - tg.cy) < (tg.hh ?? tg.r) - 0.5;
}

export function phases(n: number): number[] {
  return Array.from({ length: n }, (_, i) => (2 * Math.PI * i) / Math.max(1, n));
}

export class PursuitSelector {
  opts: PursuitOpts;
  private buf: { t: number; x: number; y: number }[] = [];
  private targets: PursuitTarget[] = [];
  private leader: string | null = null;
  private leaderSince = 0;
  private frozenUntil = 0;
  /** время, от которого считается угол точек (замирание сдвигает его) */
  private clock0 = 0;
  private frozenAt: number | null = null;
  scores = new Map<string, number>();
  /** последний выбор: цель и её оценка */
  lastPick: { id: string; score: number } | null = null;

  constructor(opts: Partial<PursuitOpts> = {}) {
    this.opts = { ...PURSUIT_DEFAULTS, ...opts };
  }

  /** Угол точки цели в момент t. */
  angle(target: { phase: number }, t: number): number {
    const tt = (this.frozenAt ?? t) - this.clock0;
    return target.phase + (2 * Math.PI * tt) / this.opts.periodMs;
  }

  dot(target: PursuitTarget, t: number): { x: number; y: number } {
    return pathPoint(target, this.angle(target, t));
  }

  /** Где точка была в момент t прошлого окна (без учёта замирания, которое началось позже). */
  dotAt(target: PursuitTarget, t: number): { x: number; y: number } {
    return pathPoint(target, target.phase + (2 * Math.PI * (t - this.clock0)) / this.opts.periodMs);
  }

  setTargets(list: PursuitTarget[]) {
    const key = (l: PursuitTarget[]) => l.map((t) => t.id).join('|');
    if (key(list) !== key(this.targets)) {
      this.leader = null;
      this.scores.clear();
    }
    this.targets = list;
  }

  get frozen(): boolean {
    return this.frozenAt !== null;
  }

  /** Сбросить накопленное (новый экран, потеря глаз). */
  reset() {
    this.buf = [];
    this.leader = null;
    this.scores.clear();
  }

  freeze(t: number) {
    if (this.frozenAt === null) this.frozenAt = t;
    this.frozenUntil = t + this.opts.freezeMs;
    this.reset();
  }

  /** Насколько набрано удержание лидера, 0..1. */
  progress(id: string, t: number): number {
    if (this.leader !== id) return 0;
    return Math.min(1, (t - this.leaderSince) / this.opts.holdMs);
  }

  get focused(): string | null {
    return this.leader;
  }

  update(t: number, point: { x: number; y: number } | null): string | null {
    if (this.frozenAt !== null) {
      if (t < this.frozenUntil) return null;
      this.clock0 += t - this.frozenAt; // точки продолжают с того же места
      this.frozenAt = null;
    }
    if (!point) {
      this.reset();
      return null;
    }
    this.buf.push({ t, x: point.x, y: point.y });
    while (this.buf.length && this.buf[0].t < t - this.opts.windowMs) this.buf.shift();
    if (!this.targets.length || this.buf.length < 15 || t - this.buf[0].t < this.opts.windowMs * 0.8) {
      this.scores.clear();
      this.leader = null;
      return null;
    }
    const gx = this.buf.map((s) => s.x), gy = this.buf.map((s) => s.y);
    const std = (a: number[]) => {
      const m = a.reduce((s, v) => s + v, 0) / a.length;
      return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
    };
    const still = Math.hypot(std(gx), std(gy)) < this.opts.minStdPx;
    this.scores.clear();
    for (const tg of this.targets) {
      let best = -1;
      for (const lag of LAGS) {
        const dx: number[] = [], dy: number[] = [];
        for (const s of this.buf) {
          const p = pathPoint(tg, tg.phase + (2 * Math.PI * (s.t - lag - this.clock0)) / this.opts.periodMs);
          dx.push(p.x);
          dy.push(p.y);
        }
        best = Math.max(best, Math.min(pearson(gx, dx), pearson(gy, dy)));
      }
      this.scores.set(tg.id, still ? 0 : best);
    }
    const ranked = [...this.scores].sort((a, b) => b[1] - a[1]);
    const [top, second] = [ranked[0], ranked[1]];
    const ok = !still && top[1] > this.opts.minScore && top[1] - (second?.[1] ?? -1) > this.opts.margin;
    if (!ok) {
      this.leader = null;
      return null;
    }
    if (this.leader !== top[0]) {
      this.leader = top[0];
      this.leaderSince = t;
      return null;
    }
    if (t - this.leaderSince >= this.opts.holdMs) {
      const id = top[0];
      this.lastPick = { id, score: top[1] };
      this.freeze(t);
      return id;
    }
    return null;
  }
}
