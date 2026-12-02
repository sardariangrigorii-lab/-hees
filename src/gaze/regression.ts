// Карта «вектор глаз → точка экрана»: гребневая регрессия со стандартизацией признаков.
// Всегда решается, не может зациклиться и не отвергает данные «по геометрии».

export interface Sample {
  f: number[];
  x: number;
  y: number;
  w?: number; // вес, по умолчанию 1
}

export interface GazeModel {
  mean: number[];
  std: number[];
  wx: number[]; // последний элемент — свободный член
  wy: number[];
}

/** Решает A·x = b методом Гаусса с выбором ведущего элемента. A — n×n. */
export function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    if (Math.abs(d) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / d;
      if (k === 0) continue;
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

export function fitModel(samples: Sample[], lambda = 1): GazeModel {
  if (samples.length === 0) throw new Error('нет данных для калибровки');
  const d = samples[0].f.length;
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  let wsum = 0;
  for (const s of samples) {
    const w = s.w ?? 1;
    wsum += w;
    for (let j = 0; j < d; j++) mean[j] += w * s.f[j];
  }
  for (let j = 0; j < d; j++) mean[j] /= wsum;
  for (const s of samples) {
    const w = s.w ?? 1;
    for (let j = 0; j < d; j++) std[j] += w * (s.f[j] - mean[j]) ** 2;
  }
  for (let j = 0; j < d; j++) std[j] = Math.sqrt(std[j] / wsum) || 1;

  const D = d + 1;
  const A = Array.from({ length: D }, () => new Array(D).fill(0));
  const bx = new Array(D).fill(0);
  const by = new Array(D).fill(0);
  const z = new Array(D);
  for (const s of samples) {
    const w = s.w ?? 1;
    for (let j = 0; j < d; j++) z[j] = (s.f[j] - mean[j]) / std[j];
    z[d] = 1;
    for (let i = 0; i < D; i++) {
      const wi = w * z[i];
      bx[i] += wi * s.x;
      by[i] += wi * s.y;
      for (let j = i; j < D; j++) A[i][j] += wi * z[j];
    }
  }
  for (let i = 0; i < D; i++) for (let j = 0; j < i; j++) A[i][j] = A[j][i];
  // регуляризация (кроме свободного члена), масштабируется под объём данных
  const reg = lambda * Math.max(1, wsum / 50);
  for (let i = 0; i < d; i++) A[i][i] += reg;
  return { mean, std, wx: solve(A, bx), wy: solve(A, by) };
}

export function predict(m: GazeModel, f: number[]): { x: number; y: number } {
  const d = m.mean.length;
  let x = m.wx[d], y = m.wy[d];
  for (let j = 0; j < d; j++) {
    const z = (f[j] - m.mean[j]) / m.std[j];
    x += m.wx[j] * z;
    y += m.wy[j] * z;
  }
  return { x, y };
}

/** Медиана и перцентили для отчётов о точности. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

/**
 * Обучает карту в два прохода: после первого отбрасывает замеры с ошибкой
 * больше трёх медиан (моргания, отвлечения), затем обучает заново.
 */
export function fitRobust(samples: Sample[], lambda = 1): { model: GazeModel; kept: Sample[] } {
  let model = fitModel(samples, lambda);
  const errs = samples.map((s) => {
    const p = predict(model, s.f);
    return Math.hypot(p.x - s.x, p.y - s.y);
  });
  const med = percentile(errs, 0.5);
  const kept = samples.filter((_, i) => errs[i] <= Math.max(3 * med, 1));
  if (kept.length >= Math.max(10, samples.length * 0.5) && kept.length < samples.length) {
    model = fitModel(kept, lambda);
    return { model, kept };
  }
  return { model, kept: samples };
}
