// Выбор удержанием взгляда.
// У каждой активной цели свой «накопитель»: растёт, пока взгляд на ней, и медленно убывает, когда нет.
// Поэтому дрожание между соседями не сбрасывает выбор, но и не выбирает соседа случайно.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Target {
  id: string;
  rect: Rect;
}

export interface DwellOptions {
  /** сколько миллисекунд взгляда нужно для выбора */
  dwellMs: number;
  /** на каком расстоянии от цели (px) взгляд ещё «притягивается» к ближайшей */
  snapPx: number;
  /** пауза после выбора, пока ничего не копится */
  refractoryMs: number;
  /** сколько можно не видеть глаз без потери накопленного */
  graceMs: number;
  /**
   * Сколько взгляд должен продержаться на другой цели, прежде чем выделение перейдёт на неё.
   * Короткие скачки взгляда к соседу не перекрашивают экран и не сбивают кольцо.
   */
  switchMs?: number;
  /**
   * Перевзвод: после выбора цель, на которую игрок уже смотрит, не начнёт копиться,
   * пока взгляд не уйдёт с неё и не вернётся. Так одно долгое смотрение не выбирает два раза.
   */
  rearm?: boolean;
  /** После потери глаз дольше graceMs всё накопленное сбрасывается, и копить можно только после settleMs устойчивого взгляда. */
  settleMs?: number;
}

export type DwellState = 'ready' | 'resting' | 'lost' | 'settling' | 'thinking';

export interface DwellFire {
  id: string;
  center: { x: number; y: number };
  rect: Rect;
  /** признаки кадров, пока взгляд был на этой цели, — для уточнения калибровки */
  features: number[][];
}

export const DEFAULT_DWELL: DwellOptions = { dwellMs: 1000, snapPx: 120, refractoryMs: 600, graceMs: 400 };

export function center(r: Rect) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function distToRect(px: number, py: number, r: Rect): number {
  const dx = Math.max(r.x - px, 0, px - (r.x + r.w));
  const dy = Math.max(r.y - py, 0, py - (r.y + r.h));
  return Math.hypot(dx, dy);
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Цель, на которую сейчас смотрят: та, что содержит точку, иначе ближайшая в радиусе притяжения. */
export function pickTarget(targets: Target[], x: number, y: number, snapPx: number, prev: string | null): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const t of targets) {
    let d = distToRect(x, y, t.rect);
    if (d === 0) {
      // внутри: сравниваем по расстоянию до центра, нормированному по размеру
      const c = center(t.rect);
      d = -1 + Math.hypot((x - c.x) / t.rect.w, (y - c.y) / t.rect.h) * 0.01;
    }
    // небольшой гистерезис в пользу текущей цели
    if (t.id === prev) d -= Math.min(20, snapPx * 0.15);
    if (d < bestD) {
      bestD = d;
      best = t.id;
    }
  }
  return bestD <= snapPx ? best : null;
}

export class DwellSelector {
  private acc = new Map<string, number>();
  private feats = new Map<string, number[][]>();
  private current: string | null = null;
  private lastT: number | null = null;
  private lastSeen = -Infinity;
  private blockedUntil = 0;
  private targets: Target[] = [];
  /** зоны «думаю»: пока взгляд там, ничего не копится (например, доска) */
  private idle: Rect[] = [];
  private idleSince: number | null = null;
  private pendingId: string | null | undefined = undefined;
  private pendingSince = 0;
  /** цель, которую нужно «перевзвести» (уйти и вернуться) */
  private armBlocked: string | null = null;
  private armCheck = false;
  /** где был взгляд в момент последнего выбора */
  private firePoint: { x: number; y: number } | null = null;
  /** где была выбранная цель: пока взгляд не ушёл оттуда, цели на этом месте не копятся */
  private fireRect: Rect | null = null;
  /** медленно сглаженная точка взгляда (~0,3 с): по ней видно, куда игрок действительно смотрит, без шума */
  private slow: { x: number; y: number } | null = null;
  private armZone: Rect | null = null;
  private awayMs = 0;
  private visibleSince = 0;
  private lostLong = false;
  private _state: DwellState = 'ready';

