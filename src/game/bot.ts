// Простой бот: перебор с альфа-бета отсечением, оценка по материалу и положению фигур.
// Уровень 1 — глубина 1 и случайность, 2 — глубина 2, 3 — глубина 3.

import { Chess, type Move } from 'chess.js';

const VALUE: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Таблицы положения для белых (a8..h8 первая строка), для чёрных зеркалятся.
const PST: Record<string, number[]> = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
};

const MATE = 100000;

/** Оценка позиции с точки зрения белых. */
export function evaluate(game: Chess): number {
  let s = 0;
  const board = game.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      const idx = p.color === 'w' ? r * 8 + f : (7 - r) * 8 + f;
      const v = VALUE[p.type] + PST[p.type][idx];
      s += p.color === 'w' ? v : -v;
    }
  }
  return s;
}

function orderMoves(moves: Move[]): Move[] {
  const score = (m: Move) =>
    (m.captured ? 10 * VALUE[m.captured] - VALUE[m.piece] : 0) + (m.promotion ? 800 : 0) + (m.san.includes('+') ? 50 : 0);
  return moves.sort((a, b) => score(b) - score(a));
}

class Timeout extends Error {}

interface Search {
  nodes: number;
  deadline: number;
}

function tick(s: Search) {
  if (++s.nodes % 512 === 0 && performance.now() > s.deadline) throw new Timeout();
}

function negamax(game: Chess, depth: number, alpha: number, beta: number, ply: number, s: Search): number {
  tick(s);
  const moves = game.moves({ verbose: true });
  if (moves.length === 0) return game.inCheck() ? -MATE + ply : 0;
  // ничьи по правилам — ноль: выигрывающий бот не повторяет позицию и не тянет 50 ходов
  if (ply > 0 && (game.isThreefoldRepetition() || game.isDrawByFiftyMoves() || game.isInsufficientMaterial())) return 0;
  if (depth === 0) return quiesce(game, alpha, beta, 3, s);
  let best = -Infinity;
  for (const m of orderMoves(moves)) {
    game.move(m);
    const v = -negamax(game, depth - 1, -beta, -alpha, ply + 1, s);
    game.undo();
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

function quiesce(game: Chess, alpha: number, beta: number, left: number, s: Search): number {
  tick(s);
  const stand = (game.turn() === 'w' ? 1 : -1) * evaluate(game);
  if (stand >= beta || left === 0) return stand;
  if (stand > alpha) alpha = stand;
  const caps = orderMoves(game.moves({ verbose: true }).filter((m) => m.captured || m.promotion));
  for (const m of caps) {
    game.move(m);
    const v = -quiesce(game, -beta, -alpha, left - 1, s);
    game.undo();
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

export interface BotMove {
  from: string;
  to: string;
  promotion?: string;
  san: string;
}

/** Оценка всех ходов на заданную глубину. Лучшие ходы — точно, остальные — верхней границей. */
function scoreRoot(game: Chess, moves: Move[], depth: number, margin: number, s: Search) {
  const scored: { m: Move; v: number }[] = [];
  let alpha = -Infinity;
  for (const m of moves) {
    game.move(m);
    try {
      const v = -negamax(game, depth - 1, -Infinity, -alpha + margin, 1, s);
      scored.push({ m, v });
      if (v > alpha) alpha = v;
    } finally {
      game.undo();
    }
  }
  return scored.sort((a, b) => b.v - a.v);
}

/**
 * Ход бота. Глубина растёт до уровня, пока хватает времени (1, 3 или 5 с по уровню);
 * если время вышло, используется последний полностью посчитанный результат.
 */
export function chooseMove(fen: string, level: 1 | 2 | 3, random: () => number = Math.random, timeMs = [0, 1000, 3000, 5000][level], pgn?: string): BotMove | null {
  const game = fromPosition(fen, pgn);
  let moves = orderMoves(game.moves({ verbose: true }));
  if (moves.length === 0) return null;
  const s: Search = { nodes: 0, deadline: performance.now() + timeMs };
  const margin = level === 1 ? 121 : 11;
  let scored = moves.map((m) => ({ m, v: 0 }));
  for (let depth = 1; depth <= level; depth++) {
    try {
      scored = scoreRoot(game, moves, depth, margin, s);
      moves = scored.map((x) => x.m); // лучшие ходы — первыми на следующей глубине
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      break;
    }
  }
  const tol = level === 1 ? 120 : 10;
  const ok = scored.filter((x) => x.v >= scored[0].v - tol);
  const pick = ok[Math.floor(random() * ok.length)];
  return { from: pick.m.from, to: pick.m.to, promotion: pick.m.promotion, san: pick.m.san };
}

/** Партия с историей (для правила повторения), если она есть и ведёт к той же позиции; иначе — по FEN. */
function fromPosition(fen: string, pgn?: string): Chess {
  if (pgn) {
    try {
      const g = new Chess();
      g.loadPgn(pgn);
      if (g.fen() === fen) return g;
    } catch { /* испорченная запись — по FEN */ }
  }
  return new Chess(fen);
}

/** Несколько самых разумных ходов (для плиток «вероятные ходы»), лучшие — первыми. */
export function topMoves(fen: string, n = 3, timeMs = 1200): BotMove[] {
  const game = new Chess(fen);
  let moves = orderMoves(game.moves({ verbose: true }));
  if (!moves.length) return [];
  const s: Search = { nodes: 0, deadline: performance.now() + timeMs };
  let scored = moves.map((m) => ({ m, v: 0 }));
  for (let depth = 1; depth <= 2; depth++) {
    try {
      scored = scoreRoot(game, moves, depth, 400, s);
      moves = scored.map((x) => x.m);
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      break;
    }
  }
  // одно превращение на поле — достаточно ферзя
  const seen = new Set<string>();
  const out: BotMove[] = [];
  for (const { m } of scored) {
    const k = m.from + m.to;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ from: m.from, to: m.to, promotion: m.promotion, san: m.san });
    if (out.length >= n) break;
  }
  return out;
}

export interface Analysis {
  bestSan: string;
  bestCaptured?: string;
  /** насколько ход игрока хуже лучшего, в сотых пешки (0 — не хуже) */
  lossCp: number;
}

/** Разбор хода игрока: сравнение с лучшим ходом на глубине 2 (для подсказок «обучение»). */
export function analyse(fen: string, played: { from: string; to: string; promotion?: string }, timeMs = 1500): Analysis | null {
  const game = new Chess(fen);
  const moves = orderMoves(game.moves({ verbose: true }));
  const mine = moves.find((m) => m.from === played.from && m.to === played.to && (!m.promotion || m.promotion === (played.promotion ?? 'q')));
  if (!mine) return null;
  const s: Search = { nodes: 0, deadline: performance.now() + timeMs };
  const exact = (m: Move, depth: number) => {
    game.move(m);
    try {
      return -negamax(game, depth - 1, -Infinity, Infinity, 1, s);
    } finally {
      game.undo();
    }
  };
  let result: Analysis | null = null;
  for (let depth = 1; depth <= 2; depth++) {
    try {
      const scored = scoreRoot(game, moves, depth, 11, s);
      const best = scored[0];
      const playedV = best.m === mine ? best.v : exact(mine, depth);
      result = { bestSan: best.m.san, bestCaptured: best.m.captured, lossCp: Math.max(0, best.v - playedV) };
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      break;
    }
  }
  return result;
}
