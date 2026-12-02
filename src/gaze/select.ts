// Выбор карты взгляда по данным конкретного игрока.
//
// Почему это нужно: точек калибровки всего 9, а признаков 14. Полная модель может «выучить»
// не взгляд, а медленный сдвиг головы во время калибровки и на новых точках промахиваться на
// несколько клеток. Поэтому для каждой оси (x и y) перебираем небольшие наборы признаков и силу
// регуляризации и берём тот, что лучше предсказывает точку, которую при обучении не видел
// (проверка «без одной точки»).

import { fitModel, percentile, type GazeModel, type Sample } from './regression';

export interface AxisModel {
  idx: number[];
  lambda: number;
  m: GazeModel;
}
export interface MapModel {
  ax: AxisModel;
  ay: AxisModel;
}
export interface Choice {
  ix: number[];
  lx: number;
  iy: number[];
  ly: number;
}

// номера признаков см. FEATURE_NAMES в features.ts
const IRIS = [0, 1, 2, 3];
const OPEN = [4, 5];
const QUAD = [6, 7, 8];
const HEAD = [9, 10];
const POS = [11, 12, 13];
export const FEATURE_SETS: number[][] = [
  IRIS,
  [...IRIS, ...OPEN],
  [...IRIS, ...HEAD],
  [...IRIS, ...OPEN, ...HEAD],
  [...IRIS, ...OPEN, ...QUAD, ...HEAD],
  [...IRIS, ...OPEN, ...QUAD, ...HEAD, ...POS],
];
/** Наборы для управления головой: нос ведёт курсор, глаза только уточняют. */
export const HEAD_SETS: number[][] = [
  HEAD,
  [...HEAD, ...POS],
  [...IRIS, ...HEAD],
  [...IRIS, ...HEAD, ...POS],
];
export const LAMBDAS = [0.3, 3, 30];
export const DEFAULT_CHOICE: Choice = { ix: [...IRIS, ...HEAD], lx: 3, iy: [...IRIS, ...OPEN, ...HEAD], ly: 3 };

export interface PointSamples {
  x: number;
  y: number;
  samples: Sample[];
}

function axisSamples(samples: Sample[], idx: number[], axis: 'x' | 'y'): Sample[] {
  return samples.map((s) => {
    const t = axis === 'x' ? s.x : s.y;
    return { f: idx.map((i) => s.f[i]), x: t, y: t, w: s.w };
  });
}

function axisPredict(a: AxisModel, f: number[]): number {
  const m = a.m;
  const d = m.mean.length;
  let v = m.wx[d];
  for (let j = 0; j < d; j++) v += m.wx[j] * ((f[a.idx[j]] - m.mean[j]) / m.std[j]);
  return v;
}

function fitAxis(samples: Sample[], idx: number[], lambda: number, axis: 'x' | 'y', robust: boolean): AxisModel {
  let data = axisSamples(samples, idx, axis);
  let a: AxisModel = { idx, lambda, m: fitModel(data, lambda) };
  if (!robust) return a;
  const res = samples.map((s) => Math.abs(axisPredict(a, s.f) - (axis === 'x' ? s.x : s.y)));
  const med = percentile(res, 0.5);
  const keep = res.map((r) => r <= Math.max(3 * med, 1));
  const kept = data.filter((_, i) => keep[i]);
  if (kept.length >= Math.max(10, data.length * 0.5) && kept.length < data.length) {
    data = kept;
    a = { idx, lambda, m: fitModel(data, lambda) };
  }
  return a;
}

export function fitMap(samples: Sample[], c: Choice): MapModel {
  return { ax: fitAxis(samples, c.ix, c.lx, 'x', true), ay: fitAxis(samples, c.iy, c.ly, 'y', true) };
}

export function predictMap(m: MapModel, f: number[]): { x: number; y: number } {
  return { x: axisPredict(m.ax, f), y: axisPredict(m.ay, f) };
}

export interface Selection {
  choice: Choice;
  /** медианная ошибка (px) на точке, не участвовавшей в обучении, для выбранной карты */
  lopoMedian: number;
  /** то же для полной модели — для сравнения в отчёте */
  lopoFull: number;
}

/** Ошибка по оси на каждой точке, когда эта точка исключена из обучения. */
// точек много (карта по следованию за светом) — исключаем их группами, а не по одной:
// иначе расчёт растёт квадратично и подвешивает страницу на секунды
const MAX_FOLDS = 12;

function lopoAxis(points: PointSamples[], idx: number[], lambda: number, axis: 'x' | 'y'): number[] {
  const F = Math.min(points.length, MAX_FOLDS);
  const err: number[] = new Array(points.length);
  for (let fold = 0; fold < F; fold++) {
    const train = points.flatMap((q, j) => (j % F === fold ? [] : q.samples));
    const a = fitAxis(train, idx, lambda, axis, false);
    points.forEach((p, k) => {
      if (k % F !== fold) return;
      const preds = p.samples.map((s) => axisPredict(a, s.f));
      err[k] = Math.abs(percentile(preds, 0.5) - (axis === 'x' ? p.x : p.y));
    });
  }
  return err;
}

export function selectMap(points: PointSamples[], sets: number[][] = FEATURE_SETS): Selection {
  const usable = points.filter((p) => p.samples.length > 0);
  if (usable.length < 5) return { choice: { ix: sets[sets.length - 1], lx: 3, iy: sets[sets.length - 1], ly: 3 }, lopoMedian: NaN, lopoFull: NaN };
  let best = { x: Infinity, y: Infinity };
  const choice: Choice = { ...DEFAULT_CHOICE };
  const errX: Record<string, number[]> = {};
  const errY: Record<string, number[]> = {};
  for (const idx of sets) {
    for (const lambda of LAMBDAS) {
      const key = `${idx.join(',')}|${lambda}`;
      errX[key] = lopoAxis(usable, idx, lambda, 'x');
      errY[key] = lopoAxis(usable, idx, lambda, 'y');
      // среднее, а не медиана: одна точка с огромной ошибкой должна портить оценку
      const sx = errX[key].reduce((a, b) => a + b, 0) / errX[key].length;
      const sy = errY[key].reduce((a, b) => a + b, 0) / errY[key].length;
      if (sx < best.x) {
        best.x = sx;
        choice.ix = idx;
        choice.lx = lambda;
      }
      if (sy < best.y) {
        best.y = sy;
        choice.iy = idx;
        choice.ly = lambda;
      }
    }
  }
  const comb = (ex: number[], ey: number[]) => percentile(ex.map((v, i) => Math.hypot(v, ey[i])), 0.5);
  const kx = `${choice.ix.join(',')}|${choice.lx}`, ky = `${choice.iy.join(',')}|${choice.ly}`;
  const full = `${sets[sets.length - 1].join(',')}|0.3`;
  return { choice, lopoMedian: comb(errX[kx], errY[ky]), lopoFull: comb(errX[full], errY[full]) };
}
