import { pathPoint, pearson } from './pursuit';

/** Рамка одной цели на экране. */
export interface FrameGeo { cx: number; cy: number; hw: number; hh: number }

const STEPS = 12; // фаз на выбор
const HZ = 10; // точек в секунду при проверке
const WIN_S = 1.6; // окно, как у селектора
const NEAR_PX = 150; // свет двух блоков ближе этого — накладка

/**
 * Подбирает каждой рамке фазу и направление света при общем периоде так,
 * чтобы движения разных блоков не были похожи ни в одном окне слежения
 * и свет соседних блоков не ехал рядом (низ верхнего блока и верх нижнего).
 */
const cache = new Map<string, { phase: number; dir: number }[]>();

export function arrangeFrames(geos: FrameGeo[], periodMs: number): { phase: number; dir: number }[] {
  // те же рамки — тот же ответ сразу: перебор занимает до 60 мс, и свет не перескакивает при перерисовке
  const key = geos.map((g) => [g.cx, g.cy, g.hw, g.hh].map(Math.round).join(',')).join(';') + '|' + Math.round(periodMs);
  const hit = cache.get(key);
  if (hit) return hit.map((c) => ({ ...c }));
  const res = arrangeUncached(geos, periodMs);
  if (cache.size > 60) cache.delete(cache.keys().next().value!);
  cache.set(key, res);
  return res.map((c) => ({ ...c }));
}

function arrangeUncached(geos: FrameGeo[], periodMs: number): { phase: number; dir: number }[] {
  const n = geos.length;
  if (n <= 1) return geos.map(() => ({ phase: 0, dir: 1 }));
  const N = Math.max(8, Math.round((periodMs / 1000) * HZ));
  const W = Math.max(6, Math.round(WIN_S * HZ));
  const configs: { phase: number; dir: number }[] = [];
  for (const dir of [1, -1]) for (let k = 0; k < STEPS; k++) configs.push({ phase: (2 * Math.PI * k) / STEPS, dir });
  // путь каждой цели для каждой настройки за один оборот
  const paths = geos.map((g) =>
    configs.map((c) => {
      const xs: number[] = [], ys: number[] = [];
      for (let i = 0; i < N; i++) {
        const p = pathPoint({ id: '', cx: g.cx, cy: g.cy, r: 0, shape: 'rect', hw: g.hw, hh: g.hh, dir: c.dir, phase: 0 }, c.phase + (2 * Math.PI * i) / N);
        xs.push(p.x);
        ys.push(p.y);
      }
      return { xs, ys };
    }),
  );
  const win = (a: number[], s: number) => { const o: number[] = []; for (let i = 0; i < W; i++) o.push(a[(s + i) % N]); return o; };
  // взгляд следит за A; ось, по которой A почти стоит, — один шум веб-камеры:
  // по ней совпадение с B случайно, поэтому B отличается от A только по осям, где A движется
  const sd = (a: number[]) => { const m = a.reduce((q, v) => q + v, 0) / a.length; return Math.sqrt(a.reduce((q, v) => q + (v - m) ** 2, 0) / a.length); };
  const score = (gx: number[], gy: number[], dx: number[], dy: number[]) => {
    const sx = sd(gx), sy = sd(gy), mx = Math.max(sx, sy, 1e-6);
    const r: number[] = [];
    if (sx > 0.25 * mx) r.push(pearson(gx, dx));
    if (sy > 0.25 * mx) r.push(pearson(gy, dy));
    return r.length ? Math.min(...r) : -1;
  };
  // цена пары настроек: худшее окно (взгляд за A засчитан B или наоборот) плюс накладка рядом
  const cache = new Map<string, number>();
  const pairCost = (a: number, ca: number, b: number, cb: number) => {
    const key = `${a}:${ca}:${b}:${cb}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const A = paths[a][ca], B = paths[b][cb];
    let worst = -1, near = 0;
    for (let s = 0; s < N; s += 2) {
      const ax = win(A.xs, s), ay = win(A.ys, s), bx = win(B.xs, s), by = win(B.ys, s);
      worst = Math.max(worst, score(ax, ay, bx, by), score(bx, by, ax, ay));
    }
    for (let i = 0; i < N; i++) if (Math.hypot(A.xs[i] - B.xs[i], A.ys[i] - B.ys[i]) < NEAR_PX) near++;
    const c = worst + (10 * near) / N;
    cache.set(key, c);
    return c;
  };
  // сначала жадно: каждой цели по очереди лучшая настройка — это стартовая планка для перебора
  const greedy = [0];
  let bestMax = -Infinity, bestSum = 0;
  for (let i = 1; i < n; i++) {
    let bc = 0, bm = Infinity, bs = Infinity;
    for (let c = 0; c < configs.length; c++) {
      let m = -Infinity, s = 0;
      for (let j = 0; j < i; j++) { const v = pairCost(j, greedy[j], i, c); m = Math.max(m, v); s += v; }
      if (m < bm || (m === bm && s < bs)) { bm = m; bs = s; bc = c; }
    }
    greedy.push(bc);
    bestMax = Math.max(bestMax, bm);
    bestSum += bs;
  }
  // перебор: первая цель — фаза 0 по часовой, остальные — все настройки;
  // целей много — перебор ограничен по времени, остаётся лучшее найденное
  let best = greedy;
  const cur = [0];
  const t0 = Date.now();
  let nodes = 0, stop = false;
  const rec = (i: number, mx: number, sum: number) => {
    if (stop || mx > bestMax || (mx === bestMax && sum >= bestSum)) return;
    if ((++nodes & 1023) === 0 && Date.now() - t0 > 60) { stop = true; return; }
    if (i === n) {
      if (mx < bestMax || (mx === bestMax && sum < bestSum)) { bestMax = mx; bestSum = sum; best = [...cur]; }
      return;
    }
    for (let c = 0; c < configs.length; c++) {
      let m = mx, s = sum;
      for (let j = 0; j < i; j++) { const v = pairCost(j, cur[j], i, c); m = Math.max(m, v); s += v; }
      cur[i] = c;
      rec(i + 1, m, s);
    }
  };
  rec(1, -Infinity, 0);
  return best.map((c) => configs[c]);
}
