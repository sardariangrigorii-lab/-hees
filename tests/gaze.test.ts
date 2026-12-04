import { describe, expect, it } from 'vitest';
import { fitModel, fitRobust, predict, solve } from '../src/gaze/regression';
import { DwellSelector, pickTarget } from '../src/gaze/dwell';
import { Calibrator } from '../src/gaze/calibrator';
import { extractFeatures, measureEye, LM, FEATURE_DIM } from '../src/gaze/features';

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('регрессия', () => {
  it('решает линейную систему', () => {
    expect(solve([[2, 1], [1, 3]], [3, 5]).map((v) => +v.toFixed(6))).toEqual([0.8, 1.4]);
  });
  it('восстанавливает линейную карту', () => {
    const r = rng(1);
    const samples = Array.from({ length: 200 }, () => {
      const f = [r(), r(), r()];
      return { f, x: 100 + 800 * f[0] + 50 * f[2], y: 50 + 600 * f[1] };
    });
    const m = fitModel(samples, 0.001);
    const p = predict(m, [0.5, 0.5, 0.5]);
    expect(Math.abs(p.x - 525)).toBeLessThan(5);
    expect(Math.abs(p.y - 350)).toBeLessThan(5);
  });
  it('выбросы не портят карту', () => {
    const r = rng(2);
    const samples = Array.from({ length: 200 }, (_, i) => {
      const f = [r(), r()];
      const out = i % 10 === 0;
      return { f, x: 1000 * f[0] + (out ? 700 : 0), y: 1000 * f[1] };
    });
    const { model, kept } = fitRobust(samples, 0.001);
    expect(kept.length).toBeLessThan(200);
    const p = predict(model, [0.3, 0.6]);
    expect(Math.abs(p.x - 300)).toBeLessThan(25);
  });
});

describe('удержание взгляда', () => {
  const T = [
    { id: 'a', rect: { x: 0, y: 0, w: 100, h: 100 } },
    { id: 'b', rect: { x: 100, y: 0, w: 100, h: 100 } },
  ];
  it('притягивает к ближайшей цели в радиусе', () => {
    expect(pickTarget(T, 50, 150, 80, null)).toBe('a');
    expect(pickTarget(T, 50, 400, 80, null)).toBe(null);
    expect(pickTarget(T, 105, 50, 80, 'a')).toBe('a'); // гистерезис
    expect(pickTarget(T, 130, 50, 80, 'a')).toBe('b');
  });
  it('выбирает через dwellMs и не срабатывает на дрожании пополам', () => {
    const d = new DwellSelector({ dwellMs: 1000, snapPx: 50, refractoryMs: 500, graceMs: 300 });
    d.setTargets(T);
    let fired: string | null = null;
    // дрожание 50/50 между a и b — не должно выбрать за 3 секунды
    for (let t = 0; t <= 3000 && !fired; t += 33) {
      const f = d.update(t, Math.floor(t / 33) % 2 ? { x: 50, y: 50 } : { x: 150, y: 50 });
      if (f) fired = f.id;
    }
    expect(fired).toBe(null);
    d.reset(3000, false);
    // устойчивый взгляд на b с 25% промахов в a — выбирает b
    for (let t = 3000; t <= 7000 && !fired; t += 33) {
      const i = Math.floor(t / 33);
      const f = d.update(t, i % 4 === 0 ? { x: 50, y: 50 } : { x: 150, y: 50 }, [i]);
      if (f) {
        fired = f.id;
        expect(f.features.length).toBeGreaterThan(10);
        expect(f.center).toEqual({ x: 150, y: 50 });
      }
    }
    expect(fired).toBe('b');
  });
  it('короткий скачок к соседу не переносит выделение и не сбрасывает кольцо', () => {
    const d = new DwellSelector({ dwellMs: 1000, snapPx: 50, refractoryMs: 0, graceMs: 300, switchMs: 250 });
    d.setTargets(T);
    let fired = null;
    const focus: (string | null)[] = [];
    for (let t = 0; t <= 2000 && !fired; t += 33) {
      const jump = t >= 400 && t < 560; // 160 мс взгляд на соседнюю цель
      fired = d.update(t, jump ? { x: 150, y: 50 } : { x: 50, y: 50 });
      focus.push(d.focused);
    }
    expect(focus.includes('b')).toBe(false);
    expect(fired?.id).toBe('a');
  });
  it('после выбора та же цель не срабатывает снова, пока взгляд не уйдёт и не вернётся', () => {
    const d = new DwellSelector({ dwellMs: 500, snapPx: 50, refractoryMs: 300, graceMs: 300, rearm: true });
    d.setTargets(T);
    const fires: string[] = [];
    let t = 0;
    for (; t <= 3000; t += 33) {
      const f = d.update(t, { x: 50, y: 50 }); // всё время смотрит на a
      if (f) fires.push(f.id);
    }
    expect(fires).toEqual(['a']);
    for (; t <= 3600; t += 33) {
      const f = d.update(t, { x: 150, y: 50 }); // ушёл на b
      if (f) fires.push(f.id);
    }
    for (; t <= 4500; t += 33) {
      const f = d.update(t, { x: 50, y: 50 });
      if (f) fires.push(f.id);
    }
    expect(fires).toEqual(['a', 'b', 'a']);
  });
  it('если глаз не видно, накопленное сбрасывается, а после возвращения нужна пауза', () => {
    const d = new DwellSelector({ dwellMs: 600, snapPx: 50, refractoryMs: 0, graceMs: 300, settleMs: 800 });
    d.setTargets(T);
    let t = 0;
    for (; t < 500; t += 33) d.update(t, { x: 50, y: 50 });
    for (; t < 1500; t += 33) d.update(t, null);
    expect(d.state).toBe('lost');
    expect(d.progress('a')).toBe(0);
    let fireAt = -1;
    for (; t < 4000 && fireAt < 0; t += 33) if (d.update(t, { x: 50, y: 50 })) fireAt = t;
    expect(fireAt - 1500).toBeGreaterThanOrEqual(800 + 600 - 40);
  });
  it('короткая потеря глаз не сбрасывает удержание', () => {
    const d = new DwellSelector({ dwellMs: 1000, snapPx: 50, refractoryMs: 0, graceMs: 400 });
    d.setTargets(T);
    let fired = null;
    for (let t = 0; t <= 1500 && !fired; t += 50) {
      const blink = t >= 500 && t < 700;
      fired = d.update(t, blink ? null : { x: 50, y: 50 });
    }
    expect(fired?.id).toBe('a');
  });
});

