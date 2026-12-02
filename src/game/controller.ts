// Логика партии без DOM: какие цели сейчас активны и что происходит при выборе каждой.

import { Chess, type Square } from 'chess.js';

export type Phase = 'piece' | 'dest' | 'promo' | 'confirm' | 'bot' | 'over' | 'paused';

export const FILES = 'abcdefgh';

/** Четверть доски (белые внизу): 0 — верх-лево, 1 — верх-право, 2 — низ-лево, 3 — низ-право. */
export function quadrantOf(sq: string): number {
  const f = FILES.indexOf(sq[0]);
  const r = Number(sq[1]) - 1;
  return (r < 4 ? 2 : 0) + (f < 4 ? 0 : 1);
}

export function squaresOfQuadrant(q: number): string[] {
  const fs = q % 2 === 0 ? [0, 1, 2, 3] : [4, 5, 6, 7];
  const rs = q < 2 ? [4, 5, 6, 7] : [0, 1, 2, 3];
  const out: string[] = [];
  for (const r of rs) for (const f of fs) out.push(FILES[f] + (r + 1));
  return out;
}

export interface ControllerOptions {
  /** нужно ли увеличение для этого набора клеток (решает геометрия и точность) */
  needsZoom: (squares: string[]) => boolean;
  /** сохранение партии */
  save?: (pgn: string) => void;
}

export type PromoPiece = 'q' | 'r' | 'b' | 'n';

export class GameController {
  game: Chess;
  phase: Phase = 'piece';
  selected: string | null = null;
  dest: string | null = null;
  promotion: PromoPiece | null = null;
  /** выбранная четверть при увеличении; null — показана вся доска */
  zoom: number | null = null;
  lastMove: { from: string; to: string } | null = null;
  private pausedFrom: Phase = 'piece';
  message = '';
  /** на паузе нажали «Новая игра»: ждём подтверждения, чтобы партия не потерялась случайно */
  confirmNew = false;

  constructor(private opts: ControllerOptions, pgn?: string) {
    this.game = new Chess();
    if (pgn) {
      try {
        this.game.loadPgn(pgn);
        const h = this.game.history({ verbose: true });
        const last = h[h.length - 1];
        if (last) this.lastMove = { from: last.from, to: last.to };
      } catch {
        this.game = new Chess();
      }
    }
    this.afterPosition();
  }

  /** Свои фигуры, у которых есть ходы. */
  movablePieces(): string[] {
    const set = new Set(this.game.moves({ verbose: true }).map((m) => m.from));
    return [...set];
  }

  legalDests(from: string): string[] {
    return [...new Set(this.game.moves({ square: from as Square, verbose: true }).map((m) => m.to))];
  }

  isPromotion(from: string, to: string): boolean {
    return this.game.moves({ square: from as Square, verbose: true }).some((m) => m.to === to && !!m.promotion);
  }

  /** Клетки-кандидаты текущей фазы. */
  candidateSquares(): string[] {
    if (this.phase === 'piece') return this.movablePieces();
    if (this.phase === 'dest' && this.selected) return this.legalDests(this.selected);
    return [];
  }

  /** Четверти, в которых есть кандидаты (для первого шага увеличения). */
  candidateQuadrants(): number[] {
    return [...new Set(this.candidateSquares().map(quadrantOf))].sort();
  }

  /** Нужен ли сейчас шаг выбора четверти. */
  zoomMode(): 'none' | 'pick-quadrant' | 'zoomed' {
    const c = this.candidateSquares();
    if (c.length === 0) return 'none';
    if (this.zoom !== null) return 'zoomed';
    if (!this.opts.needsZoom(c)) return 'none';
    return 'pick-quadrant';
  }

  /** Список id активных целей. */
  targets(): string[] {
    switch (this.phase) {
      case 'piece':
      case 'dest': {
        const btns = this.phase === 'piece' ? ['btn:pause'] : ['btn:cancel'];
        const mode = this.zoomMode();
        if (mode === 'pick-quadrant') return [...this.candidateQuadrants().map((q) => `quad:${q}`), ...btns];
        if (mode === 'zoomed') {
          const inQ = this.candidateSquares().filter((s) => quadrantOf(s) === this.zoom);
          const back = this.candidateQuadrants().length > 1 ? ['btn:back'] : [];
          return [...inQ.map((s) => `sq:${s}`), ...back, ...btns];
        }
        return [...this.candidateSquares().map((s) => `sq:${s}`), ...btns];
      }
      case 'promo':
        return ['btn:promo-q', 'btn:promo-r', 'btn:promo-b', 'btn:promo-n', 'btn:change'];
      case 'confirm':
        return ['btn:confirm', 'btn:change'];
      case 'over':
        return ['btn:new'];
      case 'paused':
        return this.confirmNew ? ['btn:new-yes', 'btn:resume'] : ['btn:resume', 'btn:new'];
      case 'bot':
        return [];
    }
  }

