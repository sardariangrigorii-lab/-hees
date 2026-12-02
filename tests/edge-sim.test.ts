import { describe, expect, it } from 'vitest';
import { PursuitSelector, type PursuitTarget } from '../src/gaze/pursuit';

// Реалистичный взгляд с веб-камеры: запаздывание, догоняющие скачки, сжатие к центру, сдвиг, шум 50 px
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const W = 1414, H = 787, SPEED = 115;
const edges: PursuitTarget[] = [
  { id: 'more', cx: W / 2, cy: 20, r: 0, shape: 'hline', hw: W / 2 - 150, hh: 0, dir: 1, phase: 0, strict: true, periodMs: (4 * (W / 2 - 150) * 1000) / SPEED },
  { id: 'pause', cx: 20, cy: H / 2, r: 0, shape: 'vline', hw: 0, hh: (H - 88) / 2 - 70, dir: 1, phase: Math.PI / 2, strict: true, periodMs: (4 * ((H - 88) / 2 - 70) * 1000) / SPEED },
  { id: 'back', cx: W / 2, cy: H - 20, r: 0, shape: 'hline', hw: W / 2 - 150, hh: 0, dir: 1, phase: Math.PI, strict: true, periodMs: (4 * (W / 2 - 150) * 1000) / SPEED },
];
const frames: PursuitTarget[] = [0, 1, 2].map((i) => ({ id: `sector:${i}`, cx: 300 + i * 330, cy: 400, r: 0, shape: 'rect', hw: i === 2 ? 180 : 140, hh: 130, dir: i ? -1 : 1, phase: i * Math.PI * 0.7, periodMs: (4 * (i === 2 ? 310 : 270) * 1000) / 200 }));

const EM = 0.65;
function sim(follow: string | null, opts: { noise: number; gain: number; ms?: number; drop?: boolean }) {
  const sel = new PursuitSelector({ periodMs: 6000, windowMs: 3000, minScore: 0.75, holdMs: 500, edgeMin: EM, edgeFlat: 0.7 });
  const list = [...edges, ...frames];
  sel.setTargets(list);
  let eye = { x: W / 2, y: H / 2 }, sm = { ...eye }, picks: { id: string; t: number }[] = [];
  for (let t = 0; t < (opts.ms ?? 20000); t += 33) {
    if (follow) {
      const d = sel.dot(list.find((x) => x.id === follow)!, t - 150);
      // плавное слежение с отставанием и догоняющий скачок, когда отстал больше 60 px
      eye = { x: eye.x + 0.25 * (d.x - eye.x), y: eye.y + 0.25 * (d.y - eye.y) };
      if (Math.hypot(d.x - eye.x, d.y - eye.y) > 60) eye = { x: d.x, y: d.y };
    } else eye = { x: 700 + rnd() * 5, y: 400 + rnd() * 5 };
    // карта взгляда: сжатие к центру, сдвиг, шум
    const g = { x: W / 2 + opts.gain * (eye.x - W / 2) + 80 + rnd() * opts.noise, y: H / 2 + opts.gain * (eye.y - H / 2) - 60 + rnd() * opts.noise };
    sm = { x: sm.x + 0.35 * (g.x - sm.x), y: sm.y + 0.35 * (g.y - sm.y) };
    // веб-камера: каждый 5-й кадр без глаз и моргание 0,3 с раз в 3 с
    const lost = opts.drop && (rnd() > 0.6 || t % 3000 < 300);
    const id = sel.update(t, lost ? null : sm);
    if (id) picks.push({ id, t });
  }
  return picks;
}

describe('края экрана при живом взгляде (симуляция)', () => {
  for (const noise of [30, 60, 90]) for (const gain of [0.5, 0.8]) for (const id of ['pause', 'back', 'more']) {
    it(`${id}: шум ${noise}, сжатие ${gain}`, () => {
      const p = sim(id, { noise, gain, ms: 30000 });
      console.log(id, noise, gain, p[0]?.t);
      expect(p[0]?.id).toBe(id);
    });
  }
  for (const noise of [30, 60, 90]) for (const f of ['sector:0', 'sector:1', 'sector:2', null]) {
    it(`${f ?? 'неподвижный взгляд'} не включает края (шум ${noise})`, () => {
      const p = sim(f, { noise, gain: 0.6, ms: 60000 });
      expect(p.filter((x) => edges.some((e) => e.id === x.id))).toEqual([]);
    });
  }
});

describe('четверти доски при живом взгляде (симуляция)', () => {
  for (const noise of [30, 60, 90]) for (const gain of [0.5, 0.8]) {
    it(`четверть: шум ${noise}, сжатие ${gain}`, () => {
      const p = sim('sector:0', { noise, gain, ms: 15000 });
      console.log('sector', noise, gain, p[0]?.id, p[0]?.t);
      expect(p[0]?.id).toBe('sector:0');
    });
  }
});

describe('потери кадров и моргания не мешают', () => {
  for (const id of ['sector:0', 'pause', 'back']) {
    it(`${id} с потерями кадров`, () => {
      const p = sim(id, { noise: 60, gain: 0.6, ms: 20000, drop: true });
      console.log('drop', id, p[0]?.id, p[0]?.t);
      expect(p[0]?.id).toBe(id);
    });
  }
});
