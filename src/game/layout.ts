// Геометрия экрана с плитками и автоматический выбор размера плиток по точности взгляда.

import type { TileSize } from '../profile';

export interface TilesGeometry {
  pad: number;
  /** сторона доски */
  S: number;
  boardX: number;
  boardY: number;
  sideX: number;
  sideY: number;
  sideW: number;
  sideH: number;
}

export const STATUS_H = 120;
export const GAP = 16;

/**
 * boardFrac — доля ширины экрана под доску. В крупном режиме доска большая, пока по ней
 * выбирают четверть, и маленькая, когда выбор идёт плитками (плитки тогда крупнее).
 */
export function tilesGeometry(vw: number, vh: number, side: 'left' | 'right' = 'right', boardFrac = 0.44): TilesGeometry {
  const pad = 16;
  if (vh > vw) {
    // книжная ориентация (телефон, планшет): доска сверху, плитки на всю ширину под ней
    const S = Math.floor(Math.min(vw - 2 * pad, (vh - 2 * pad) * 0.42 * (boardFrac / 0.44)) / 8) * 8;
    const sideY = pad + S + 16;
    return { pad, S, boardX: Math.round((vw - S) / 2), boardY: pad, sideX: pad, sideY, sideW: vw - 2 * pad, sideH: vh - sideY - pad };
  }
  const S = Math.floor(Math.min(vh - 2 * pad, vw * boardFrac) / 8) * 8;
  const sideW = vw - S - 24 - 2 * pad;
  const boardX = side === 'right' ? pad : vw - pad - S;
  const sideX = side === 'right' ? pad + S + 24 : pad;
  return { pad, S, boardX, boardY: Math.round((vh - S) / 2), sideX, sideY: pad, sideW, sideH: vh - 2 * pad };
}

/** Размер одной плитки с вариантами (ширина, высота) при данном числе плиток на экране. */
export function tileBox(g: TilesGeometry, size: TileSize): { w: number; h: number } {
  // сетка занимает 3/4 высоты под строкой состояния, ряд управления — 1/4
  const gridH = ((g.sideH - STATUS_H - 2 * GAP) * 3) / 4;
  const cols = size === 1 ? 1 : 2;
  const rows = size === 6 ? 3 : size === 4 ? 2 : 1;
  return { w: (g.sideW - (cols - 1) * GAP) / cols, h: (gridH - (rows - 1) * GAP) / rows };
}

/**
 * Самые мелкие плитки, в которые ещё уверенно попадает взгляд:
 * 80% ошибок должны быть меньше 45% меньшей стороны плитки (тогда точка почти всегда внутри своей плитки).
 */
export function chooseTileSize(errP80: number, g: TilesGeometry): TileSize {
  for (const size of [6, 4] as TileSize[]) {
    const b = tileBox(g, size);
    if (errP80 <= 0.45 * Math.min(b.w, b.h)) return size;
  }
  return 1;
}

/** Следующий размер покрупнее (для подсказки при усталости); null — крупнее некуда. */
export function biggerSize(size: TileSize): TileSize | null {
  return size === 6 ? 4 : size === 4 ? 1 : null;
}

/** Поворот головы меньше ~5° (синус угла 0,09) считаем неподвижной головой. */
export const HEAD_RANGE_MIN = 0.09;
export function headCanMove(range: number): boolean {
  return range >= HEAD_RANGE_MIN;
}

/** Geometry shared by direct board selection and its accuracy test. The square size
 * always divides evenly into eight cells so drawing and hit-testing use the same origin. */
export function directGeometry(vw: number, vh: number) {
  const pad = Math.min(vw, vh) < 500 ? 12 : 16;
  const gap = Math.min(vw, vh) < 500 ? 12 : 24;
  const square = (limit: number) => Math.max(8, Math.floor(limit / 8) * 8);
  if (vh >= vw) {
    // Keep room for promotion/confirmation and a status line even on short phones.
    const S = square(Math.min(vw - 2 * pad, (vh - 2 * pad - gap) * 0.53));
    const panelY = pad + S + gap;
    return { S, cell: S / 8, boardX: Math.round((vw - S) / 2), boardY: pad,
      panelX: pad, panelY, panelW: vw - 2 * pad, panelH: vh - panelY - pad, vh };
  }
  const panelW = Math.round(Math.min(440, Math.max(Math.min(208, vw * 0.35), vw * 0.30)));
  const S = square(Math.min(vh - 2 * pad, vw - panelW - gap - 2 * pad));
  const boardX = Math.round((vw - S - gap - panelW) / 2);
  const boardY = Math.round((vh - S) / 2);
  return { S, cell: S / 8, boardX, boardY, panelX: boardX + S + gap,
    panelY: boardY, panelW, panelH: S, vh };
}
