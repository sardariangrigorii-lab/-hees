import { describe, it, expect } from 'vitest';
import { PursuitSelector } from '../src/gaze/pursuit';

// «Назад» — осторожная цель: тот же уверенный взгляд выбирает её позже, чем обычную плитку
function pickTime(careful: boolean): number | null {
  const s = new PursuitSelector({ periodMs: 6000, windowMs: 3000, minScore: 0.6, holdMs: 500 });
  const a = { id: 'a', cx: 300, cy: 300, r: 0, shape: 'rect' as const, hw: 200, hh: 150, dir: 1, phase: 0, periodMs: 6000, careful };
  const b = { id: 'b', cx: 900, cy: 300, r: 0, shape: 'rect' as const, hw: 200, hh: 150, dir: -1, phase: 2, periodMs: 6000 };
  s.setTargets([a, b]);
  for (let t = 0; t < 15000; t += 33) {
    const d = s.dot(a, t - 150);
    if (s.update(t, { x: d.x, y: d.y }) === 'a') return t;
  }
  return null;
}

describe('осторожная цель', () => {
  it('выбирается, но удержание дольше', () => {
    const n = pickTime(false), c = pickTime(true);
    expect(n).not.toBeNull();
    expect(c).not.toBeNull();
    expect(c! - n!).toBeGreaterThanOrEqual(400);
  });
});
