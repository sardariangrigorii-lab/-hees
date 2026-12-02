// Выбор хода крупными плитками: доска только для обзора, ход собирается из 3–4 шагов
// «вид фигуры → какая именно → куда → подтвердить». На экране не больше 6 плиток с вариантами
// и 3 плитки управления, каждая во много раз больше ошибки веб-камеры.

import type { Square } from 'chess.js';
import { FILES, type GameController } from './controller';

export const NAME: Record<string, string> = { k: 'Король', q: 'Ферзь', r: 'Ладья', b: 'Слон', n: 'Конь', p: 'Пешка' };
export const PLURAL: Record<string, string> = { k: 'Король', q: 'Ферзь', r: 'Ладьи', b: 'Слоны', n: 'Кони', p: 'Пешки' };
/** винительный падеж: «бьёт коня» */
const ACC: Record<string, string> = { k: 'короля', q: 'ферзя', r: 'ладью', b: 'слона', n: 'коня', p: 'пешку' };
const ORDER = ['p', 'n', 'b', 'r', 'q', 'k'];
export const PER_PAGE = 6;

/** Подписи текущих настроек для плиток паузы. */
export interface MenuLabels {
  speed: string;
  level: string;
  hints: string;
  size: string;
  threats: string;
  blink: string;
  side: string;
  breaks: string;
}

/** Что предложить в перерыве. */
export interface BreakOffer {
  slower: boolean;
  bigger: boolean;
  reason: 'time' | 'tired' | 'errors';
}

/** Экран внутри паузы. */
export type Menu = 'main' | 'break' | 'confirm-new';

/** Действие, которое выполняет сама игра (настройка, перекалибровка и т. п.). */
export type Action =
  | 'speed' | 'level' | 'hints' | 'size' | 'threats' | 'blink' | 'side' | 'breaks' | 'later'
  | 'recal' | 'undo' | 'new' | 'level-up' | 'slower' | 'bigger' | 'resume' | 'retry-bot';

export interface Tile {
  id: string;
  label: string;
  sub?: string;
  /** фигура для крупного значка */
  glyph?: string;
  /** клетки, которые подсвечиваются на доске, пока игрок смотрит на плитку */
  squares: string[];
  /** стрелка на доске для плитки хода */
  arrow?: { from: string; to: string };
  primary?: boolean;
  /** совет: этот вариант ведёт к рекомендуемому ходу */
  star?: boolean;
}

export type Step = 'type' | 'piece' | 'move';

const bySquare = (a: string, b: string) => FILES.indexOf(a[0]) - FILES.indexOf(b[0]) || Number(a[1]) - Number(b[1]);

export class TileFlow {
  step: Step = 'type';
  type: string | null = null;
  from: string | null = null;
  page = 0;
  /** рекомендуемый ход для подсказки (считает бот за белых) */
  suggest: { from: string; to: string } | null = null;
  /** сколько плиток с вариантами на экране: 6 (2×3), 4 (2×2) или 1 */
  perPage = PER_PAGE;
  /** подписи настроек на паузе */
  labels: MenuLabels = { speed: '', level: '', hints: '', size: '', threats: '', blink: '', side: '', breaks: '' };
  menu: Menu = 'main';
  breakOffer: BreakOffer | null = null;
  /** после партии: предложить бота сильнее */
  offerLevelUp = false;
  /** показывать ли совет звёздочкой */
  showStar = true;
  /** бот не ответил — показать «Повторить» */
  botFailed = false;
  /** какие шаги были пропущены, потому что вариант был один — чтобы «Назад» вёл куда надо */
  private skipped = { type: false, piece: false };

  constructor(public ctl: GameController) {
    this.restart();
  }

  /** Открыть перерыв (по времени или при усталости). */
  openBreak(offer: BreakOffer) {
    if (this.ctl.phase !== 'paused') this.ctl.activate('btn:pause');
    this.menu = 'break';
    this.breakOffer = offer;
    this.page = 0;
  }