describe('калибратор', () => {
  it('строит карту и уточняется по подтверждённым ходам', () => {
    const r = rng(3);
    const truth = (x: number, y: number) => {
      const f = new Array(FEATURE_DIM).fill(0).map(() => (r() - 0.5) * 0.01);
      f[0] = x / 1000 + (r() - 0.5) * 0.02;
      f[1] = y / 1000 + (r() - 0.5) * 0.02;
      return f;
    };
    const pts = [];
    for (const x of [100, 500, 900]) for (const y of [100, 400, 700]) {
      pts.push({ x, y, features: Array.from({ length: 25 }, () => truth(x, y)) });
    }
    const c = new Calibrator();
    c.setCalibration(pts);
    const p = c.predict(truth(300, 300))!;
    expect(Math.hypot(p.x - 300, p.y - 300)).toBeLessThan(60);
    c.addConfirmed(300, 300, Array.from({ length: 20 }, () => truth(300, 300)));
    expect(c.errorP80()).toBeLessThan(60);
  });
  it('дрейф (глаза сместились на 150 px) исправляется по уверенным выборам слежением', () => {
    const r = rng(5);
    const feat = (x: number, y: number) => {
      const f = new Array(FEATURE_DIM).fill(0).map(() => (r() - 0.5) * 0.01);
      f[0] = x / 1000 + (r() - 0.5) * 0.01;
      f[1] = y / 1000 + (r() - 0.5) * 0.01;
      return f;
    };
    const pts = [];
    for (const x of [100, 500, 900]) for (const y of [100, 400, 700]) pts.push({ x, y, features: Array.from({ length: 25 }, () => feat(x, y)) });
    const c = new Calibrator();
    c.setCalibration(pts);
    // теперь те же признаки соответствуют точке на 150 px правее (посадка сменилась)
    const drifted = (x: number, y: number) => feat(x - 150, y);
    const err = () => {
      const p = c.predict(drifted(500, 400))!;
      return Math.hypot(p.x - 500, p.y - 400);
    };
    expect(err()).toBeGreaterThan(100);
    for (const [cx, cy] of [[300, 250], [700, 250], [300, 550], [700, 550], [500, 400]]) {
      for (let k = 0; k < 2; k++) {
        const pairs = Array.from({ length: 48 }, (_, i) => {
          const a = (2 * Math.PI * i) / 48;
          const x = cx + 120 * Math.cos(a), y = cy + 120 * Math.sin(a);
          return { x, y, f: drifted(x, y) };
        });
        c.addPursuit(pairs);
      }
    }
    expect(err()).toBeLessThan(60);
  });
});

