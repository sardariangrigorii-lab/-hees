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
  shape?: 'circle' | 'rect' | 'hline' | 'vline';
  /** строгая цель (полоска у края экрана): порог выше и держать дольше, чтобы не сработала случайно */
  strict?: boolean;
  /** «Назад» и подобное: случайный выбор хуже промедления — порог выше и удержание вдвое дольше */
  careful?: boolean;
  /** место кнопки на экране: осторожная цель выбирается, только если взгляд рядом с ней */
  near?: { left: number; top: number; right: number; bottom: number };
  /** свой период (полоски у края ходят в другом темпе, чтобы не совпадать с плитками) */
  periodMs?: number;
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
  /** полоски у края экрана: свой порог и насколько вертикальный разброс взгляда может быть больше горизонтального
      (подбирается на калибровке под глаза игрока) */
  edgeMin: number;
  edgeFlat: number;
  /** сколько держать слежение за полосой у края (отсчёт «1, 2, 3») */
  edgeHoldMs: number;
  /** скачок взгляда между кадрами больше этого — перевод глаз, окно начинается заново */
  jumpPx: number;
  /** осторожная цель: насколько далеко (px) от кнопки может быть взгляд (медиана за 2,4 с); 0 — не проверять */
  nearPx: number;
}

export const PURSUIT_DEFAULTS: PursuitOpts = {
  periodMs: 2000,
  windowMs: 1600,
  minScore: 0.75,
  margin: 0.2,
  holdMs: 500,
  minStdPx: 15,
  freezeMs: 1000,
  edgeMin: 0.65,
  edgeFlat: 0.7,
  edgeHoldMs: 3000,
  jumpPx: 150,
  nearPx: 0,
};

