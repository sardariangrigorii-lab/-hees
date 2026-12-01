// Превращает точки лица MediaPipe в числовой вектор, по которому строится карта взгляда.
// Всё здесь — чистые функции без браузера, их проверяют модульные тесты.

export interface Landmark {
  x: number; // 0..1 по ширине кадра
  y: number; // 0..1 по высоте кадра
  z?: number;
}

export interface FaceFrame {
  landmarks: Landmark[];
  /** 4×4 матрица положения головы (по столбцам), если MediaPipe её вернул */
  matrix?: ArrayLike<number>;
  blinkLeft?: number;
  blinkRight?: number;
  width: number;
  height: number;
}

/** Номера точек сетки лица MediaPipe (478 точек с радужками). */
export const LM = {
  // Глаз слева на изображении (правый глаз человека)
  imgLeftEye: { left: 33, right: 133, upper: 159, lower: 145, iris: 468 },
  // Глаз справа на изображении (левый глаз человека)
  imgRightEye: { left: 362, right: 263, upper: 386, lower: 374, iris: 473 },
  noseTip: 1,
};

export interface EyeMeasure {
  /** смещение радужки вдоль линии уголков, в долях ширины глаза */
  ix: number;
  /** смещение радужки поперёк линии уголков (вниз — плюс) */
  iy: number;
  /** раскрытие века в долях ширины глаза */
  open: number;
  /** ширина глаза в пикселях кадра */
  width: number;
}

type P = { x: number; y: number };

function px(l: Landmark, w: number, h: number): P {
  return { x: l.x * w, y: l.y * h };
}

export function measureEye(
  lm: Landmark[],
  idx: { left: number; right: number; upper: number; lower: number; iris: number },
  w: number,
  h: number,
): EyeMeasure | null {
  const a = lm[idx.left], b = lm[idx.right], up = lm[idx.upper], lo = lm[idx.lower], ir = lm[idx.iris];
  if (!a || !b || !up || !lo || !ir) return null;
  const A = px(a, w, h), B = px(b, w, h), U = px(up, w, h), L = px(lo, w, h), I = px(ir, w, h);
  const dx = B.x - A.x, dy = B.y - A.y;
  const width = Math.hypot(dx, dy);
  if (width < 1e-6) return null;
  const ux = dx / width, uy = dy / width; // вдоль глаза, слева направо на изображении
  const vx = -uy, vy = ux; // перпендикуляр, вниз на изображении
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
  const rx = I.x - mx, ry = I.y - my;
  const ix = (rx * ux + ry * uy) / width;
  const iy = (rx * vx + ry * vy) / width;
  const open = ((L.x - U.x) * vx + (L.y - U.y) * vy) / width;
  return { ix, iy, open, width };
}

export const FEATURE_NAMES = [
  'ixL', 'iyL', 'ixR', 'iyR', 'openL', 'openR',
  'ix2', 'iy2', 'ixiy',
  'headX', 'headY', 'faceX', 'faceY', 'faceScale',
] as const;
export const FEATURE_DIM = FEATURE_NAMES.length;

export type FrameStatus = 'ok' | 'noface' | 'blink';

export interface FeatureResult {
  status: FrameStatus;
  features: number[] | null;
}

export const BLINK_THRESHOLD = 0.6;

export function extractFeatures(f: FaceFrame): FeatureResult {
  const lm = f.landmarks;
  if (!lm || lm.length < 478) return { status: 'noface', features: null };
  const L = measureEye(lm, LM.imgLeftEye, f.width, f.height);
  const R = measureEye(lm, LM.imgRightEye, f.width, f.height);
  if (!L || !R) return { status: 'noface', features: null };
  // Моргание: оба признака сразу. Взгляд вниз прикрывает веки и поднимает оценку «моргания»,
  // поэтому одной оценки MediaPipe мало — нужно ещё и почти сомкнутое веко.
  const blinkScore = Math.max(f.blinkLeft ?? 0, f.blinkRight ?? 0);
  const minOpen = Math.min(L.open, R.open);
  if ((blinkScore > BLINK_THRESHOLD && minOpen < 0.14) || minOpen < 0.04) return { status: 'blink', features: null };

  const ix = (L.ix + R.ix) / 2;
  const iy = (L.iy + R.iy) / 2;

  let headX = 0, headY = 0;
  if (f.matrix && f.matrix.length >= 16) {
    // третий столбец матрицы поворота — куда направлено лицо
    headX = f.matrix[8];
    headY = f.matrix[9];
  } else {
    // запасной вариант: положение кончика носа относительно середины глаз
    const n = lm[LM.noseTip];
    const ex = (lm[LM.imgLeftEye.left].x + lm[LM.imgRightEye.right].x) / 2;
    const ey = (lm[LM.imgLeftEye.left].y + lm[LM.imgRightEye.right].y) / 2;
    const eyeSpan = Math.abs(lm[LM.imgRightEye.right].x - lm[LM.imgLeftEye.left].x) || 1;
    headX = (n.x - ex) / eyeSpan;
    headY = (n.y - ey) / eyeSpan;
  }

  const a = lm[LM.imgLeftEye.left], b = lm[LM.imgRightEye.right];
  const faceX = (a.x + b.x) / 2;
  const faceY = (a.y + b.y) / 2;
  const faceScale = Math.hypot((b.x - a.x) * f.width, (b.y - a.y) * f.height) / f.width;

  return {
    status: 'ok',
    features: [
      L.ix, L.iy, R.ix, R.iy, L.open, R.open,
      ix * ix, iy * iy, ix * iy,
      headX, headY, faceX, faceY, faceScale,
    ],
  };
}
