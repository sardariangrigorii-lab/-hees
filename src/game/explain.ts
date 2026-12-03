// Слова для шахматиста: что сделал соперник, что под боем, насколько хорош был ход.

import { Chess, type Color, type Move, type Square } from 'chess.js';

const NOM: Record<string, string> = { k: 'король', q: 'ферзь', r: 'ладья', b: 'слон', n: 'конь', p: 'пешка' };
const ACC: Record<string, string> = { k: 'короля', q: 'ферзя', r: 'ладью', b: 'слона', n: 'коня', p: 'пешку' };
const DAT: Record<string, string> = { k: 'королю', q: 'ферзю', r: 'ладье', b: 'слону', n: 'коню', p: 'пешке' };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export interface Threat {
  square: string;
  type: string;
}

/**
 * Фигуры стороны color, которые соперник может выгодно взять:
 * нападающих нет защиты, либо нападает фигура дешевле.
 */
export function threatsTo(game: Chess, color: Color): Threat[] {
  const enemy: Color = color === 'w' ? 'b' : 'w';
  // взятия, которые соперник действительно может сделать по правилам (связанная фигура не бьёт)
  const legalFrom = enemyCaptures(game, enemy);
  const out: Threat[] = [];
  for (const row of game.board()) {
    for (const p of row) {
      if (!p || p.color !== color || p.type === 'k') continue;
      const attackers = legalFrom.get(p.square) ?? [];
      if (!attackers.length) continue;
      const defenders = game.attackers(p.square, color);
      const cheapest = Math.min(...attackers.map((s) => VALUE[game.get(s)!.type]));
      if (!defenders.length || cheapest < VALUE[p.type]) out.push({ square: p.square, type: p.type });
    }
  }
  return out.sort((a, b) => VALUE[b.type] - VALUE[a.type]);
}

/** Для каждой клетки — откуда соперник может её законно взять, если бы сейчас был его ход. */
function enemyCaptures(game: Chess, enemy: Color): Map<string, Square[]> {
  const out = new Map<string, Square[]>();
  let g: Chess;
  if (game.turn() === enemy) g = game;
  else {
    const f = game.fen().split(' ');
    f[1] = enemy;
    f[3] = '-';
    try {
      g = new Chess(f.join(' '));
    } catch {
      return out;
    }
  }
  for (const m of g.moves({ verbose: true })) {
    if (!m.captured || m.isEnPassant()) continue;
    const list = out.get(m.to) ?? [];
    if (!list.includes(m.from)) list.push(m.from);
    out.set(m.to, list);
  }
  return out;
}

/** «Чёрные: конь g8 → f6, угрожает пешке e4.» — ход только что сделан в game. */
export function describeMove(game: Chess, m: Move): string {
  const who = m.color === 'b' ? 'Чёрные' : 'Белые';
  let s: string;
  if (m.isKingsideCastle()) s = `${who}: короткая рокировка`;
  else if (m.isQueensideCastle()) s = `${who}: длинная рокировка`;
  else {
    s = `${who}: ${NOM[m.piece]} ${m.from} → ${m.to}`;
    if (m.captured) s += `, взял ${ACC[m.captured]}`;
    if (m.promotion) s += `, превращение в ${ACC[m.promotion]}`;
  }
  if (game.isCheckmate()) return s + '. Мат.';
  if (game.inCheck()) return s + '. Шах!';
  // кому угрожает сходившая фигура
  const victim: Color = m.color === 'w' ? 'b' : 'w';
  const hit: { sq: string; type: string }[] = [];
  for (const row of game.board()) {
    for (const p of row) {
      if (p && p.color === victim && p.type !== 'k' && game.attackers(p.square, m.color).includes(m.to as Square)) hit.push({ sq: p.square, type: p.type });
    }
  }
  hit.sort((a, b) => VALUE[b.type] - VALUE[a.type]);
  if (hit.length) s += `, угрожает ${DAT[hit[0].type]} ${hit[0].sq}`;
  return s + '.';
}

export function threatText(t: Threat[]): string {
  if (!t.length) return '';
  const names = t.slice(0, 2).map((x) => `${NOM[x.type]} ${x.square}`);
  return `Под боем: ${names.join(', ')}${t.length > 2 ? ' и ещё' : ''}.`;
}

/** Запись хода по-русски: Nf3 → Кf3, O-O остаётся. */
export function sanRu(san: string): string {
  return san.replace(/^K/, 'Кр').replace(/^Q/, 'Ф').replace(/^R/, 'Л').replace(/^B/, 'С').replace(/^N/, 'К').replace(/=([QRBN])/, (_, p) => '=' + ({ Q: 'Ф', R: 'Л', B: 'С', N: 'К' } as Record<string, string>)[p]);
}

export type Grade = 'good' | 'inaccurate' | 'mistake';

/** Оценка хода по потере (в сотых пешки) относительно лучшего хода. */
export function grade(lossCp: number): Grade {
  return lossCp < 60 ? 'good' : lossCp < 180 ? 'inaccurate' : 'mistake';
}

export function coachText(g: Grade, bestSan: string, playedSan: string, bestCaptures?: string): string {
  const best = sanRu(bestSan);
  // мат — главное: не путать упущенный мат с потерей материала
  if (playedSan.includes('#')) return 'отлично — мат!';
  if (bestSan.includes('#')) return `мат был возможен сразу: ${best}.`;
  if (g === 'good') return bestSan === playedSan ? 'отличный, лучший в позиции.' : 'хороший.';
  const why = bestCaptures ? `: он забирал ${ACC[bestCaptures]}` : '';
  if (g === 'inaccurate') return `неплохо, но сильнее было ${best}${why}.`;
  return `ошибка, так можно потерять материал. Лучше было ${best}${why}.`;
}
