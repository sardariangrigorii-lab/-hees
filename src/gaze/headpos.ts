// Где голова относительно места, где она была при настройке, и хватает ли света.
// Чистые функции: их проверяют модульные тесты.

/** Положение лица в кадре: середина глаз (доли кадра) и размер (ширина глаз / ширина кадра). */
export interface HeadRef { x: number; y: number; s: number }

/** номера признаков в векторе features.ts: faceX, faceY, faceScale */
const FX = 11, FY = 12, FS = 13;

const median = (a: number[]) => { const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)]; };

/** Опорное положение головы — медиана по кадрам настройки. */
export function headRefFrom(features: number[][]): HeadRef | null {
  const f = features.filter((v) => v && v.length > FS && v[FS] > 0);
  if (f.length < 20) return null;
  return { x: median(f.map((v) => v[FX])), y: median(f.map((v) => v[FY])), s: median(f.map((v) => v[FS])) };
}

export type HeadHint = '→' | '←' | '↑' | '↓' | 'ближе' | 'дальше';

/**
 * Насколько голова ушла от места настройки. Камера смотрит на человека, кадр не зеркальный:
 * лицо уехало вправо в кадре — человек сдвинулся влево от себя, ему нужно вправо (→).
 */
export function headOffset(f: number[], ref: HeadRef, lim = { xy: 0.12, s: 0.25 }): { ok: boolean; hint: HeadHint | null; dx: number; dy: number; ds: number } {
  const dx = f[FX] - ref.x, dy = f[FY] - ref.y, ds = f[FS] / ref.s - 1;
  const over = [
    { v: Math.abs(dx) / lim.xy, hint: (dx > 0 ? '→' : '←') as HeadHint },
    { v: Math.abs(dy) / lim.xy, hint: (dy > 0 ? '↑' : '↓') as HeadHint },
    { v: Math.abs(ds) / lim.s, hint: (ds < 0 ? 'ближе' : 'дальше') as HeadHint },
  ].sort((a, b) => b.v - a.v)[0];
  return { ok: over.v <= 1, hint: over.v > 1 ? over.hint : null, dx, dy, ds };
}

/** Текст подсказки «Верните голову». */
export function headHintText(h: HeadHint): string {
  if (h === 'ближе') return 'Сядьте чуть ближе к экрану';
  if (h === 'дальше') return 'Отодвиньтесь чуть дальше от экрана';
  return `Верните голову ${h === '→' ? 'чуть вправо' : h === '←' ? 'чуть влево' : h === '↑' ? 'чуть выше' : 'чуть ниже'}`;
}

/**
 * Условия перед игрой: средняя яркость кадра и лица (0..255), размер лица.
 * Возвращает понятное предупреждение или null.
 */
export function roomCheck(m: { frame: number; face: number | null; scale: number | null }): string | null {
  if (m.frame < 45) return 'В комнате темно — включите свет перед собой.';
  if (m.face !== null && m.frame - m.face > 45) return 'Свет сзади — лицо в тени. Повернитесь к свету или включите лампу спереди.';
  if (m.scale !== null && m.scale < 0.07) return 'Лицо далеко от камеры — сядьте ближе (50–70 см).';
  if (m.scale !== null && m.scale > 0.3) return 'Лицо слишком близко — отодвиньтесь (50–70 см).';
  return null;
}