  /** Выбор цели игроком. Возвращает true, если выбранный ход подтверждён и сделан (нужен ответ бота). */
  activate(id: string): { moved: boolean } {
    const [kind, val] = id.split(':');
    if (kind === 'quad') {
      this.zoom = Number(val);
      return { moved: false };
    }
    if (kind === 'sq') {
      if (this.phase === 'piece') {
        this.selected = val;
        this.phase = 'dest';
        this.setZoomForPhase();
        this.message = `Выбрана фигура на ${val}. Посмотрите на клетку хода.`;
      } else if (this.phase === 'dest' && this.selected) {
        this.dest = val;
        this.zoom = null;
        if (this.isPromotion(this.selected, val)) {
          this.phase = 'promo';
          this.message = 'Во что превратить пешку?';
        } else {
          this.phase = 'confirm';
          this.message = `Ход ${this.selected}–${val}. Подтвердить?`;
        }
      }
      return { moved: false };
    }
    switch (val) {
      case 'back':
        this.zoom = null;
        return { moved: false };
      case 'cancel':
        this.selected = null;
        this.dest = null;
        this.phase = 'piece';
        this.setZoomForPhase();
        this.message = 'Выберите фигуру.';
        return { moved: false };
      case 'change':
        this.dest = null;
        this.promotion = null;
        this.phase = 'dest';
        this.setZoomForPhase();
        this.message = 'Выберите другую клетку.';
        return { moved: false };
      case 'promo-q':
      case 'promo-r':
      case 'promo-b':
      case 'promo-n':
        this.promotion = val.slice(-1) as PromoPiece;
        this.phase = 'confirm';
        this.message = `Ход ${this.selected}–${this.dest}. Подтвердить?`;
        return { moved: false };
      case 'confirm': {
        if (!this.selected || !this.dest) return { moved: false };
        const m = this.game.move({ from: this.selected, to: this.dest, promotion: this.promotion ?? undefined });
        this.lastMove = { from: m.from, to: m.to };
        this.selected = this.dest = null;
        this.promotion = null;
        this.zoom = null;
        this.opts.save?.(this.game.pgn());
        this.afterPosition();
        return { moved: this.phase === 'bot' };
      }
      case 'pause':
        this.pausedFrom = this.phase;
        this.phase = 'paused';
        this.message = 'Пауза. Посмотрите на «Продолжить», когда будете готовы.';
        return { moved: false };
      case 'resume':
        this.confirmNew = false;
        this.phase = this.pausedFrom;
        this.message = this.phase === 'piece' ? 'Выберите фигуру.' : '';
        return { moved: false };
      case 'new':
        if (this.phase === 'paused' && !this.confirmNew) {
          this.confirmNew = true;
          this.message = 'Начать новую партию? Текущая закончится.';
          return { moved: false };
        }
      // fallthrough
      case 'new-yes':
        this.confirmNew = false;
        this.game = new Chess();
        this.lastMove = null;
        this.selected = this.dest = null;
        this.zoom = null;
        this.opts.save?.('');
        this.afterPosition();
        return { moved: false };
    }
    return { moved: false };
  }

  /** Можно ли вернуть свой последний ход (вместе с ответом бота). */
  canUndo(): boolean {
    return this.game.history().length > 0 && (this.phase === 'paused' || this.phase === 'over' || this.phase === 'piece');
  }

  /** Вернуть свой последний ход: снимается ответ чёрных и ход белых. Партия продолжается с хода белых. */
  undo(): boolean {
    if (!this.game.history().length) return false;
    if (this.game.turn() === 'w') this.game.undo(); // ответ чёрных
    if (this.game.turn() === 'b') this.game.undo(); // свой ход
    const last = this.game.history({ verbose: true }).at(-1);
    this.lastMove = last ? { from: last.from, to: last.to } : null;
    this.selected = this.dest = null;
    this.promotion = null;
    this.zoom = null;
    this.opts.save?.(this.game.pgn());
    this.afterPosition();
    this.message = 'Ход возвращён. Ваш ход.';
    return true;
  }

  /** Применить ход бота. */
  applyBotMove(m: { from: string; to: string; promotion?: string }) {
    const r = this.game.move({ from: m.from, to: m.to, promotion: m.promotion });
    this.lastMove = { from: r.from, to: r.to };
    this.opts.save?.(this.game.pgn());
    this.afterPosition();
    if (this.phase === 'piece') this.message = `Чёрные: ${r.san}. Ваш ход.`;
  }

  private setZoomForPhase() {
    this.zoom = null;
    const c = this.candidateSquares();
    if (c.length && this.opts.needsZoom(c)) {
      const qs = this.candidateQuadrants();
      if (qs.length === 1) this.zoom = qs[0];
    }
  }

  private afterPosition() {
    if (this.game.isGameOver()) {
      this.phase = 'over';
      if (this.game.isCheckmate()) this.message = this.game.turn() === 'w' ? 'Мат. Победили чёрные.' : 'Мат! Вы победили.';
      else this.message = 'Ничья.';
      return;
    }
    if (this.game.turn() === 'b') {
      this.phase = 'bot';
      this.message = 'Чёрные думают…';
    } else {
      this.phase = 'piece';
      this.setZoomForPhase();
      this.message = this.game.inCheck() ? 'Шах! Выберите фигуру.' : 'Выберите фигуру.';
    }
  }
}