  /** Что сейчас происходит — для подсказки на экране. */
  get state(): DwellState {
    return this._state;
  }

  constructor(public opts: DwellOptions = { ...DEFAULT_DWELL }) {}

  setTargets(targets: Target[]) {
    const ids = new Set(targets.map((t) => t.id));
    for (const k of [...this.acc.keys()]) if (!ids.has(k)) this.acc.delete(k);
    for (const k of [...this.feats.keys()]) if (!ids.has(k)) this.feats.delete(k);
    if (this.current && !ids.has(this.current)) this.current = null;
    this.targets = targets;
  }

  /** Зоны, где игрок просто смотрит и думает: взгляд там сбрасывает накопленное и ничего не выбирает. */
  setIdle(rects: Rect[]) {
    this.idle = rects;
  }

  /** Сбросить всё накопленное (например, при смене экрана). */
  reset(tMs: number, refractory = true) {
    this.acc.clear();
    this.feats.clear();
    this.current = null;
    if (refractory) this.blockedUntil = tMs + this.opts.refractoryMs;
    this.armBlocked = null;
    this.armCheck = !!this.opts.rearm;
    this.awayMs = 0;
  }

  /** Прогресс цели 0..1 для отрисовки кольца. */
  progress(id: string): number {
    return Math.min(1, (this.acc.get(id) ?? 0) / this.opts.dwellMs);
  }

  /**
   * Можно ли сейчас выбрать эту цель другим способом (морганием): те же условия, что и для удержания —
   * не идёт пауза после шага, глаза видны устойчиво, цель выделена и не ждёт перевзвода.
   */
  canSelect(id: string | null): boolean {
    return !!id && this._state === 'ready' && id === this.current && id !== this.armBlocked;
  }

  get focused(): string | null {
    return this.current;
  }

