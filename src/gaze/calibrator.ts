// Хранит замеры калибровки, строит карту взгляда и понемногу уточняет её
// по подтверждённым ходам игрока (игрок подтвердил — значит, смотрел именно туда).

import { FEATURE_DIM } from './features';
import { percentile, type Sample } from './regression';
import { fitMap, predictMap, selectMap, DEFAULT_CHOICE, FEATURE_SETS, HEAD_SETS, type Choice, type MapModel, type Selection } from './select';

export interface PointRecording {
  x: number;
  y: number;
  features: number[][];
}

/** Убирает из замеров одной точки кадры, где радужка далеко от медианы (взгляд ещё летел). */
export function trimPoint(rec: PointRecording): number[][] {
  const fs = rec.features;
  if (fs.length < 5) return fs;
  const keys = [0, 1, 2, 3]; // координаты радужек
  const med = keys.map((k) => percentile(fs.map((f) => f[k]), 0.5));
  const mad = keys.map((k, i) => percentile(fs.map((f) => Math.abs(f[k] - med[i])), 0.5) || 1e-4);
  return fs.filter((f) => keys.every((k, i) => Math.abs(f[k] - med[i]) <= 3 * 1.4826 * mad[i]));
}

const MAX_ADAPT = 160;
const MAX_TUNE = 240;

export interface SavedCalibration {
  v: 1 | 2;
  mode: 'eyes' | 'head';
  choice: Choice;
  selection: Selection | null;
  errors: number[];
  /** строки [x, y, вес, ...признаки] */
  base: number[][];
  tune: number[][];
  adapt: number[][];
}
/** сколько точек из 9 нужно записать, чтобы карте можно было верить */
export const MIN_POINTS = 6;

export class CalibrationError extends Error {
  constructor(public goodPoints: number) {
    super(`записано точек: ${goodPoints}`);
  }
}
const ADAPT_WEIGHT = 0.7;

export class Calibrator {
  private base: Sample[] = [];
  private adapt: Sample[] = [];
  /** точки быстрой подстройки (после сдвига головы, при новом запуске): свежие и с большим весом */
  private tune: Sample[] = [];
  private model: MapModel | null = null;
  private choice: Choice = DEFAULT_CHOICE;
  /** итог выбора карты: какие признаки и какая ошибка «без одной точки» */
  selection: Selection | null = null;
  /** ошибки (px) последних проверок: валидация и подтверждённые ходы */
  private errors: number[] = [];

  get ready(): boolean {
    return this.model !== null;
  }

  /** 'eyes' — только взгляд, 'head' — курсор ведёт поворот головы */
  mode: 'eyes' | 'head' = 'eyes';

  setCalibration(points: PointRecording[]): void {
    const per = points.map((p) => ({
      x: p.x,
      y: p.y,
      samples: trimPoint(p).filter((f) => f.length === FEATURE_DIM).map((f) => ({ f, x: p.x, y: p.y, w: 1 })),
    }));
    const base = per.flatMap((p) => p.samples);
    // карта строится только по точкам со всех сторон экрана: 20 кадров у одной точки — не калибровка
    const good = per.filter((p) => p.samples.length >= 4);
    const xs = good.map((p) => p.x), ys = good.map((p) => p.y);
    const span = (v: number[]) => (v.length ? Math.max(...v) - Math.min(...v) : 0);
    const allX = span(points.map((p) => p.x)), allY = span(points.map((p) => p.y));
    // неудачная перенастройка не трогает прежнюю рабочую карту
    if (base.length < 15 || good.length < MIN_POINTS || span(xs) < 0.6 * allX || span(ys) < 0.6 * allY) throw new CalibrationError(good.length);
    this.base = base;
    this.adapt = [];
    this.tune = [];
    this.errors = [];
    this.selection = selectMap(per, this.mode === 'head' ? HEAD_SETS : FEATURE_SETS);
    this.choice = this.selection.choice;
    this.refit();
  }

  /**
   * Карта по следованию за светом: у каждого кадра своя цель (где был свет чуть раньше —
   * глаз отстаёт). Соседние кадры объединяются в «точки» для выбора признаков.
   */
  setFromTrace(frames: { f: number[]; x: number; y: number }[], bin = 8): void {
    const ok = frames.filter((s) => s.f.length === FEATURE_DIM);
    const per: { x: number; y: number; samples: Sample[] }[] = [];
    for (let i = 0; i + bin <= ok.length; i += bin) {
      const part = ok.slice(i, i + bin);
      per.push({
        x: part.reduce((a, s) => a + s.x, 0) / bin,
        y: part.reduce((a, s) => a + s.y, 0) / bin,
        samples: part.map((s) => ({ f: s.f, x: s.x, y: s.y, w: 1 })),
      });
    }
    const span = (v: number[]) => (v.length ? Math.max(...v) - Math.min(...v) : 0);
    if (per.length < 12 || span(per.map((p) => p.x)) < 200 || span(per.map((p) => p.y)) < 200) throw new CalibrationError(per.length);
    this.base = per.flatMap((p) => p.samples);
    this.adapt = [];
    this.tune = [];
    this.errors = [];
    this.selection = selectMap(per, this.mode === 'head' ? HEAD_SETS : FEATURE_SETS);
    this.choice = this.selection.choice;
    this.refit();
  }

  private refit() {
    this.model = fitMap([...this.base, ...this.tune, ...this.adapt], this.choice);
  }

