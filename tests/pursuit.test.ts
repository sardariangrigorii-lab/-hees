import { describe, expect, it } from 'vitest';
import { phases, PursuitSelector, type PursuitTarget } from '../src/gaze/pursuit';

const targets = (n: number): PursuitTarget[] =>
  phases(n).map((phase, i) => ({ id: `t${i}`, cx: 300 + (i % 2) * 500, cy: 200 + Math.floor(i / 2) * 400, r: 120, phase }));

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** Взгляд следит за точкой цели k со сдвигом, сжатием и шумом; null — смотрит в одно место. */
function run(sel: PursuitSelector, list: PursuitTarget[], k: number | null, ms = 4000, lag = 120, noiseY = 25) {
  sel.setTargets(list);
  for (let t = 0; t < ms; t += 33) {
    let p = { x: 640 + rnd() * 8, y: 400 + rnd() * 8 };
    if (k !== null) {
      const d = sel.dot(list[k], t - lag);
      p = { x: 0.6 * d.x + 250 + rnd() * 25, y: 0.7 * d.y - 180 + rnd() * noiseY };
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
        const r = run(new PursuitSelector({ periodMs: 6000, windowMs: 3000 }), list, k, 8000);
        expect(r?.id).toBe(`t${k}`);
      }
    }
  });
  it('полоски вдоль верхнего и нижнего края: следим — выбирается, следим за плиткой — нет', () => {
    const tiles = targets(3).map((t, i) => ({ ...t, shape: 'rect' as const, hw: 200, hh: 150, dir: i % 2 ? -1 : 1 }));
    const edges = [
      { id: 'pause', cx: 720, cy: 20, r: 0, shape: 'hline' as const, hw: 680, phase: 0, strict: true, periodMs: 14000 },
      { id: 'back', cx: 720, cy: 800, r: 0, shape: 'hline' as const, hw: 680, phase: Math.PI, strict: true, periodMs: 14000 },
    ];
    const list = [...tiles, ...edges];
    const opts = { periodMs: 6000, windowMs: 3000 };
    expect(run(new PursuitSelector(opts), list, 3, 12000)?.id).toBe('pause');
    expect(run(new PursuitSelector(opts), list, 4, 12000)?.id).toBe('back');
    for (let k = 0; k < 3; k++) expect(run(new PursuitSelector(opts), list, k, 8000)?.id).toBe(`t${k}`);
    // по вертикали взгляд дрожит сильнее (только глаза) — «Назад» всё равно узнаётся
    expect(run(new PursuitSelector(opts), list, 4, 12000, 120, 90)?.id).toBe('back');
  });
  it('следим за широкой «Подтвердить» — «Пауза» и «Назад» у краёв не срабатывают', () => {
    const edges = [
      { id: 'pause', cx: 720, cy: 20, r: 0, shape: 'hline' as const, hw: 680, phase: 0, strict: true, periodMs: 14000 },
      { id: 'back', cx: 720, cy: 800, r: 0, shape: 'hline' as const, hw: 680, phase: Math.PI, strict: true, periodMs: 14000 },
    ];
    const opts = { periodMs: 6000, windowMs: 3000 };
    for (let ph = 0; ph < 8; ph++) {
      const confirm = { id: 'confirm', cx: 900, cy: 400, r: 0, shape: 'rect' as const, hw: 440, hh: 150, dir: 1, phase: (ph * Math.PI) / 4 };
      const list = [confirm, ...edges];
      expect(run(new PursuitSelector(opts), list, 0, 9000)?.id).toBe('confirm');
      expect(run(new PursuitSelector(opts), list, 1, 9000)?.id).toBe('pause');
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