  /**
   * Один кадр. point — сглаженная точка взгляда или null, если глаз не видно.
   * Возвращает выбранную цель, когда удержание набрано.
   */
  update(tMs: number, point: { x: number; y: number } | null, features?: number[] | null): DwellFire | null {
    let dt = this.lastT === null ? 0 : Math.min(tMs - this.lastT, 200);
    this.lastT = tMs;
    if (!point) {
      // глаза пропали: ничего не копим; после короткой паузы всё накопленное сбрасывается
      if (tMs - this.lastSeen > this.opts.graceMs) {
        if (this.opts.settleMs) {
          if (!this.lostLong) {
            this.acc.clear();
            this.feats.clear();
          }
          this.lostLong = true;
          this.slow = null;
        } else this.decayAll(dt, null);
        this._state = 'lost';
      }
      this.current = null;
      return null;
    }
    // кадров не было дольше допустимого (вкладка спала, камера зависла): это та же потеря глаз —
    // первый вернувшийся кадр не может завершить старое удержание
    if (!this.lostLong && Number.isFinite(this.lastSeen) && tMs - this.lastSeen > this.opts.graceMs) {
      this.acc.clear();
      this.feats.clear();
      this.slow = null;
      this.current = null;
      this.pendingId = undefined;
      dt = 0;
      if (this.opts.settleMs) this.lostLong = true;
    }
    if (this.lostLong) {
      this.lostLong = false;
      this.visibleSince = tMs;
    }
    this.lastSeen = tMs;
    const k = this.slow ? 1 - Math.exp(-dt / 300) : 1;
    this.slow = this.slow ? { x: this.slow.x + (point.x - this.slow.x) * k, y: this.slow.y + (point.y - this.slow.y) * k } : { ...point };
    const sp = this.slow;
    // взгляд на доске важнее притяжения к соседней плитке: у края доски плитка не «перетягивает» взгляд
    const inIdle = this.idle.some((r) => distToRect(point.x, point.y, r) === 0);
    const raw = inIdle ? null : pickTarget(this.targets, point.x, point.y, this.opts.snapPx, this.current);
    if (!inIdle) this.idleSince = null;
    else this.idleSince ??= tMs;
    // игрок изучает доску (взгляд там дольше 0,6 с, а не случайный скачок): выбор не идёт, накопленное сбрасывается
    if (inIdle && tMs - this.idleSince! >= 600) {
      this.acc.clear();
      this.feats.clear();
      this.current = null;
      this.pendingId = undefined;
      this._state = 'thinking';
      return null;
    }
    if (tMs < this.blockedUntil) {
      this.current = raw;
      this._state = 'resting';
      return null;
    }
    if (this.opts.settleMs && tMs - this.visibleSince < this.opts.settleMs) {
      // глаза только что вернулись: сначала спокойно осмотреться
      this.current = raw;
      this._state = 'settling';
      return null;
    }
    this._state = 'ready';
    // перевзвод: цель под взглядом в момент смены шага заблокирована, пока взгляд с неё не уйдёт
    // блокируется только если взгляд так и остался там, где был при выборе
    if (this.armCheck) {
      // взгляд всё ещё там, где только что был выбор? Тогда новые цели на этом месте ждут,
      // пока взгляд уйдёт оттуда. Зона — прямоугольник выбранной цели, а не точка: так шум взгляда не обходит защиту
      this.armCheck = false;
      // зона — круг вокруг точки выбора радиусом до 120 px (меньше для мелких целей), в виде квадрата
      const fp = this.firePoint, fr = this.fireRect;
      const r = fr ? Math.max(50, Math.min(120, 0.35 * Math.min(fr.w, fr.h))) : 0;
      const z = fp && fr ? { x: fp.x - r, y: fp.y - r, w: 2 * r, h: 2 * r } : null;
      this.armZone = z && distToRect(sp.x, sp.y, z) === 0 ? z : null;
      this.awayMs = 0;
    }
    if (this.armZone) {
      // сколько взгляд пробыл вне зоны; короткие возвраты из-за шума лишь немного убавляют
      const away = distToRect(sp.x, sp.y, this.armZone) > 0;
      this.awayMs = Math.max(0, this.awayMs + (away ? dt : -dt / 2));
      if (this.awayMs >= 300) this.armZone = null;
    }
    const zone = this.armZone;
    const zoneRect = (id: string | null) => (id && zone ? this.targets.find((t) => t.id === id)?.rect ?? null : null);
    const zr = zoneRect(raw);
    this.armBlocked = zr && this.fireRect && overlaps(zr, this.fireRect) ? raw : null;
    const sw = this.opts.switchMs ?? 0;
    if (raw !== this.current) {
      if (this.pendingId !== raw) {
        this.pendingId = raw;
        this.pendingSince = tMs;
      }
      if (tMs - this.pendingSince >= sw) {
        this.current = raw;
        this.pendingId = undefined;
      }
    } else this.pendingId = undefined;
    // кольцо растёт, только пока взгляд действительно на выделенной цели; скачок к соседу его не сбрасывает
    const id = raw === this.current && raw !== this.armBlocked ? this.current : null;
    this.decayAll(dt, this.current);
    if (!id) return null;
    const v = (this.acc.get(id) ?? 0) + dt;
    this.acc.set(id, v);
    if (features) {
      const list = this.feats.get(id) ?? [];
      list.push(features);
      if (list.length > 60) list.shift();
      this.feats.set(id, list);
    }
    if (v >= this.opts.dwellMs) {
      const t = this.targets.find((x) => x.id === id)!;
      const fire: DwellFire = { id, center: center(t.rect), rect: { ...t.rect }, features: this.feats.get(id) ?? [] };
      this.firePoint = { ...sp };
      this.fireRect = { ...t.rect };
      this.reset(tMs, true);
      return fire;
    }
    return null;
  }

  private decayAll(dt: number, except: string | null) {
    for (const [k, v] of this.acc) {
      if (k === except) continue;
      const nv = v - dt;
      if (nv <= 0) {
        this.acc.delete(k);
        this.feats.delete(k);
      } else this.acc.set(k, nv);
    }
  }
}