  /**
   * Быстрая подстройка по нескольким точкам: они описывают, как игрок сидит сейчас,
   * поэтому весят больше старых, а старые подстройки постепенно вытесняются.
   */
  addTuning(points: PointRecording[], weight = 2): void {
    for (const p of points) {
      for (const f of trimPoint(p)) if (f.length === FEATURE_DIM) this.tune.push({ f, x: p.x, y: p.y, w: weight });
    }
    while (this.tune.length > MAX_TUNE) this.tune.shift();
    // подтверждённые ходы до подстройки описывают прежнюю посадку — их влияние уменьшаем
    this.adapt = this.adapt.slice(-Math.floor(MAX_ADAPT / 2));
    if (this.base.length) this.refit();
  }

  /** Всё, что нужно, чтобы восстановить карту в следующий раз (без повторной калибровки). */
  serialize(): SavedCalibration {
    const pack = (ss: Sample[]) => ss.map((x) => [Math.round(x.x), Math.round(x.y), x.w ?? 1, ...x.f.map((v) => Number(v.toPrecision(5)))]);
    return {
      v: 2,
      mode: this.mode,
      choice: this.choice,
      selection: this.selection,
      errors: this.errors,
      base: pack(this.base),
      tune: pack(this.tune),
      adapt: pack(this.adapt),
    };
  }

  /** Восстановить сохранённую карту. sx, sy — во сколько раз изменился размер окна с прошлого раза. */
  restore(d: SavedCalibration, sx = 1, sy = 1): boolean {
    if (!d || (d.v !== 1 && d.v !== 2) || !Array.isArray(d.base)) return false;
    const unpack = (rows: number[][]): Sample[] =>
      rows.filter((r) => r.length === 3 + FEATURE_DIM).map((r) => ({ x: r[0] * sx, y: r[1] * sy, w: r[2], f: r.slice(3) }));
    // сохранённые данные могли устареть или испортиться — проверяем, прежде чем что-то менять
    const okIdx = (a: unknown) => Array.isArray(a) && a.length > 0 && a.every((i) => Number.isInteger(i) && i >= 0 && i < FEATURE_DIM);
    const choice = d.choice && okIdx(d.choice.ix) && okIdx(d.choice.iy) ? d.choice : DEFAULT_CHOICE;
    const base = unpack(d.base);
    if (base.length < 15) return false;
    this.base = base;
    // в записях версии 1 подстройка могла быть испорчена слежением (2 декабря) — берём только калибровку
    this.tune = d.v === 2 ? unpack(d.tune ?? []) : [];
    this.adapt = d.v === 2 ? unpack(d.adapt ?? []) : [];
    this.mode = d.mode === 'head' ? 'head' : 'eyes';
    this.choice = choice;
    this.selection = d.selection;
    this.errors = d.v === 2 ? (d.errors ?? []).map((e) => e * Math.max(sx, sy)) : [];
    this.refit();
    return true;
  }

  predict(f: number[]): { x: number; y: number } | null {
    return this.model ? predictMap(this.model, f) : null;
  }

  /** Ошибка на независимой точке (px), считается медианой по её кадрам. */
  measureError(rec: PointRecording): number[] {
    if (!this.model) return [];
    return trimPoint(rec).map((f) => {
      const p = predictMap(this.model!, f);
      return Math.hypot(p.x - rec.x, p.y - rec.y);
    });
  }

  /** После проверки точки проверки тоже идут в карту: больше данных для игры. */
  addPoints(points: PointRecording[]): void {
    for (const p of points) {
      for (const f of trimPoint(p)) if (f.length === FEATURE_DIM) this.base.push({ f, x: p.x, y: p.y, w: 1 });
    }
    if (this.model) this.refit();
  }

  setValidationErrors(perPointMedians: number[]) {
    this.errors = [...perPointMedians];
  }

  /** Добавляет подтверждённое попадание: кадры, пока игрок держал взгляд на цели с центром (x, y). */
  addConfirmed(x: number, y: number, features: number[][]): void {
    if (!this.model || features.length === 0) return;
    const errs = features.map((f) => {
      const p = predictMap(this.model!, f);
      return Math.hypot(p.x - x, p.y - y);
    });
    this.errors.push(percentile(errs, 0.5));
    if (this.errors.length > 24) this.errors.shift();
    // берём не больше 20 кадров с одной цели, чтобы одна цель не перевесила
    const step = Math.max(1, Math.floor(features.length / 20));
    for (let i = 0; i < features.length; i += step) {
      this.adapt.push({ f: features[i], x, y, w: ADAPT_WEIGHT });
    }
    while (this.adapt.length > MAX_ADAPT) this.adapt.shift();
    this.refit();
  }

  /**
   * Подстройка по уверенному выбору слежением: каждый кадр окна — пара «признаки глаз ↔ где была точка».
   * Это настоящие известные места взгляда (а не «центр выбранной плитки»), поэтому дрейф исправляется сам.
   */
  addPursuit(pairs: { x: number; y: number; f: number[] }[]): void {
    if (!this.model || pairs.length < 10) return;
    const errs = pairs.map((p) => {
      const q = predictMap(this.model!, p.f);
      return Math.hypot(q.x - p.x, q.y - p.y);
    });
    this.errors.push(percentile(errs, 0.5));
    if (this.errors.length > 24) this.errors.shift();
    const step = Math.max(1, Math.floor(pairs.length / 24));
    // как подстройка по точкам: описывает, как игрок сидит сейчас, и весит больше старой калибровки
    for (let i = 0; i < pairs.length; i += step) this.tune.push({ f: pairs[i].f, x: pairs[i].x, y: pairs[i].y, w: 2 });
    while (this.tune.length > MAX_TUNE) this.tune.shift();
    this.refit();
  }

  /** Оценка ошибки (80-й процентиль, px), по которой игра решает, нужно ли увеличение. */
  errorP80(): number {
    return this.errors.length ? percentile(this.errors, 0.8) : 150;
  }

  errorMedian(): number {
    return this.errors.length ? percentile(this.errors, 0.5) : 150;
  }
}
