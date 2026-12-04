// Тренер: подсказка в 3 шага (вопрос → подсветка → ход) и тексты для разбора (ТЗ 9, 9.1).
import { Chess, type Move, type Square } from 'chess.js';
import { hangingValue, VALUE } from './features';
import type { PvLine } from './engine';

export type Motif = 'mate' | 'hanging' | 'fork' | 'defend' | 'check' | 'plan';

export const MOTIF_NAMES: Record<Motif, string> = {
  mate: 'Мат',
  hanging: 'Фигура без защиты',
  fork: 'Двойной удар',
  defend: 'Защита своей фигуры',
  check: 'Шах',
  plan: 'План',
};

export interface Hint {
  motif: Motif;
  question: string;
  highlight: string[];
  move: string; // UCI
  san: string;
}

const PIECE_RU: Record<string, string> = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };
const PIECE_RU_ACC: Record<string, string> = { p: 'пешку', n: 'коня', b: 'слона', r: 'ладью', q: 'ферзя', k: 'короля' };

function plural(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'ход';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'хода';
  return 'ходов';
}

function findMove(c: Chess, uci: string): Move | undefined {
  return c.moves({ verbose: true }).find((m) => `${m.from}${m.to}${m.promotion ?? ''}` === uci);
}

/** Атакует ли фигура после хода ≥2 ценные фигуры соперника (или короля и ещё одну). */
function forkTargets(m: Move): string[] {
  const after = new Chess(m.after);
  const opp = m.color === 'w' ? 'b' : 'w';
  const targets: string[] = [];
  for (const row of after.board()) for (const p of row) {
    if (!p || p.color !== opp) continue;
    if (VALUE[p.type] < 3 && p.type !== 'k') continue;
    if (after.attackers(p.square, m.color).includes(m.to as Square)) targets.push(p.square);
  }
  return targets;
}

export function makeHint(fen: string, best: PvLine): Hint | null {
  const c = new Chess(fen);
  const m = findMove(c, best.move);
  if (!m) return null;
  const base = { move: best.move, san: m.san };
  if (best.mate && best.mate > 0) {
    return { ...base, motif: 'mate', question: `Здесь есть мат в ${best.mate} ${plural(best.mate)}. Какой ход начинает?`, highlight: [m.from] };
  }
  const me = c.turn();
  // Своя фигура под боем — сначала спасаем
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color !== me || p.type === 'k') continue;
    if (hangingValue(c, p.square, me) >= 2 && m.from === p.square) {
      return { ...base, motif: 'defend', question: `Какую вашу фигуру сейчас атакуют? Что с ней сделать?`, highlight: [p.square] };
    }
  }
  if (m.captured) {
    const opp = me === 'w' ? 'b' : 'w';
    if (hangingValue(c, m.to, opp) >= 1) {
      return { ...base, motif: 'hanging', question: `Какая фигура соперника стоит без защиты?`, highlight: [m.to] };
    }
  }
  const fork = forkTargets(m);
  if (fork.length >= 2) {
    return { ...base, motif: 'fork', question: `Можно ли напасть сразу на две фигуры соперника?`, highlight: [m.from] };
  }
  if (/[+#]/.test(m.san)) {
    return { ...base, motif: 'check', question: `Какой шах здесь сильнее всего?`, highlight: [m.from] };
  }
  return { ...base, motif: 'plan', question: `Какая ваша фигура стоит хуже всех? Куда её можно улучшить?`, highlight: [m.from] };
}

/** Короткое объяснение ошибки для разбора. */
export function explainMistake(fenBefore: string, played: string, best: PvLine): { text: string; motif: Motif } {
  const c = new Chess(fenBefore);
  const pm = findMove(c, played);
  const bm = findMove(c, best.move);
  const bestSan = bm?.san ?? best.move;
  if (best.mate && best.mate > 0) return { text: `Здесь был мат: ${bestSan}.`, motif: 'mate' };
  if (pm) {
    const after = new Chess(pm.after);
    const me = pm.color;
    for (const row of after.board()) for (const p of row) {
      if (!p || p.color !== me || p.type === 'k') continue;
      if (hangingValue(after, p.square, me) >= 2) {
        return { text: `После ${pm.san} ${PIECE_RU[p.type]} на ${p.square} осталась без защиты. Лучше было ${bestSan}.`, motif: 'defend' };
      }
    }
    if (bm?.captured && hangingValue(c, bm.to, me === 'w' ? 'b' : 'w') >= 1) {
      return { text: `Можно было забрать ${PIECE_RU_ACC[bm.captured]} на ${bm.to}: ${bestSan}.`, motif: 'hanging' };
    }
    if (bm && forkTargets(bm).length >= 2) return { text: `Был двойной удар: ${bestSan}.`, motif: 'fork' };
  }
  return { text: `Сильнее было ${bestSan}.`, motif: 'plan' };
}