  /** Начать выбор заново (после хода, новой партии и т. п.). */
  restart() {
    this.type = this.from = null;
    this.page = 0;
    this.step = 'type';
    this.skipped = { type: false, piece: false };
    if (this.ctl.phase === 'piece') this.autoAdvance();
  }

  private types(): string[] {
    const g = this.ctl.game;
    const set = new Set(this.ctl.movablePieces().map((s) => g.get(s as Square)!.type));
    return ORDER.filter((t) => set.has(t as never));
  }

  private piecesOf(type: string): string[] {
    const g = this.ctl.game;
    return this.ctl
      .movablePieces()
      .filter((s) => g.get(s as Square)!.type === type)
      .sort(bySquare);
  }

  /** Если на шаге единственный вариант — сразу переходим дальше. */
  private autoAdvance() {
    if (this.step === 'type') {
      const ts = this.types();
      if (ts.length === 1) {
        this.type = ts[0];
        this.step = 'piece';
        this.skipped.type = true;
      }
    }
    if (this.step === 'piece' && this.type) {
      const ps = this.piecesOf(this.type);
      if (ps.length === 1) {
        this.from = ps[0];
        this.step = 'move';
        this.skipped.piece = true;
      }
    }
  }

  private moveTile(from: string, to: string): Tile {
    const g = this.ctl.game;
    const moves = g.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
    const m = moves[0];
    let label = `→ ${to}`;
    let sub: string | undefined;
    if (m.isKingsideCastle() || m.isQueensideCastle()) {
      label = m.isKingsideCastle() ? 'Короткая рокировка' : 'Длинная рокировка';
      sub = `король на ${to}`;
    } else if (m.captured) {
      label = `× ${to}`;
      sub = `бьёт ${ACC[m.captured]}${m.isEnPassant() ? ' на проходе' : ''}`;
    }
    if (m.promotion) sub = (sub ? sub + ', ' : '') + 'превращение';
    if (m.san.includes('#')) sub = (sub ? sub + ', ' : '') + 'мат!';
    else if (m.san.includes('+')) sub = (sub ? sub + ', ' : '') + 'шах';
    return { id: `move:${to}`, label, sub, squares: [from, to], arrow: { from, to } };
  }

  /** Плитки с вариантами текущего шага (все страницы). */
  private options(): Tile[] {
    const ph = this.ctl.phase;
    if (ph === 'promo') {
      return (['q', 'r', 'b', 'n'] as const).map((p) => ({
        id: `promo:${p}`,
        label: NAME[p],
        glyph: p,
        squares: this.ctl.dest ? [this.ctl.dest] : [],
      }));
    }
    if (ph === 'paused') return this.menuOptions();
    if (ph === 'over') {
      const out: Tile[] = [{ id: 'new', label: 'Новая партия', squares: [], primary: true }];
      if (this.offerLevelUp) out.push({ id: 'level-up', label: 'Бот сильнее', sub: 'и новая партия', squares: [] });
      if (this.ctl.game.history().length) out.push({ id: 'undo', label: 'Вернуть ход', sub: 'продолжить партию', squares: [] });
      return out;
    }
    if (ph !== 'piece') return [];
    const g = this.ctl.game;
    if (this.step === 'type') {
      return this.types().map((t) => {
        const ps = this.piecesOf(t);
        const star = this.showStar && !!this.suggest && ps.includes(this.suggest.from);
        return { id: `type:${t}`, label: ps.length > 1 ? PLURAL[t] : NAME[t], sub: ps.length > 1 ? `${ps.length} шт.` : ps[0], glyph: t, squares: ps, star };
      });
    }
    if (this.step === 'piece' && this.type) {
      return this.piecesOf(this.type).map((s) => ({
        id: `piece:${s}`,
        label: `${NAME[this.type!]} ${s}`,
        sub: `${this.ctl.legalDests(s).length} ход.`,
        glyph: this.type!,
        squares: [s, ...this.ctl.legalDests(s)],
        star: this.showStar && this.suggest?.from === s,
      }));
    }
    if (this.step === 'move' && this.from) {
      void g;
      return this.ctl
        .legalDests(this.from)
        .sort(bySquare)
        .map((to) => ({ ...this.moveTile(this.from!, to), star: this.showStar && this.suggest?.from === this.from && this.suggest?.to === to }));
    }
    return [];
  }

