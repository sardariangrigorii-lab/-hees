import { describe, it, expect } from 'vitest';
import { arrangeFrames } from '../src/gaze/arrange';
import { pathPoint, pearson } from '../src/gaze/pursuit';

describe('arrangeFrames', () => {
  it('две плитки и «Назад» под доской: свет не едет рядом, движения не похожи', () => {
    const g = [
      { cx: 735, cy: 300, hw: 200, hh: 280 },
      { cx: 1180, cy: 300, hw: 200, hh: 280 },
      { cx: 250, cy: 680, hw: 230, hh: 90 },
    ];
    const per = 6000;
    const t0 = performance.now();
    const plan = arrangeFrames(g, per);
    expect(performance.now() - t0).toBeLessThan(400);
    let minD = Infinity;
    for (let i = 0; i < 200; i++) {
      const pts = g.map((x, k) => pathPoint({ id: '', r: 0, shape: 'rect', ...x, dir: plan[k].dir, phase: 0 }, plan[k].phase + (2 * Math.PI * i) / 200));
      minD = Math.min(minD, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
    }
    expect(minD).toBeGreaterThan(150);
    // окно 1,6 с: взгляд за одним блоком не похож на свет другого
    let worst = -1;
    const P = (k: number, t: number) => pathPoint({ id: '', r: 0, shape: 'rect', ...g[k], dir: plan[k].dir, phase: 0 }, plan[k].phase + (2 * Math.PI * t) / per);
    for (let s0 = 0; s0 < per; s0 += 100) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) {
      const ax: number[] = [], ay: number[] = [], bx: number[] = [], by: number[] = [];
      for (let t = s0; t < s0 + 1600; t += 33) { const p = P(a, t), q = P(b, t); ax.push(p.x); ay.push(p.y); bx.push(q.x); by.push(q.y); }
      worst = Math.max(worst, Math.min(pearson(ax, bx), pearson(ay, by)));
    }
    console.log('worst', worst, plan);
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
