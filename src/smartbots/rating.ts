// Рейтинг игрока (ТЗ 7.1): Glicko-2, одна партия = один период.
export interface Rating {
  r: number;
  rd: number;
  vol: number;
}

export const START_RATING: Rating = { r: 700, rd: 350, vol: 0.06 };
const SCALE = 173.7178;
const TAU = 0.5;

export function glicko2(player: Rating, oppR: number, oppRd: number, score: 0 | 0.5 | 1): Rating {
  const mu = (player.r - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const muJ = (oppR - 1500) / SCALE;
  const phiJ = oppRd / SCALE;
  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const E = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / (g * g * E * (1 - E));
  const delta = v * g * (score - E);
  // новая волатильность (метод Illinois)
  const a = Math.log(player.vol * player.vol);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 60 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else fA /= 2;
    B = C;
    fB = fC;
  }
  const vol = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * g * (score - E);
  return { r: muNew * SCALE + 1500, rd: Math.max(40, phiNew * SCALE), vol };
}

/** Оценка силы по качеству ходов: средняя потеря → примерный рейтинг (грубая шкала до Maia). */
export function eloFromAvgLoss(avgLossCp: number): number {
  // ~ 2400 при 20 сп, ~1500 при 60 сп, ~800 при 140 сп, ~400 при 250 сп
  const pts: [number, number][] = [[20, 2400], [40, 1900], [60, 1500], [90, 1150], [140, 800], [250, 400]];
  if (avgLossCp <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [l0, e0] = pts[i];
    const [l1, e1] = pts[i + 1];
    if (avgLossCp <= l1) return e0 + ((avgLossCp - l0) / (l1 - l0)) * (e1 - e0);
  }
  return 300;
}

/** Итог по партии: Glicko + поправка по качеству ходов (вес 0.5 в первые 5 партий, потом 0.2). */
export function updateRating(prev: Rating, gamesPlayed: number, oppElo: number, score: 0 | 0.5 | 1, avgLossCp: number | null): Rating {
  const g = glicko2(prev, oppElo, 50, score);
  if (avgLossCp === null) return g;
  const w = gamesPlayed < 5 ? 0.5 : 0.2;
  const quality = eloFromAvgLoss(avgLossCp);
  let r = g.r + w * (quality - g.r);
  // В интерфейсе рейтинг за одну партию не падает больше чем на 25 (ТЗ 7.4)
  r = Math.max(prev.r - 25, r);
  return { ...g, r };
}
