import { describe, expect, it } from 'vitest';
import { FEATURE_DIM } from '../src/gaze/features';
import { fitModel, predict } from '../src/gaze/regression';
import { fitMap, predictMap, selectMap } from '../src/gaze/select';

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// Модель живой калибровки: слабый шумный сигнал радужки + медленный дрейф головы,
// который совпадает с порядком точек калибровки (то, что ломало полную модель).
function session(seed: number) {
  const r = rng(seed);
  const n = () => (r() - 0.5) * 2;
  const W = 1440, H = 820;
  const grid: [number, number][] = [[0.5, 0.5], [0.06, 0.08], [0.5, 0.08], [0.94, 0.08], [0.94, 0.5], [0.94, 0.92], [0.5, 0.92], [0.06, 0.92], [0.06, 0.5]];
  let drift = 0;
  const frame = (x: number, y: number) => {
    const u = x / W - 0.5, v = y / H - 0.5;
    const f = new Array(FEATURE_DIM).fill(0).map(() => n() * 0.003);
    const ix = 0.08 * u + n() * 0.012, iy = 0.03 * v + n() * 0.01;
    f[0] = ix + n() * 0.006; f[1] = iy + n() * 0.006; f[2] = ix + n() * 0.006; f[3] = iy + n() * 0.006;
    f[4] = f[5] = 0.3 - 0.05 * v + n() * 0.02;
    f[6] = ix * ix; f[7] = iy * iy; f[8] = ix * iy;
    f[9] = 0.02 * u + n() * 0.01; f[10] = 0.02 * v + n() * 0.01;
    f[11] = 0.5 + drift; f[12] = 0.45 + drift * 0.7; f[13] = 0.12 + drift * 0.1;
    return f;
  };
  const points = grid.map(([fx, fy]) => {
    drift += (r() - 0.3) * 0.02; // голова понемногу уезжает
    const x = fx * W, y = fy * H;
    return { x, y, samples: Array.from({ length: 30 }, () => ({ f: frame(x, y), x, y, w: 1 })) };
  });
  drift += 0.03; // к проверке голова сдвинулась ещё
  const test = [[0.28, 0.3], [0.72, 0.3], [0.72, 0.7], [0.28, 0.7]].map(([fx, fy]) => {
    const x = fx * W, y = fy * H;
    return { x, y, fs: Array.from({ length: 30 }, () => frame(x, y)) };
  });
  return { points, test };
}

const med = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];

describe('выбор карты взгляда', () => {
  it('на независимых точках ошибается меньше полной модели', () => {
    let full = 0, chosen = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { points, test } = session(seed);
      const all = points.flatMap((p) => p.samples);
      const fm = fitModel(all, 1);
      const sel = selectMap(points);
      const mm = fitMap(all, sel.choice);
      for (const t of test) {
        full += med(t.fs.map((f) => { const p = predict(fm, f); return Math.hypot(p.x - t.x, p.y - t.y); }));
        chosen += med(t.fs.map((f) => { const p = predictMap(mm, f); return Math.hypot(p.x - t.x, p.y - t.y); }));
      }
    }
    console.log(`средняя ошибка: полная модель ${Math.round(full / 24)} px, выбранная ${Math.round(chosen / 24)} px`);
    expect(chosen).toBeLessThan(full * 0.7);
  });
});
