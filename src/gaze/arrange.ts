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
export function arrangeFrames(geos: FrameGeo[], periodMs: number): { phase: number; dir: number }[] {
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
  const score = (gx: number[], gy: number[], dx: number[], dy: number[], g: FrameGeo) => {
    const rx = pearson(gx, dx), ry = pearson(gy, dy);
    return Math.min(rx, ry) < 0.5 ? Math.min(rx, ry) : (rx * g.hw + ry * g.hh) / (g.hw + g.hh);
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
      worst = Math.max(worst, score(ax, ay, bx, by, geos[b]), score(bx, by, ax, ay, geos[a]));
    }
    for (let i = 0; i < N; i++) if (Math.hypot(A.xs[i] - B.xs[i], A.ys[i] - B.ys[i]) < NEAR_PX) near++;
    const c = worst + (10 * near) / N;
    cache.set(key, c);
    return c;
  };
  // перебор: первая цель — фаза 0 по часовой, остальные — все настройки
  let best: number[] = [], bestMax = Infinity, bestSum = Infinity;
  const cur = [0];
  const rec = (i: number, mx: number, sum: number) => {
    if (mx > bestMax) return;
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