describe('признаки глаза', () => {
  it('радужка в центре — смещение около нуля, сдвиг вправо — плюс', () => {
    const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
    const set = (i: number, x: number, y: number) => (lm[i] = { x, y });
    const eye = (e: typeof LM.imgLeftEye, cx: number, irisDx: number) => {
      set(e.left, cx - 0.03, 0.4);
      set(e.right, cx + 0.03, 0.4);
      set(e.upper, cx, 0.39);
      set(e.lower, cx, 0.41);
      set(e.iris, cx + irisDx, 0.4);
    };
    eye(LM.imgLeftEye, 0.4, 0);
    eye(LM.imgRightEye, 0.6, 0);
    const m = measureEye(lm, LM.imgLeftEye, 640, 480)!;
    expect(Math.abs(m.ix)).toBeLessThan(1e-9);
    eye(LM.imgLeftEye, 0.4, 0.006);
    expect(measureEye(lm, LM.imgLeftEye, 640, 480)!.ix).toBeCloseTo(0.1, 5);
    const r = extractFeatures({ landmarks: lm, width: 640, height: 480 });
    expect(r.status).toBe('ok');
    expect(r.features).toHaveLength(FEATURE_DIM);
    // высокая оценка «моргания» при открытом глазе (взгляд вниз) — кадр годится
    expect(extractFeatures({ landmarks: lm, width: 640, height: 480, blinkLeft: 0.9 }).status).toBe('ok');
    // веко почти сомкнуто и оценка высокая — моргание
    set(LM.imgLeftEye.upper, 0.4, 0.398);
    set(LM.imgLeftEye.lower, 0.4, 0.402);
    expect(extractFeatures({ landmarks: lm, width: 640, height: 480, blinkLeft: 0.9 }).status).toBe('blink');
    expect(extractFeatures({ landmarks: [], width: 640, height: 480 }).status).toBe('noface');
  });
});

describe('калибровка по одной точке не принимается', () => {
  it('20 кадров у одной точки — ошибка, а не карта', async () => {
    const { Calibrator, CalibrationError } = await import('../src/gaze/calibrator');
    const { FEATURE_DIM } = await import('../src/gaze/features');
    const c = new Calibrator();
    const f = () => Array.from({ length: FEATURE_DIM }, () => Math.random() * 0.01);
    const pts = [{ x: 720, y: 410, features: Array.from({ length: 20 }, f) }];
    expect(() => c.setCalibration(pts)).toThrow(CalibrationError);
    expect(c.ready).toBe(false);
  });
});

describe('сохранённая калибровка', () => {
  it('сохраняется и восстанавливается, подстройка по точкам исправляет сдвиг', async () => {
    const { Calibrator } = await import('../src/gaze/calibrator');
    const { FEATURE_DIM } = await import('../src/gaze/features');
    // признаки линейно зависят от точки экрана; «сдвиг головы» — смещение признаков
    // шум с зерном: тест не падает случайно (раньше ~3 % прогонов)
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const feat = (x: number, y: number, shift = 0) => {
      const f = new Array(FEATURE_DIM).fill(0).map((_, i) => (i * 0.001));
      const ix = x / 1000 + shift, iy = y / 1000;
      f[0] = f[2] = ix; f[1] = f[3] = iy; f[6] = ix * ix; f[7] = iy * iy; f[8] = ix * iy;
      f[4] = f[5] = 0.3; f[13] = 0.12;
      return f.map((v) => v + (rnd() - 0.5) * 1e-4);
    };
    const grid: [number, number][] = [[700, 400], [80, 60], [700, 60], [1300, 60], [1300, 400], [1300, 740], [700, 740], [80, 740], [80, 400]];
    const rec = (x: number, y: number, shift = 0) => ({ x, y, features: Array.from({ length: 20 }, () => feat(x, y, shift)) });
    const c = new Calibrator();
    c.setCalibration(grid.map(([x, y]) => rec(x, y)));
    const saved = JSON.parse(JSON.stringify(c.serialize()));
    const r = new Calibrator();
    expect(r.restore(saved)).toBe(true);
    const p = r.predict(feat(400, 300))!;
    expect(Math.hypot(p.x - 400, p.y - 300)).toBeLessThan(20);
    // игрок сел иначе: признаки сдвинулись — ошибка большая
    const err = () => {
      const q = r.predict(feat(1000, 500, 0.05))!;
      return Math.hypot(q.x - 1000, q.y - 500);
    };
    const before = err();
    expect(before).toBeGreaterThan(30);
    r.addTuning([[700, 400], [80, 60], [1300, 60], [1300, 740], [80, 740]].map(([x, y]) => rec(x, y, 0.05)), 2);
    expect(err()).toBeLessThan(before / 2);
  });
});
