import { describe, expect, it } from 'vitest';
import { headOffset, headRefFrom, roomCheck } from '../src/gaze/headpos';

const f = (x: number, y: number, s: number) => { const v = new Array(14).fill(0); v[11] = x; v[12] = y; v[13] = s; return v; };

describe('положение головы', () => {
  it('опора — медиана кадров настройки', () => {
    const fr = Array.from({ length: 30 }, (_, i) => f(0.5 + (i % 3) * 0.001, 0.45, 0.13));
    fr.push(f(0.9, 0.9, 0.5)); // выброс
    const r = headRefFrom(fr)!;
    expect(r.x).toBeCloseTo(0.501, 2);
    expect(r.s).toBeCloseTo(0.13, 3);
    expect(headRefFrom(fr.slice(0, 5))).toBeNull();
  });
  it('сдвиг головы — подсказка, куда вернуться', () => {
    const r = { x: 0.5, y: 0.45, s: 0.13 };
    expect(headOffset(f(0.52, 0.46, 0.13), r).ok).toBe(true);
    expect(headOffset(f(0.7, 0.45, 0.13), r).hint).toBe('→');
    expect(headOffset(f(0.3, 0.45, 0.13), r).hint).toBe('←');
    expect(headOffset(f(0.5, 0.65, 0.13), r).hint).toBe('↑');
    expect(headOffset(f(0.5, 0.45, 0.08), r).hint).toBe('ближе');
    expect(headOffset(f(0.5, 0.45, 0.2), r).hint).toBe('дальше');
  });
  it('условия перед игрой', () => {
    expect(roomCheck({ frame: 30, face: 30, scale: 0.13 })).toMatch(/темно/);
    expect(roomCheck({ frame: 160, face: 70, scale: 0.13 })).toMatch(/сзади/);
    expect(roomCheck({ frame: 120, face: 110, scale: 0.05 })).toMatch(/ближе/);
    expect(roomCheck({ frame: 120, face: 110, scale: 0.13 })).toBeNull();
  });
});
