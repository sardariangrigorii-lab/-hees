// Экранная доска (симулятор смарт-доски): клетки, подсветка хода, «огоньки» хода бота.
import type { Chess, Square } from 'chess.js';

const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const FILES = 'abcdefgh';

export interface BoardMarks {
  selected?: string | null;
  targets?: string[];
  lastMove?: [string, string] | null;
  hint?: string[];
  led?: string[];
  check?: string | null;
}

export function renderBoard(el: HTMLElement, chess: Chess, flipped: boolean, marks: BoardMarks, onClick: (sq: string) => void) {
  el.innerHTML = '';
  el.className = 'sb-board';
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const rank = flipped ? r + 1 : 8 - r;
      const file = flipped ? 7 - f : f;
      const sq = `${FILES[file]}${rank}`;
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `sq ${(file + rank) % 2 === 0 ? 'dark' : 'light'}`;
      cell.dataset.sq = sq;
      const p = board[8 - rank][file];
      if (p) {
        const span = document.createElement('span');
        span.className = `pc ${p.color === 'w' ? 'white' : 'black'}`;
        span.textContent = GLYPH[p.type];
        cell.appendChild(span);
      }
      if (marks.lastMove?.includes(sq)) cell.classList.add('last');
      if (marks.selected === sq) cell.classList.add('sel');
      if (marks.targets?.includes(sq)) cell.classList.add(p ? 'target-cap' : 'target');
      if (marks.hint?.includes(sq)) cell.classList.add('hint');
      if (marks.led?.includes(sq)) cell.classList.add('led');
      if (marks.check === sq) cell.classList.add('check');
      if (f === 0) cell.insertAdjacentHTML('beforeend', `<i class="coord rank">${rank}</i>`);
      if (r === 7) cell.insertAdjacentHTML('beforeend', `<i class="coord file">${FILES[file]}</i>`);
      cell.setAttribute('aria-label', `${sq}${p ? ` ${p.color === 'w' ? 'белый' : 'чёрный'} ${p.type}` : ''}`);
      cell.addEventListener('click', () => onClick(sq));
      el.appendChild(cell);
    }
  }
}

export function kingInCheck(chess: Chess): string | null {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === chess.turn()) return p.square;
  return null;
}

export function miniBoard(chess: Chess, flipped: boolean, marks: BoardMarks = {}): HTMLElement {
  const el = document.createElement('div');
  renderBoard(el, chess, flipped, marks, () => undefined);
  el.classList.add('mini');
  return el;
}

export type { Square };
