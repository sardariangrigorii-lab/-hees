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
    this.base = [];
    this.adapt = [];
    this.errors = [];
    const per = points.map((p) => ({
      x: p.x,
      y: p.y,
      samples: trimPoint(p).filter((f) => f.length === FEATURE_DIM).map((f) => ({ f, x: p.x, y: p.y, w: 1 })),
    }));
    this.base = per.flatMap((p) => p.samples);
    // карта строится только по точкам со всех сторон экрана: 20 кадров у одной точки — не калибровка
    const good = per.filter((p) => p.samples.length >= 4);
    const xs = good.map((p) => p.x), ys = good.map((p) => p.y);
    const span = (v: number[]) => (v.length ? Math.max(...v) - Math.min(...v) : 0);
    const allX = span(points.map((p) => p.x)), allY = span(points.map((p) => p.y));
    if (this.base.length < 15 || good.length < MIN_POINTS || span(xs) < 0.6 * allX || span(ys) < 0.6 * allY) {
      this.base = [];
      throw new CalibrationError(good.length);
    }
    this.selection = selectMap(per, this.mode === 'head' ? HEAD_SETS : FEATURE_SETS);
    this.choice = this.selection.choice;
    this.refit();
  }

  private refit() {
    this.model = fitMap([...this.base, ...this.adapt], this.choice);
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
   * Подтверждённое попадание в крупную плитку. Игрок мог смотреть в любую её часть, поэтому
   * центр — не ответ. Если карта и так попадает внутрь плитки, уточнять нечего (ошибка 0).
   * Если промахивается — учимся на ближайшей точке внутри плитки, а не на её центре.
   */
  addConfirmedRect(rect: { x: number; y: number; w: number; h: number }, features: number[][]): void {
    if (!this.model || features.length === 0) return;
    const ps = features.map((f) => predictMap(this.model!, f));
    const px = percentile(ps.map((p) => p.x), 0.5), py = percentile(ps.map((p) => p.y), 0.5);
    const mx = rect.w * 0.15, my = rect.h * 0.15;
    const tx = Math.min(Math.max(px, rect.x + mx), rect.x + rect.w - mx);
    const ty = Math.min(Math.max(py, rect.y + my), rect.y + rect.h - my);
    const err = Math.hypot(px - tx, py - ty);
    if (err < 1) {
      this.errors.push(0);
      if (this.errors.length > 24) this.errors.shift();
      return;
    }
    this.addConfirmed(tx, ty, features);
  }

  /** Оценка ошибки (80-й процентиль, px), по которой игра решает, нужно ли увеличение. */
  errorP80(): number {
    return this.errors.length ? percentile(this.errors, 0.8) : 150;
  }

  errorMedian(): number {
    return this.errors.length ? percentile(this.errors, 0.5) : 150;
  }
}
