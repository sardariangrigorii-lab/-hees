// Зеркало (ТЗ 5): веса персонажа из частот признаков в ходах самого игрока.
import type { Feature } from './personas';

/** Примерные частоты признаков у людей (база для сравнения; уточняется на данных Lichess). */
export const BASE_FREQ: Record<Feature, number> = {
  check: 0.07, capture: 0.2, king_zone: 0.15, trade: 0.08, sacrifice: 0.01, pawn_storm: 0.03,
  develop: 0.1, castle: 0.02, quiet: 0.7, trap: 0.02, simplify: 0.05,
};

export interface StyleStats {
  moves: number;
  counts: Partial<Record<Feature, number>>;
}

export function mirrorWeights(s: StyleStats): Partial<Record<Feature, number>> {
  const w: Partial<Record<Feature, number>> = {};
  if (s.moves < 30) return w; // мало данных — играем нейтрально
  for (const f of Object.keys(BASE_FREQ) as Feature[]) {
    const freq = ((s.counts[f] ?? 0) + 1) / (s.moves + 2);
    const v = Math.log(freq / BASE_FREQ[f]);
    w[f] = Math.max(-1, Math.min(1, Math.round(v * 100) / 100));
  }
  return w;
}

/** Дебютная книга Зеркала: первые 8 полуходов партий игрока. */
export function mirrorBook(games: { moves: string[]; fromStart: boolean }[]): string[] {
  return games.filter((g) => g.fromStart && g.moves.length >= 4).map((g) => g.moves.slice(0, 8).join(' '));
}
