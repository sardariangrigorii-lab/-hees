// Лестница из 20 уровней (ТЗ, раздел 4). Числа — стартовые, уточняются калибровкой.
// В прототипе вместо Maia работает «временная модель человека» на Stockfish (см. policy.ts),
// поэтому глубина счёта и «температура» выводятся из Elo уровня.

export type League = 'sandbox' | 'club' | 'tournament' | 'master' | 'legends';
export type Brain = 'human' | 'human+sf' | 'sf-elo' | 'sf-max';

export interface Level {
  id: number;
  league: League;
  targetElo: number;
  brain: Brain;
  /** Множитель «температуры» выбора хода (T из ТЗ). */
  temperature: number;
  topP: number;
  /** Предохранитель: максимальная потеря относительно лучшего хода, сантипешки. null — нет. */
  guardCp: number | null;
  /** Доля «случайных, но естественных» ходов (только уровни 1–2). */
  randomMoveRate: number;
  /** Доля ходов, где берём лучший ход Stockfish среди правдоподобных (α). */
  sfBlend: number;
  thinkSec: [number, number];
}

const L = (
  id: number, league: League, targetElo: number, brain: Brain, temperature: number, topP: number,
  guardCp: number | null, randomMoveRate: number, sfBlend: number, thinkSec: [number, number],
): Level => ({ id, league, targetElo, brain, temperature, topP, guardCp, randomMoveRate, sfBlend, thinkSec });

export const LEVELS: Level[] = [
  L(1, 'sandbox', 250, 'human', 1.6, 1.0, null, 0.25, 0, [2, 5]),
  L(2, 'sandbox', 400, 'human', 1.4, 1.0, null, 0.15, 0, [2, 5]),
  L(3, 'sandbox', 550, 'human', 1.2, 0.98, null, 0.05, 0, [2, 6]),
  L(4, 'sandbox', 700, 'human', 1.1, 0.97, 900, 0, 0, [2, 6]),
  L(5, 'club', 850, 'human', 1.0, 0.95, 700, 0, 0, [3, 8]),
  L(6, 'club', 1000, 'human', 1.0, 0.95, 600, 0, 0, [3, 8]),
  L(7, 'club', 1150, 'human', 1.0, 0.93, 500, 0, 0, [3, 9]),
  L(8, 'club', 1300, 'human', 0.95, 0.92, 450, 0, 0, [3, 10]),
  L(9, 'tournament', 1450, 'human', 0.9, 0.9, 400, 0, 0, [3, 12]),
  L(10, 'tournament', 1600, 'human', 0.9, 0.9, 350, 0, 0, [3, 12]),
  L(11, 'tournament', 1750, 'human', 0.85, 0.88, 300, 0, 0, [3, 14]),
  L(12, 'tournament', 1900, 'human', 0.8, 0.85, 250, 0, 0, [3, 15]),
  L(13, 'master', 2050, 'human', 0.75, 0.85, 200, 0, 0, [4, 16]),
  L(14, 'master', 2200, 'human', 0.7, 0.8, 150, 0, 0, [4, 18]),
  L(15, 'master', 2350, 'human+sf', 0.6, 0.8, 120, 0, 0.25, [4, 18]),
  L(16, 'master', 2500, 'human+sf', 0.5, 0.75, 90, 0, 0.45, [4, 20]),
  L(17, 'legends', 2650, 'sf-elo', 1, 1, null, 0, 0, [4, 20]),
  L(18, 'legends', 2850, 'sf-elo', 1, 1, null, 0, 0, [4, 20]),
  L(19, 'legends', 3050, 'sf-elo', 1, 1, null, 0, 0, [3, 15]),
  L(20, 'legends', 3400, 'sf-max', 1, 1, null, 0, 0, [1, 5]),
];

export const LEAGUE_NAMES: Record<League, string> = {
  sandbox: 'Песочница',
  club: 'Клуб',
  tournament: 'Турнир',
  master: 'Мастер',
  legends: 'Легенды',
};

export function levelById(id: number): Level {
  const l = LEVELS.find((x) => x.id === id);
  if (!l) throw new Error(`Нет уровня ${id}`);
  return l;
}

/** Ближайший уровень по Elo (рекомендация всегда — один из 20 уровней). */
export function nearestLevel(elo: number): Level {
  let best = LEVELS[0];
  for (const l of LEVELS.slice(0, 19)) if (Math.abs(l.targetElo - elo) < Math.abs(best.targetElo - elo)) best = l;
  return best;
}

/** Параметры «временной модели человека» для заданной силы (заменяются на Maia-3). */
export function humanParams(elo: number): { depth: number; multiPv: number; tauCp: number } {
  const depth = elo < 600 ? 2 : elo < 900 ? 3 : elo < 1200 ? 4 : elo < 1500 ? 6 : elo < 1800 ? 8 : elo < 2100 ? 10 : 12;
  const multiPv = elo <= 1200 ? 12 : elo <= 1800 ? 10 : 8;
  // Чем слабее игрок, тем меньше он различает ходы по силе.
  const pts: [number, number][] = [[250, 220], [700, 120], [1200, 70], [1600, 45], [2000, 28], [2500, 14]];
  let tauCp = pts[pts.length - 1][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [e0, t0] = pts[i];
    const [e1, t1] = pts[i + 1];
    if (elo <= e0) { tauCp = t0; break; }
    if (elo <= e1) { tauCp = t0 + ((elo - e0) / (e1 - e0)) * (t1 - t0); break; }
  }
  return { depth, multiPv, tauCp };
}

/** Метка соперника относительно игрока (ТЗ 13.5). */
export function relativeTag(botElo: number, playerElo: number): string {
  const d = botElo - playerElo;
  if (d < -100) return 'Разминка';
  if (d <= 100) return 'Ваш уровень';
  if (d <= 300) return 'Вызов';
  return 'Очень сложно';
}
