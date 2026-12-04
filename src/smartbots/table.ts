// Калибровка стола (смарт-доска с угловыми метками). Пишет её страница академии
// public/academy/calibration/ — здесь только чтение той же записи localStorage.
const KEY = 'chess-table-calibration-v1';

export interface TableCalibration { savedAt: string }

export function loadTableCalibration(): TableCalibration | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return c && c.v === 1 && Array.isArray(c.corners) && c.corners.length === 4 ? c : null;
  } catch {
    return null;
  }
}

/** Ссылка на калибровку, после которой страница вернёт игрока сюда. */
export function calibrationUrl(): string {
  return `../academy/calibration/?return=${encodeURIComponent(location.pathname)}`;
}

export function calibrationWhen(c: TableCalibration): string {
  try {
    return new Date(c.savedAt).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  } catch {
    return c.savedAt;
  }
}