  private menuOptions(): Tile[] {
    if (this.menu === 'confirm-new') {
      return [
        { id: 'menu-main', label: 'Нет, вернуться', squares: [], primary: true },
        { id: 'new-yes', label: 'Да, новая партия', sub: 'эта партия закончится', squares: [] },
      ];
    }
    if (this.menu === 'break') {
      const o = this.breakOffer;
      const out: Tile[] = [{ id: 'resume', label: 'Продолжить', sub: 'когда отдохнёте', squares: [], primary: true }];
      if (o?.slower) out.push({ id: 'slower', label: 'Медленнее', sub: 'дольше держать взгляд', squares: [] });
      if (o?.bigger) out.push({ id: 'bigger', label: 'Плитки крупнее', squares: [] });
      out.push({ id: 'recal', label: 'Настроить заново', sub: 'калибровка, 1 минута', squares: [] });
      out.push({ id: 'later', label: 'Позже', sub: 'напомнить через 15 минут', squares: [] });
      return out;
    }
    const L = this.labels;
    const out: Tile[] = [];
    if (this.ctl.game.history().length) out.push({ id: 'undo', label: 'Вернуть ход', sub: 'свой и ответ чёрных', squares: [] });
    out.push(
      { id: 'level', label: 'Сила бота', sub: L.level, squares: [] },
      { id: 'hints', label: 'Подсказки', sub: L.hints, squares: [] },
      { id: 'speed', label: 'Скорость', sub: L.speed, squares: [] },
      { id: 'size', label: 'Плитки', sub: L.size, squares: [] },
      { id: 'threats', label: 'Угрозы', sub: L.threats, squares: [] },
      { id: 'blink', label: 'Моргание', sub: L.blink, squares: [] },
      { id: 'side', label: 'Плитки', sub: L.side, squares: [] },
      { id: 'breaks', label: 'Перерывы', sub: L.breaks, squares: [] },
      { id: 'recal', label: 'Настроить заново', sub: 'калибровка', squares: [] },
      { id: 'new', label: 'Новая партия', squares: [] },
    );
    return out;
  }

  pages(): number {
    return Math.max(1, Math.ceil(this.options().length / this.perPage));
  }

  /** Все плитки на экране: до 6 вариантов и ряд управления. */
  tiles(): { options: Tile[]; nav: Tile[] } {
    const ph = this.ctl.phase;
    const nav: Tile[] = [];
    if (ph === 'confirm') {
      const { selected, dest } = this.ctl;
      return {
        options: [{ id: 'confirm', label: 'Подтвердить', sub: `${selected}–${dest}`, squares: [selected!, dest!], arrow: { from: selected!, to: dest! }, primary: true }],
        nav: [{ id: 'back', label: 'Назад', sub: 'выбрать другой ход', squares: [] }, { id: 'pause', label: 'Пауза', squares: [] }],
      };
    }
    if (ph === 'bot') {
      return this.botFailed
        ? {
            options: [{ id: 'retry-bot', label: 'Повторить', sub: 'ответ чёрных', squares: [], primary: true }],
            nav: [{ id: 'pause', label: 'Пауза', sub: 'настройки', squares: [] }],
          }
        : { options: [], nav: [] };
    }

    const all = this.options();
    const pages = this.pages();
    if (this.page >= pages) this.page = 0;
    const options = all.slice(this.page * this.perPage, this.page * this.perPage + this.perPage);
    const canBack =
      ph === 'promo' ||
      (ph === 'piece' && ((this.step === 'piece' && !this.skipped.type) || (this.step === 'move' && !(this.skipped.type && this.skipped.piece))));
    // на паузе «Продолжить» всегда на месте, на какой бы странице настроек игрок ни был
    if (ph === 'paused' && this.menu === 'main') nav.push({ id: 'resume', label: 'Продолжить', squares: [], primary: true });
    if (canBack) nav.push({ id: 'back', label: 'Назад', squares: [] });
    if (pages > 1) nav.push({ id: 'more', label: 'Ещё ▶', sub: `стр. ${this.page + 1} из ${pages}`, squares: [] });
    // пауза доступна на каждом шаге выбора хода, даже когда шаги пропущены (ходит только король)
    if (ph === 'piece' || ph === 'promo') nav.push({ id: 'pause', label: 'Пауза', sub: 'настройки', squares: [] });
    return { options, nav };
  }

