import { describe, expect, it } from 'vitest';
import { phases, PursuitSelector, type PursuitTarget } from '../src/gaze/pursuit';

const targets = (n: number): PursuitTarget[] =>
  phases(n).map((phase, i) => ({ id: `t${i}`, cx: 300 + (i % 2) * 500, cy: 200 + Math.floor(i / 2) * 400, r: 120, phase }));

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** Взгляд следит за точкой цели k со сдвигом, сжатием и шумом; null — смотрит в одно место. */
function run(sel: PursuitSelector, list: PursuitTarget[], k: number | null, ms = 4000, lag = 120) {
  sel.setTargets(list);
  for (let t = 0; t < ms; t += 33) {
    let p = { x: 640 + rnd() * 8, y: 400 + rnd() * 8 };
    if (k !== null) {
      const d = sel.dot(list[k], t - lag);
      p = { x: 0.6 * d.x + 250 + rnd() * 25, y: 0.7 * d.y - 180 + rnd() * 25 };
    }
    const id = sel.update(t, p);
    if (id) return { id, t };
  }
  return null;
}

describe('следить за точкой', () => {
  it('сдвиг калибровки на 250 px и сжатие не мешают: выбирается та цель, за чьей точкой следят', () => {
    for (const n of [2, 3, 4, 5]) {
      for (let k = 0; k < n; k++) {
        const r = run(new PursuitSelector(), targets(n), k);
        expect(r?.id).toBe(`t${k}`);
        expect(r!.t).toBeLessThan(3000);
      }
    }
  });
  it('полоска по рамке плиток (соседние в разные стороны, период 4 с) тоже различается', () => {
    for (const n of [3, 4, 5]) {
      const list = targets(n).map((t, i) => ({ ...t, shape: 'rect' as const, hw: 200, hh: 150, dir: i % 2 ? -1 : 1 }));
      for (let k = 0; k < n; k++) {
        const r = run(new PursuitSelector({ periodMs: 4000, windowMs: 2800 }), list, k, 6000);
        expect(r?.id).toBe(`t${k}`);
      }
    }
  });
  it('неподвижный взгляд ничего не выбирает', () => {
    expect(run(new PursuitSelector(), targets(4), null, 8000)).toBeNull();
  });
  it('после выбора точки замирают и выбор не повторяется сразу', () => {
    const sel = new PursuitSelector();
    const list = targets(3);
    const r = run(sel, list, 1)!;
    expect(sel.frozen).toBe(true);
    expect(sel.update(r.t + 500, { x: 1, y: 1 })).toBeNull();
  });
});