/** Сдвиги по времени (взгляд сглажен и запаздывает): берём лучший. */
const LAGS = [0, 80, 160, 240]; // больше нельзя: сдвиг по времени начнёт совпадать с фазой соседней цели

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
  if (tg.shape === 'hline') {
    // туда и обратно вдоль края экрана
    const u = ((u0 % 1) + 1) % 1;
    return { x: tg.cx + (tg.hw ?? tg.r) * (u < 0.5 ? 4 * u - 1 : 3 - 4 * u), y: tg.cy };
  }
  if (tg.shape === 'vline') {
    // сверху вниз и обратно вдоль бокового края экрана
    const u = ((u0 % 1) + 1) % 1;
    return { x: tg.cx, y: tg.cy + (tg.hh ?? tg.r) * (u < 0.5 ? 4 * u - 1 : 3 - 4 * u) };
  }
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
export let STEADY = 0.3;
export function setSteady(v: number) { STEADY = v; }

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
  angle(target: { phase: number; periodMs?: number }, t: number): number {
    const tt = (this.frozenAt ?? t) - this.clock0;
    return target.phase + (2 * Math.PI * tt) / (target.periodMs ?? this.opts.periodMs);
  }

  dot(target: PursuitTarget, t: number): { x: number; y: number } {
    return pathPoint(target, this.angle(target, t));
  }

  /** Где точка была в момент t прошлого окна (без учёта замирания, которое началось позже). */
  dotAt(target: PursuitTarget, t: number): { x: number; y: number } {
    return pathPoint(target, target.phase + (2 * Math.PI * (t - this.clock0)) / (target.periodMs ?? this.opts.periodMs));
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

  /** Сколько длится провал слежения, который не сбрасывает набранное: у края дольше. */
  private grace(): number {
    return this.leader && this.targets.find((x) => x.id === this.leader)?.strict ? 2500 : 500;
  }

  /**
   * Взгляд действительно у кнопки: похожее движение глаз по доске не должно подтверждать ход.
   * Медиана расстояния от взгляда до кнопки за последние 2,4 с не больше nearPx.
   */
  nearOk(id: string, t: number): boolean {
    const tg = this.targets.find((x) => x.id === id);
    if (!this.opts.nearPx || !tg?.near) return true;
    const b = tg.near;
    const d = this.buf.filter((s) => s.t >= t - 2400).map((s) => Math.hypot(Math.max(b.left - s.x, 0, s.x - b.right), Math.max(b.top - s.y, 0, s.y - b.bottom)));
    if (d.length < 10) return false;
    d.sort((p, q) => p - q);
    return d[Math.floor(d.length / 2)] <= this.opts.nearPx;
  }

  private holdFor(id: string): number {
    const tg = this.targets.find((x) => x.id === id);
    if (tg?.strict) return this.opts.edgeHoldMs;
    return tg?.careful ? Math.max(1000, 2 * this.opts.holdMs) : this.opts.holdMs;
  }
  private lastOkT = 0;

  /** Насколько набрано удержание лидера, 0..1. */
  progress(id: string, t: number): number {
    if (this.leader !== id) return 0;
    return Math.min(1, (t - this.leaderSince) / this.holdFor(id));
  }

  /** Цель, на которую больше всего похоже движение взгляда (даже ниже порога), и её оценка. */
  get best(): { id: string; score: number } | null {
    let b: { id: string; score: number } | null = null;
    for (const [id, score] of this.scores) if (!b || score > b.score) b = { id, score };
    return b;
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
      // моргание или кадр без глаз (веб-камера теряет их часто, особенно при взгляде вниз):
      // окно слежения сохраняется, сбрасывается только после долгой потери
      const last = this.buf[this.buf.length - 1];
      if (!last || t - last.t > 1500) this.reset();
      return null;
    }
    // резкий скачок взгляда (перевод глаз на другую цель) — начинаем окно заново,
    // иначе сам перевод похож на движение какой-нибудь рамки
    // (сравниваем средние трёх последних и трёх предыдущих кадров — дрожание взгляда так не считается скачком)
    this.buf.push({ t, x: point.x, y: point.y });
    const n = this.buf.length;
    if (n >= 6) {
      const m = (a: number, b: number) => {
        let x = 0, y = 0;
        for (let i = a; i < b; i++) {
          x += this.buf[i].x;
          y += this.buf[i].y;
        }
        return { x: x / (b - a), y: y / (b - a) };
      };
      const p1 = m(n - 6, n - 3), p2 = m(n - 3, n);
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > this.opts.jumpPx) {
        this.buf = this.buf.slice(-3);
        if (this.leader && t - this.lastOkT >= this.grace()) this.leader = null;
      }
    }
    while (this.buf.length && this.buf[0].t < t - this.opts.windowMs) this.buf.shift();
    if (!this.targets.length || this.buf.length < 15 || t - this.buf[0].t < this.opts.windowMs * 0.8) {
      this.scores.clear();
      // окно ещё короткое (после скачка взгляда) — набранное удержание живёт столько же, сколько при провале
      if (!this.leader || t - this.lastOkT >= this.grace()) this.leader = null;
      return null;
    }
    const gx = this.buf.map((s) => s.x), gy = this.buf.map((s) => s.y);
    const std = (a: number[]) => {
      const m = a.reduce((s, v) => s + v, 0) / a.length;
      return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
    };
    const sx = std(gx), sy = std(gy);
    const still = Math.hypot(sx, sy) < this.opts.minStdPx;
    this.scores.clear();
    for (const tg of this.targets) {
      let best = -1;
      for (const lag of LAGS) {
        const dx: number[] = [], dy: number[] = [];
        for (const s of this.buf) {
          const p = pathPoint(tg, tg.phase + (2 * Math.PI * (s.t - lag - this.clock0)) / (tg.periodMs ?? this.opts.periodMs));
          dx.push(p.x);
          dy.push(p.y);
        }
        // по оси, где путь длиннее, движение заметнее — её корреляция весит больше;
        // обе оси должны совпадать заметно: иначе движение вдоль края экрана путается с рамкой плитки
        const rx = pearson(gx, dx);
        if (tg.shape === 'hline' || tg.shape === 'vline') {
          // для вертикального края — то же самое, только оси меняются местами
          const v = tg.shape === 'vline';
          const ga = v ? gy : gx, da = v ? dy : dx;
          const ra = v ? pearson(gy, dy) : rx;
          const flat = v ? sx < this.opts.edgeFlat * sy : sy < this.opts.edgeFlat * sx;
          // взгляд идёт вдоль края в ту же сторону и примерно с той же скоростью, что свет
          let cov = 0, vd = 0;
          const mg = ga.reduce((q, w) => q + w, 0) / ga.length, md = da.reduce((q, w) => q + w, 0) / da.length;
          for (let i = 0; i < ga.length; i++) {
            cov += (ga[i] - mg) * (da[i] - md);
            vd += (da[i] - md) ** 2;
          }
          const k = vd > 0 ? cov / vd : 0;
          // и идёт без остановок: в каждой трети окна взгляд сдвинулся туда же, куда свет
          // (у рамки плитки треть окна приходится на боковую сторону, там по этой оси стоп)
          // окно делится на 4 части: в каждой взгляд должен сдвинуться туда же, куда свет.
          // У рамки плитки есть боковая сторона (по этой оси стоп) — там проверка не проходит.
          // Части, где свет у края экрана развернулся и почти стоит, не проверяются: взгляд там отстаёт.
          // концы частей — средние по нескольким кадрам, чтобы шум веб-камеры не ломал проверку
          const NSEG = 4, nseg = Math.floor(ga.length / NSEG);
          const avg = (arr: number[], i: number) => {
            const a0 = Math.max(0, i - 3), a1 = Math.min(arr.length, i + 4);
            let sum = 0;
            for (let j = a0; j < a1; j++) sum += arr[j];
            return sum / (a1 - a0);
          };
          const seg: [number, number][] = [];
          for (let q = 0; q < NSEG; q++) {
            const a0 = q * nseg, a1 = q === NSEG - 1 ? ga.length - 1 : (q + 1) * nseg;
            seg.push([avg(da, a1) - avg(da, a0), avg(ga, a1) - avg(ga, a0)]);
          }
          const maxd = Math.max(...seg.map(([dd]) => Math.abs(dd)));
          const steady = nseg >= 2 && seg.every(([dd, dg]) => Math.abs(dd) <= Math.max(1, 0.4 * maxd) || (Math.sign(dg) === Math.sign(dd) && Math.abs(dg) > STEADY * Math.abs(dd)));
          best = Math.max(best, flat && steady && k > 0.1 && k < 4 ? ra : Math.min(ra, 0.2));
          continue;
        }
        const ry = pearson(gy, dy);
        const ax = tg.shape === 'rect' ? (tg.hw ?? tg.r) : tg.r, ay = tg.shape === 'rect' ? (tg.hh ?? tg.r) : tg.r;
        const sc = Math.min(rx, ry) < 0.5 ? Math.min(rx, ry) : (rx * ax + ry * ay) / (ax + ay);
        // круг: взгляд должен ходить и по горизонтали, и по вертикали (не путать с полосой у края)
        const round = (tg.shape ?? 'circle') === 'circle' ? Math.min(sx, sy) / Math.max(1, Math.max(sx, sy)) : 1;
        if (round < 0.4) {
          best = Math.max(best, Math.min(sc, 0.3));
          continue;
        }
        // рамка: взгляд должен заметно ходить по обеим осям (хотя бы восьмая часть размаха света),
        // иначе дрожание взгляда при слежении за краем экрана случайно совпадает с рамкой
        if (tg.shape === 'rect' && (sx < 0.12 * std(dx) || sy < 0.12 * std(dy))) {
          best = Math.max(best, Math.min(sc, 0.3));
          continue;
        }
        best = Math.max(best, sc);
      }
      this.scores.set(tg.id, still ? 0 : best);
    }
    const ranked = [...this.scores].sort((a, b) => b[1] - a[1]);
    const [top, second] = [ranked[0], ranked[1]];
    const topT = this.targets.find((x) => x.id === top[0]);
    const strict = !!topT?.strict;
    // осторожная цель: порог выше обычного (не ниже 0,75), чтобы скользнувший по ней взгляд не выбирал её
    const need = strict ? this.opts.edgeMin : topT?.careful ? Math.max(0.75, this.opts.minScore + 0.08) : this.opts.minScore;
    const ok = !still && top[1] > need && top[1] - (second?.[1] ?? -1) > this.opts.margin && (!topT?.careful || this.nearOk(top[0], t));
    if (!ok) {
      // короткий провал (поворот света, моргание) не сбрасывает набранное удержание
      // у края отсчёт долгий (3 с): провал до 2,5 с его не сбрасывает, а только приостанавливает
      if (this.leader && t - this.lastOkT < this.grace()) return null;
      this.leader = null;
      return null;
    }
    // отсчёт стоял, пока слежение не узнавалось, — время провала не засчитывается
    if (this.leader === top[0] && t - this.lastOkT > (strict ? 200 : 150)) this.leaderSince += t - this.lastOkT;
    this.lastOkT = t;
    if (this.leader !== top[0]) {
      this.leader = top[0];
      this.leaderSince = t;
      return null;
    }
    void strict;
    if (t - this.leaderSince >= this.holdFor(top[0])) {
      const id = top[0];
      this.lastPick = { id, score: top[1] };
      this.freeze(t);
      return id;
    }
    return null;
  }
}