  /** Выбор плитки. moved=true — ход сделан, нужен ответ бота. */
  activate(id: string): { moved: boolean; action?: Action } {
    const [kind, val] = id.split(':');
    switch (kind) {
      case 'speed':
      case 'level':
      case 'hints':
      case 'size':
      case 'threats':
      case 'blink':
      case 'side':
      case 'breaks':
      case 'slower':
      case 'bigger':
      case 'recal':
      case 'retry-bot':
        return { moved: false, action: kind };
      case 'undo':
        this.ctl.undo();
        this.menu = 'main';
        this.restart();
        return { moved: false, action: 'undo' };
      case 'menu-main':
        this.menu = 'main';
        this.page = 0;
        return { moved: false };
      case 'new-yes':
      case 'level-up':
        this.ctl.activate('btn:new-yes');
        this.menu = 'main';
        this.restart();
        return { moved: false, action: kind === 'level-up' ? 'level-up' : 'new' };
      case 'type':
        this.type = val;
        this.step = 'piece';
        this.page = 0;
        this.skipped.piece = false;
        this.autoAdvance();
        return { moved: false };
      case 'piece':
        this.from = val;
        this.step = 'move';
        this.page = 0;
        this.skipped.piece = false;
        return { moved: false };
      case 'move':
        this.ctl.activate(`sq:${this.from}`);
        this.ctl.activate(`sq:${val}`);
        return { moved: false };
      case 'promo':
        this.ctl.activate(`btn:promo-${val}`);
        return { moved: false };
      case 'more':
        this.page = (this.page + 1) % this.pages();
        return { moved: false };
      case 'confirm': {
        const r = this.ctl.activate('btn:confirm');
        this.restart();
        return r;
      }
      case 'back':
        return this.back();
      case 'pause':
        this.ctl.activate('btn:pause');
        this.menu = 'main';
        this.page = 0;
        return { moved: false };
      case 'later':
        this.ctl.activate('btn:resume');
        this.menu = 'main';
        this.breakOffer = null;
        this.page = 0;
        return { moved: false, action: 'later' };
      case 'resume':
        // продолжаем с того же шага: выбранная фигура и клетка не теряются
        this.ctl.activate('btn:resume');
        this.menu = 'main';
        this.breakOffer = null;
        this.page = 0;
        return { moved: false, action: 'resume' };
      case 'new':
        if (this.ctl.phase === 'paused') {
          // посреди партии — только после подтверждения, чтобы не потерять её случайно
          this.menu = 'confirm-new';
          this.page = 0;
          return { moved: false };
        }
        this.ctl.activate('btn:new');
        this.restart();
        return { moved: false, action: 'new' };
    }
    return { moved: false };
  }

  private back(): { moved: boolean } {
    const ph = this.ctl.phase;
    this.page = 0;
    if (ph === 'confirm' || ph === 'promo') {
      // вернуться к выбору клетки для той же фигуры
      this.ctl.activate('btn:cancel');
      this.step = 'move';
      return { moved: false };
    }
    if (this.step === 'move') {
      if (!this.skipped.piece) this.step = 'piece';
      else {
        this.step = 'type';
        this.type = null;
      }
      this.from = null;
      this.skipped.piece = false;
      return { moved: false };
    }
    if (this.step === 'piece') {
      this.step = 'type';
      this.type = null;
    }
    return { moved: false };
  }
}
