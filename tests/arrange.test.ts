import { describe, it, expect } from 'vitest';
import { arrangeFrames } from '../src/gaze/arrange';
import { pathPoint, pearson } from '../src/gaze/pursuit';

describe('arrangeFrames', () => {
  it('две плитки и «Назад» под доской: свет не едет рядом, движения не похожи', () => {
    const g = [
      { cx: 736, cy: 477, hw: 207, hh: 285 },
      { cx: 1183, cy: 477, hw: 207, hh: 285 },
      { cx: 256, cy: 642, hw: 231, hh: 121 },
    ];
    const per = 9193;
    const t0 = performance.now();
    const plan = arrangeFrames(g, per);
    expect(performance.now() - t0).toBeLessThan(400);
    let near = 0;
    for (let i = 0; i < 200; i++) {
      const pts = g.map((x, k) => pathPoint({ id: '', r: 0, shape: 'rect', ...x, dir: plan[k].dir, phase: 0 }, plan[k].phase + (2 * Math.PI * i) / 200));
      for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) if (Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y) < 120) near++;
    }
    expect(near / 200).toBeLessThan(0.08); // свет двух блоков рядом — не дольше мгновения
    // окно 1,6 с: взгляд за одним блоком не похож на свет другого
    let worst = -1;
    const P = (k: number, t: number) => pathPoint({ id: '', r: 0, shape: 'rect', ...g[k], dir: plan[k].dir, phase: 0 }, plan[k].phase + (2 * Math.PI * t) / per);
    for (let s0 = 0; s0 < per; s0 += 100) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) {
      const ax: number[] = [], ay: number[] = [], bx: number[] = [], by: number[] = [];
      for (let t = s0; t < s0 + 1600; t += 33) { const p = P(a, t), q = P(b, t); ax.push(p.x); ay.push(p.y); bx.push(q.x); by.push(q.y); }
      const sd = (v: number[]) => { const m = v.reduce((q, w) => q + w, 0) / v.length; return Math.sqrt(v.reduce((q, w) => q + (w - m) ** 2, 0) / v.length); };
      const mx = Math.max(sd(ax), sd(ay)), r: number[] = [];
      if (sd(ax) > 0.25 * mx) r.push(pearson(ax, bx));
      if (sd(ay) > 0.25 * mx) r.push(pearson(ay, by));
      worst = Math.max(worst, Math.min(...r));
    }
        expect(worst).toBeLessThan(0.6);
  });
  it('4 четверти и «Назад» считаются быстро', () => {
    const g = [
      { cx: 120, cy: 120, hw: 104, hh: 104 }, { cx: 360, cy: 120, hw: 104, hh: 104 },
      { cx: 120, cy: 360, hw: 104, hh: 104 }, { cx: 360, cy: 360, hw: 104, hh: 104 },
      { cx: 900, cy: 400, hw: 400, hh: 200 },
    ];
    const t0 = performance.now();
    const plan = arrangeFrames(g, 6000);
    expect(plan.length).toBe(5);
    expect(performance.now() - t0).toBeLessThan(800);
  });
});

describe('arrangeFrames: крайние случаи', () => {
  it('рамка нулевого размера не ломает план', () => {
    const r = arrangeFrames([{ cx: 0, cy: 0, hw: 0, hh: 0 }, { cx: 10, cy: 10, hw: 0, hh: 0 }], 6000);
    expect(r).toHaveLength(2);
  });
  it('много целей — план быстро и на все цели', () => {
    const g = Array.from({ length: 9 }, (_, i) => ({ cx: 150 + (i % 4) * 300, cy: 150 + Math.floor(i / 4) * 250, hw: 120, hh: 90 }));
    const t = Date.now();
    expect(arrangeFrames(g, 6000)).toHaveLength(9);
    expect(Date.now() - t).toBeLessThan(1000);
  });
});
