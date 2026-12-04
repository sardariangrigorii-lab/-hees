// Признаки хода для персонажей и «естественности» хода (ТЗ, раздел 5).
// Считаются по позиции быстро, без поиска. cpLoss приходит от Stockfish.
import { Chess, type Move, type Square } from 'chess.js';
import type { Feature } from './personas';

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const fileOf = (s: string) => s.charCodeAt(0) - 97;
const rankOf = (s: string) => Number(s[1]) - 1;

export function kingSquare(c: Chess, color: 'w' | 'b'): string {
  for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  return 'e1';
}

/** Сколько материала теряется, если соперник возьмёт фигуру на поле (грубая оценка без поиска). */
export function hangingValue(after: Chess, sq: string, ownColor: 'w' | 'b'): number {
  const piece = after.get(sq as Square);
  if (!piece || piece.color !== ownColor || piece.type === 'k') return 0;
  const opp = ownColor === 'w' ? 'b' : 'w';
  const attackers = after.attackers(sq as Square, opp);
  if (attackers.length === 0) return 0;
  const defenders = after.attackers(sq as Square, ownColor);
  const minAtt = Math.min(...attackers.map((a) => VALUE[after.get(a)!.type] || 99));
  const v = VALUE[piece.type];
  if (defenders.length === 0) return v;
  return Math.max(0, v - minAtt);
}

export interface MoveFacts {
  features: Record<Feature, number>;
  /** Отступление (ход назад) — слабые игроки их часто не видят. */
  backward: boolean;
  /** Взятие на поле, куда только что ходил соперник. */
  recapture: boolean;
  /** После хода своя фигура «висит» по наивному счёту (ценность ≥ 1). */
  enPrise: number;
}

export function moveFacts(before: Chess, m: Move, cpLoss: number, sacTolerance: number, lastMoveTo?: string): MoveFacts {
  const color = m.color;
  const opp = color === 'w' ? 'b' : 'w';
  const after = new Chess(m.after);
  const enemyKing = kingSquare(before, opp);
  const ply = before.history().length || (before.moveNumber() - 1) * 2 + (color === 'b' ? 1 : 0);
  const fullMove = before.moveNumber();

  const capture = m.captured ? 1 : 0;
  const check = /[+#]/.test(m.san) ? 1 : 0;
  const dist = Math.max(Math.abs(fileOf(m.to) - fileOf(enemyKing)), Math.abs(rankOf(m.to) - rankOf(enemyKing)));
  const kingZone = dist <= 2 && m.piece !== 'k' ? 1 : 0;
  const enPrise = hangingValue(after, m.to, color) - (m.captured ? VALUE[m.captured] : 0);
  const trade = m.captured && VALUE[m.captured] === VALUE[m.piece] && after.attackers(m.to as Square, opp).length > 0 ? 1 : 0;
  const sacrifice = enPrise >= 2 && cpLoss <= sacTolerance ? 1 : 0;
  // Приманка: фигура выглядит незащищённой, но взять её плохо (Stockfish не видит потери).
  const trap = enPrise >= 1 && cpLoss <= 50 ? 1 : 0;
  const forward = color === 'w' ? rankOf(m.to) > rankOf(m.from) : rankOf(m.to) < rankOf(m.from);
  const pawnStorm = m.piece === 'p' && forward && Math.abs(fileOf(m.to) - fileOf(enemyKing)) <= 1 && ply > 10 ? 1 : 0;
  const homeRank = color === 'w' ? '1' : '8';
  const develop = (m.piece === 'n' || m.piece === 'b') && m.from[1] === homeRank && fullMove <= 12 ? 1 : 0;
  const castle = /[kq]/.test(m.flags) ? 1 : 0;
  const quiet = !capture && !check ? 1 : 0;
  const simplify = capture && trade && cpLoss <= 30 ? 1 : 0;
  const backward = m.piece !== 'p' && (color === 'w' ? rankOf(m.to) < rankOf(m.from) : rankOf(m.to) > rankOf(m.from));

  return {
    features: {
      check, capture, king_zone: kingZone, trade, sacrifice, pawn_storm: pawnStorm,
      develop, castle, quiet, trap, simplify,
    },
    backward,
    recapture: !!m.captured && m.to === lastMoveTo,
    enPrise: Math.max(0, enPrise),
  };
}

/** Фаза: эндшпиль, если у каждой стороны не больше 13 очков фигур (без пешек и короля). */
export function isEndgame(c: Chess): boolean {
  let w = 0;
  let b = 0;
  for (const row of c.board()) for (const p of row) {
    if (!p || p.type === 'p' || p.type === 'k') continue;
    if (p.color === 'w') w += VALUE[p.type];
    else b += VALUE[p.type];
  }
  return w <= 13 && b <= 13;
}
