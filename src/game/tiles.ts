// Выбор хода крупными плитками: доска только для обзора, ход собирается из 3–4 шагов
// «вид фигуры → какая именно → куда → подтвердить». На экране не больше 6 плиток с вариантами
// и 3 плитки управления, каждая во много раз больше ошибки веб-камеры.

import { Chess, type Square } from 'chess.js';
import { FILES, quadrantOf, type GameController } from './controller';

export const NAME: Record<string, string> = { k: 'Король', q: 'Ферзь', r: 'Ладья', b: 'Слон', n: 'Конь', p: 'Пешка' };
export const PLURAL: Record<string, string> = { k: 'Король', q: 'Ферзь', r: 'Ладьи', b: 'Слоны', n: 'Кони', p: 'Пешки' };
/** винительный падеж: «бьёт коня» */
const ACC: Record<string, string> = { k: 'короля', q: 'ферзя', r: 'ладью', b: 'слона', n: 'коня', p: 'пешку' };
const ORDER = ['p', 'n', 'b', 'r', 'q', 'k'];
export const PER_PAGE = 6;
/** сколько ближайших к взгляду вариантов показывать */
export const NEAR = 4;

/** Подписи текущих настроек для плиток паузы. */
export interface MenuLabels {
  speed: string;
  level: string;
  hints: string;
  size: string;
  threats: string;
  blink: string;
  side: string;
  select: string;
  color: string;
  hold: string;
  sound: string;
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
  | 'speed' | 'hold' | 'level' | 'hints' | 'size' | 'threats' | 'blink' | 'side' | 'select' | 'color'
  | 'recal' | 'tune' | 'undo' | 'new' | 'level-up' | 'slower' | 'bigger' | 'resume' | 'retry-bot' | 'sound';

const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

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
  /** плитка на две клетки сетки (крупная «Подтвердить») */
  wide?: boolean;
  /** совет: этот вариант ведёт к рекомендуемому ходу */
  star?: boolean;
  /** деление пополам: 0 — левая/первая группа (синяя), 1 — вторая (оранжевая) */
  group?: 0 | 1;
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
  labels: MenuLabels = { speed: '', level: '', hints: '', size: '', threats: '', blink: '', side: '', select: '', color: '', hold: '', sound: '' };
  menu: Menu = 'main';
  breakOffer: BreakOffer | null = null;
  /** после партии: предложить бота сильнее */
  offerLevelUp = false;
  /** показывать ли совет звёздочкой */
  showStar = true;
  /**
   * Куда игрок смотрит на доске (в клетках: x от 0 слева, y от 0 сверху). Пока задано,
   * на шаге 1 показываются до 4 своих фигур рядом с этим местом, на шаге выбора хода — до 4 ближайших ходов.
   */
  lookAt: { x: number; y: number } | null = null;
  /** фигура выбрана из ближайших — «Назад» ведёт обратно к ним */
  private fromNear = false;
  private prevLook: { x: number; y: number } | null = null;
  /**
   * Крупный режим (для неточного взгляда): шаг 1 — четверть доски, дальше не больше 4 одинаковых
   * крупных плиток на экране, включая «Назад», «Пауза» и «Ещё».
   */
  big = false;
  /** выбранная четверть доски: 0 — верх-лево, 1 — верх-право, 2 — низ-лево, 3 — низ-право */
  sector: number | null = null;
  /** четверть доски, куда пойдёт фигура (когда ходов много) */
  destSector: number | null = null;
  /**
   * Больше 2 четвертей — сначала половина доски (левая или правая): на экране не больше 3 целей.
   * 0 — четверти 0 и 2 (колонка a–d), 1 — четверти 1 и 3 (e–h). Для выбора фигуры и для выбора клетки — свои.
   */
  boardHalf: number | null = null;
  destHalf: number | null = null;
  /** четверть выбрана сама (в половине была одна) — «Назад» ведёт сразу к половинам */
  private autoQuarter = false;
  private autoDest = false;
  /** вероятные ходы (считает бот): показываются первыми плитками в крупном режиме */
  likely: { from: string; to: string; promotion?: string }[] = [];
  /** игрок выбрал «Другой ход» — вероятные ходы не показываем до следующего хода */
  skipLikely = false;
  /** показывать ли лучшие ходы плитками (по просьбе игрока — нет: только порядок фигур и полей) */
  showLikelyTiles = false;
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
    this.armed = false;
    this.promoStage = 0;
    this.narrowMap.clear(); // после хода, отмены или новой партии деление начинается заново
    this.halfGroups = [];
    this.lookAt = null;
    this.sector = null;
    this.destSector = null;
    this.boardHalf = this.destHalf = null;
    this.autoQuarter = this.autoDest = false;
    this.skipLikely = false;
    this.fromNear = false;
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
    // слежение: пока игрок думает, доска спокойная — шаги не пропускаются до «Ходить»
    if (this.big && this.gate && !this.armed && this.step === 'type') return;
    if (this.big) {
      if (this.step === 'type') {
        const qs = this.sectors();
        if (qs.length === 1) {
          this.sector = qs[0].q;
          this.step = 'piece';
          this.skipped.type = true;
        }
      }
      if (this.step === 'piece' && this.sector !== null) {
        const ps = this.sectorPieces(this.sector);
        if (ps.length === 1) {
          this.from = ps[0];
          this.type = this.ctl.game.get(ps[0] as Square)!.type;
          this.step = 'move';
          this.skipped.piece = true;
        }
      }
      return;
    }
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

  /**
   * Четверти доски, которые сейчас можно выбрать взглядом (крупный режим):
   * на шаге 1 — где есть свои фигуры с ходами, на шаге хода — куда можно пойти, если ходов больше трёх.
   */
  sectors(): { q: number; squares: string[] }[] {
    const out: { q: number; squares: string[] }[] = [];
    if (this.ctl.phase !== 'piece') return out;
    let list: string[] = [];
    if (this.step === 'type') list = this.ctl.movablePieces();
    else if (this.step === 'move' && this.from && this.destSector === null && this.needDestSector(this.ctl.legalDests(this.from))) list = this.ctl.legalDests(this.from);
    for (let q = 0; q < 4; q++) {
      const squares = list.filter((x) => quadrantOf(x) === q).sort(bySquare);
      if (squares.length) out.push({ q, squares });
    }
    const half = this.step === 'move' ? this.destHalf : this.boardHalf;
    if (half !== null) return out.filter((x) => x.q % 2 === half);
    // больше 2 четвертей — сначала половина доски: q 10 — колонки a–d, q 11 — e–h
    if (out.length > 2) {
      return [0, 1].map((c) => ({ q: 10 + c, squares: out.filter((x) => x.q % 2 === c).flatMap((x) => x.squares).sort(bySquare) })).filter((x) => x.squares.length);
    }
    return out;
  }

  /** Ходов много и они в разных четвертях — сначала выбрать четверть, куда идти. */
  private needDestSector(dests: string[]): boolean {
    return dests.length > 3 && new Set(dests.map(quadrantOf)).size > 1;
  }

  /** Ждём выбора четверти доски взглядом. */
  get pickingSector(): boolean {
    return this.big && this.sectors().length > 0;
  }

  /** Показываем ли сейчас вероятные ходы (шаг 1 крупного режима). */
  get showingLikely(): boolean {
    return this.showLikelyTiles && this.big && this.ctl.phase === 'piece' && this.step === 'type' && this.likelyLegal().length > 0;
  }

  /** «Пауза» и «Назад» — полосками вдоль верхнего и нижнего края экрана (режим слежения). */
  edges = false;
  /** слежение: строго 2 варианта на экране, остальные — плиткой «Ещё» */
  twoPer = false;
  /** слежение: пока игрок думает, доска спокойная; четверти со светом включает большая кнопка «Ходить» */
  gate = false;
  armed = false;
  get awaitGo(): boolean {
    return this.gate && !this.armed && this.big && this.ctl.phase === 'piece' && this.step === 'type';
  }
  /** Команды светом вдоль краёв экрана: «Ещё» — верх, «Пауза» — левый край, «Назад» — низ. */
  edgeTargets(): { pause: boolean; back: boolean; more: boolean; confirm: boolean } {
    if (!this.edges || !this.big) return { pause: false, back: false, more: false, confirm: false };
    const ph = this.ctl.phase;
    const pause = ph === 'piece' || ph === 'confirm' || ph === 'promo' || (ph === 'bot' && this.botFailed);
    let back = ph === 'confirm' || ph === 'promo';
    if (ph === 'piece' && this.step !== 'type') back = !(this.skipped.type && (this.step === 'piece' || this.skipped.piece)) || this.destSector !== null;
    const more = ph === 'piece' && this.pages() > 1;
    return { pause, back, more, confirm: ph === 'confirm' };
  }

  /** Насколько хорош ход по мнению бота: 0 — лучший; ходы не из списка — в конце. */
  private moveRank(from: string, to?: string): number {
    const i = this.likely.findIndex((m) => m.from === from && (to === undefined || m.to === to));
    return i < 0 ? 99 : i;
  }

  private likelyLegal() {
    return this.likely.filter((m) => this.ctl.legalDests(m.from).includes(m.to));
  }

  /** Плитка вероятного хода: «Конь g1 → f3». */
  private likelyTile(m: { from: string; to: string }, i: number): Tile {
    const t = this.ctl.game.get(m.from as Square)!.type;
    const cap = this.ctl.game.get(m.to as Square);
    return {
      id: `likely:${i}`,
      label: `${NAME[t]} ${m.from} → ${m.to}`,
      sub: cap ? `берёт: ${NAME[cap.type].toLowerCase()}` : '',
      glyph: t,
      squares: [m.from, m.to],
      arrow: { from: m.from, to: m.to },
      star: this.showStar && i === 0,
    };
  }

  private sectorPieces(q: number): string[] {
    // фигуры перед пешками: ими ходят чаще, и их меньше листать
    const g = this.ctl.game;
    // сначала фигура с лучшим ходом (по мнению бота), потом фигуры перед пешками
    const rank = (sq: string) => (g.get(sq as Square)!.type === 'p' ? 1 : 0);
    return this.ctl
      .movablePieces()
      .filter((s) => quadrantOf(s) === q)
      .sort((a, b) => this.moveRank(a) - this.moveRank(b) || rank(a) - rank(b) || bySquare(a, b));
  }

  private pieceTile(sq: string): Tile {
    const t = this.ctl.game.get(sq as Square)!.type;
    return {
      id: `piece:${sq}`,
      label: `${NAME[t]} ${sq}`,
      sub: `${this.ctl.legalDests(sq).length} ход.`,
      glyph: t,
      squares: [sq, ...this.ctl.legalDests(sq)],
      star: this.showStar && this.suggest?.from === sq,
    };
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
    // у превращения итог зависит от фигуры (ферзь может дать пат, конь — мат): он пишется на плитке фигуры
    if (m.promotion) sub = (sub ? sub + ', ' : '') + 'превращение';
    else if (m.san.includes('#')) sub = (sub ? sub + ', ' : '') + 'мат!';
    else if (m.san.includes('+')) sub = (sub ? sub + ', ' : '') + 'шах';
    return { id: `move:${to}`, label, sub, squares: [from, to], arrow: { from, to } };
  }

  /** Что будет после превращения в эту фигуру: мат, пат, шах. */
  private promoNote(p: string): string | undefined {
    const { selected, dest } = this.ctl;
    if (!selected || !dest) return undefined;
    const g = new Chess(this.ctl.game.fen());
    try { g.move({ from: selected, to: dest, promotion: p }); } catch { return undefined; }
    if (g.isCheckmate()) return 'мат!';
    if (g.isStalemate()) return 'пат — ничья';
    if (g.isDraw()) return 'ничья';
    if (g.inCheck()) return 'шах';
    return undefined;
  }

  /** Плитки с вариантами текущего шага (все страницы). */
  private options(): Tile[] {
    const ph = this.ctl.phase;
    if (ph === 'promo') {
      return (['q', 'r', 'b', 'n'] as const).map((p) => ({
        id: `promo:${p}`,
        label: NAME[p],
        sub: this.promoNote(p),
        glyph: p,
        squares: this.ctl.dest ? [this.ctl.dest] : [],
      }));
    }
    if (ph === 'paused') return this.menuOptions();
    if (ph === 'over') {
      const out: Tile[] = [{ id: 'new', label: 'Новая партия', squares: [], primary: true }];
      out.push({ id: 'color', label: 'Играть за', sub: this.labels.color, squares: [] });
      if (this.offerLevelUp) out.push({ id: 'level-up', label: 'Бот сильнее', sub: 'и новая партия', squares: [] });
      if (this.ctl.canUndo()) out.push({ id: 'undo', label: 'Вернуть ход', sub: 'продолжить партию', squares: [] });
      return out;
    }
    if (ph !== 'piece') return [];
    const g = this.ctl.game;
    if (this.big && this.step === 'type') return []; // выбор — четвертью доски
    if (this.big && this.step === 'piece' && this.sector !== null) return this.sectorPieces(this.sector).map((sq) => this.pieceTile(sq));
    if (this.step === 'type' && this.lookAt) {
      // фигуры рядом с местом, куда смотрит игрок
      return this.nearest(this.ctl.movablePieces(), NEAR).map((sq) => {
        const t = g.get(sq as Square)!.type;
        return {
          id: `piece:${sq}`,
          label: `${NAME[t]} ${sq}`,
          sub: `${this.ctl.legalDests(sq).length} ход.`,
          glyph: t,
          squares: [sq, ...this.ctl.legalDests(sq)],
          star: this.showStar && this.suggest?.from === sq,
        };
      });
    }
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
      let dests = this.ctl.legalDests(this.from);
      if (this.big && this.destSector !== null) dests = dests.filter((x) => quadrantOf(x) === this.destSector);
      else if (this.big && this.needDestSector(dests)) return []; // сначала четверть доски
      const from = this.from;
      const list = this.lookAt && dests.length > NEAR ? this.nearest(dests, NEAR) : this.big ? dests.sort((a, b) => this.moveRank(from, a) - this.moveRank(from, b) || bySquare(a, b)) : dests.sort(bySquare);
      return list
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
      // не больше 3 целей: «Продолжить», одно облегчение и «Подстроить»
      const out: Tile[] = [{ id: 'resume', label: 'Продолжить', sub: 'когда отдохнёте', squares: [], primary: true }];
      if (o?.slower) out.push({ id: 'slower', label: 'Медленнее', sub: 'спокойный огонёк', squares: [] });
      else if (o?.bigger) out.push({ id: 'bigger', label: 'Плитки крупнее', squares: [] });
      out.push({ id: 'tune', label: 'Подстроить', sub: 'около минуты', squares: [] });
      return out;
    }
    const L = this.labels;
    const out: Tile[] = [];
    if (this.ctl.canUndo()) out.push({ id: 'undo', label: 'Вернуть ход', sub: 'свой и ответ соперника', squares: [] });
    if (this.twoPer) {
      // меню игрока — только то, что меняют во время игры; остальное — в меню помощника (мышью)
      out.push(
        { id: 'new', label: 'Новая партия', squares: [] },
        { id: 'level', label: 'Сила бота', sub: L.level, squares: [] },
        { id: 'hints', label: 'Подсказки', sub: L.hints, squares: [] },
        { id: 'speed', label: 'Скорость огонька', sub: L.speed, squares: [] },
        { id: 'sound', label: 'Звук', sub: L.sound, squares: [] },
      );
      return out;
    }
    out.push(
      { id: 'color', label: 'Играть за', sub: L.color, squares: [] },
      { id: 'level', label: 'Сила бота', sub: L.level, squares: [] },
      { id: 'hints', label: 'Подсказки', sub: L.hints, squares: [] },
      { id: 'speed', label: this.twoPer ? 'Скорость огонька' : 'Скорость', sub: L.speed, squares: [] },
      ...(this.twoPer ? [{ id: 'hold', label: 'Время до выбора', sub: L.hold, squares: [] }] : []),
      { id: 'size', label: 'Плитки', sub: L.size, squares: [] },
      { id: 'threats', label: 'Угрозы', sub: L.threats, squares: [] },
      { id: 'blink', label: 'Моргание', sub: L.blink, squares: [] },
      { id: 'side', label: 'Плитки', sub: L.side, squares: [] },
      { id: 'tune', label: 'Подстроить', sub: '5 точек, если стало хуже', squares: [] },
      { id: 'recal', label: 'Полная калибровка', sub: 'около минуты', squares: [] },
      { id: 'new', label: 'Новая партия', squares: [] },
    );
    return out;
  }

  /** n клеток из списка, ближайших к месту взгляда на доске. */
  private nearest(squares: string[], n: number): string[] {
    const L = this.lookAt!;
    const d = (sq: string) => Math.hypot(FILES.indexOf(sq[0]) + 0.5 - L.x, 8 - Number(sq[1]) + 0.5 - L.y);
    return [...squares].sort((a, b) => d(a) - d(b)).slice(0, n).sort(bySquare);
  }

  /** Сколько вариантов на одной странице крупного режима и нужна ли кнопка «Ещё». */
  private bigPaging(n: number, reserved: number): { per: number; paged: boolean } {
    if (this.ctl.phase === 'confirm') return { per: Math.max(1, n), paged: false }; // широкая «Подтвердить» и две кнопки под ней
    // слежение: строго 2 варианта на экране (лучшие первыми), остальные — по «Ещё»
    // «Ещё» — не плитка, а свет вдоль верхнего края экрана
    // слежение: по одной фигуре (или клетке) на экране — крупно; остальные — плиткой «Ещё»
    if (this.twoPer && this.ctl.phase === 'piece') return { per: Math.max(1, n), paged: false }; // деление пополам: не больше 2 вариантов
    // слежение: не больше 3 целей на экране вместе с «Продолжить» и «Ещё»
    const cap = (this.twoPer ? 3 : this.perPage === 1 ? 2 : 4) - reserved; // мест под варианты при одной странице
    if (n <= cap) return { per: Math.max(1, cap), paged: false };
    return { per: Math.max(1, cap - 1), paged: true }; // одно место занимает «Ещё»
  }

  pages(): number {
    if (this.big) {
      const { items, reserved } = this.bigItems();
      const { per } = this.bigPaging(items.length, reserved.length);
      return Math.max(1, Math.ceil(items.length / per));
    }
    return Math.max(1, Math.ceil(this.options().length / this.perPage));
  }

  /** Варианты и постоянные кнопки текущего экрана крупного режима. */
  private bigItems(): { items: Tile[]; reserved: Tile[] } {
    const ph = this.ctl.phase;
    const back: Tile = { id: 'back', label: 'Назад', squares: [] };
    const pause: Tile = { id: 'pause', label: 'Пауза', sub: 'настройки', squares: [] };
    if (ph === 'confirm') {
      const { selected, dest } = this.ctl;
      return {
        // при слежении «Подтвердить» — свет вдоль правого края экрана, в середине только доска со стрелкой
        items: this.edges ? [] : [{ id: 'confirm', label: 'Подтвердить ход', sub: `${GLYPH[this.ctl.game.get(selected as any)?.type ?? 'p']} ${selected} → ${dest}`, squares: [selected!, dest!], arrow: { from: selected!, to: dest! }, primary: true, wide: true }],
        // только «Да» и «Назад»: пауза здесь не нужна, и две цели узнаются надёжнее трёх
        reserved: this.edges ? [] : [{ ...back, label: 'Назад к выбору', wide: true }],
      };
    }
    if (ph === 'bot') return { items: this.botFailed ? [{ id: 'retry-bot', label: 'Повторить', sub: 'ответ соперника', squares: [], primary: true }] : [], reserved: this.botFailed && !this.edges ? [pause] : [] };
    if (ph === 'paused' && this.menu === 'main') return { items: this.menuOptions(), reserved: [{ id: 'resume', label: 'Продолжить', squares: [], primary: true }] };
    if (ph === 'promo' && this.twoPer) {
      // превращение: обычно ферзь — он крупно первым; остальные фигуры — по одной-две на экране
      const t = (p: string, primary = false): Tile => ({ id: `promo:${p}`, label: NAME[p], sub: this.promoNote(p), glyph: p, squares: this.ctl.dest ? [this.ctl.dest] : [], primary });
      const more = (sub: string): Tile => ({ id: 'promo:more', label: 'Другая фигура', sub, squares: [] });
      const items = this.promoStage === 0 ? [t('q', true), more('конь, ладья или слон')] : this.promoStage === 1 ? [t('n'), more('ладья или слон')] : [t('r'), t('b')];
      return { items, reserved: [{ ...back, sub: this.promoStage === 0 ? 'другая клетка' : this.promoStage === 1 ? 'к ферзю' : 'к коню', wide: true }] };
    }
    if (ph === 'over' && this.twoPer) {
      // конец партии: не больше 3 целей
      const out: Tile[] = [{ id: 'new', label: 'Новая партия', sub: this.offerLevelUp ? 'бот тот же' : '', squares: [], primary: true }];
      out.push(this.offerLevelUp ? { id: 'level-up', label: 'Бот сильнее', sub: 'и новая партия', squares: [] } : { id: 'color', label: 'Играть за', sub: this.labels.color, squares: [] });
      return { items: out, reserved: this.ctl.canUndo() ? [{ id: 'undo', label: 'Вернуть ход', sub: 'продолжить партию', squares: [], wide: true }] : [] };
    }
    if (ph === 'paused' || ph === 'over' || ph === 'promo') return { items: this.options(), reserved: [] };
    if (ph !== 'piece') return { items: [], reserved: [] };
    const undo: Tile = { id: 'undo', label: 'Вернуть ход', sub: 'свой и ответ соперника', squares: [] };
    const canUndo = this.ctl.game.history().length >= 2;
    if (this.step === 'type' && this.awaitGo) {
      // доска спокойная, пока игрок думает; одна большая кнопка включает выбор четверти
      return { items: [{ id: 'go', label: 'Ходить', sub: 'когда будете готовы', squares: [], primary: true, wide: true }], reserved: [{ ...pause, wide: true }] }; // «Вернуть ход» — в паузе: здесь только 2 цели
    }
    if (this.step === 'type') {
      // на доске — четверти; справа — лучшие ходы одним выбором и «Вернуть ход»
      // при слежении после «Ходить» — только четверти: «Пауза» и «Вернуть ход» отвлекают и мешают узнать слежение
      const reserved = this.gate ? [{ ...back, sub: 'подумать ещё' }] : [...(canUndo ? [undo] : []), ...(this.edges ? [] : [pause])];
      const cap = Math.max(0, (this.perPage === 1 ? 2 : this.edges ? 2 : 4) - reserved.length);
      // ходы не советуем: справа только «Вернуть ход» (и «Пауза» без полос у краёв)
      return { items: this.showLikelyTiles ? this.likelyLegal().slice(0, cap).map((m, i) => this.likelyTile(m, i)) : [], reserved };
    }
    const canBack = !(this.skipped.type && (this.step === 'piece' || this.skipped.piece));
    if (this.edges) return { items: this.options(), reserved: [] };
    // слежение: фигуры (и клетки) делятся пополам по месту на доске — 2 крупные плитки и большой «Назад»
    if (this.twoPer) return { items: this.halved(this.options()), reserved: [{ ...back, wide: true }] };
    return { items: this.options(), reserved: canBack ? [back] : [pause] };
  }

  /** стек сужений: какие варианты остались после выбора половин (сбрасывается при смене шага) */
  /** деление пополам: свой стек выборов на каждом шаге (фигуры, клетки), чтобы «Назад» шёл по одному уровню */
  private narrowMap = new Map<string, string[][]>();
  private get narrow(): { ids: string[][] } {
    const k = this.narrowKey();
    let ids = this.narrowMap.get(k);
    if (!ids) this.narrowMap.set(k, (ids = []));
    return { ids };
  }
  private narrowKey() {
    return `${this.step}|${this.sector}|${this.from}|${this.destSector}|${this.ctl.game.history().length}`;
  }
  private narrowed(): string[] | null {
    return this.narrow.ids[this.narrow.ids.length - 1] ?? null;
  }
  private halfGroups: Tile[][] = [];
  /** превращение при слежении: 0 — «Ферзь»/«Другая», 1 — «Конь»/«Другая», 2 — «Ладья»/«Слон» */
  promoStage = 0;
  /** клетка варианта на доске: у хода — куда, у фигуры — где стоит */
  private static sqOf(t: Tile): string {
    return t.arrow?.to ?? t.squares[0]; // у фигуры первая клетка — где она стоит
  }
  /** Делит варианты на 2 группы по месту на доске (по оси, где они разбросаны больше); 2 и меньше — как есть. */
  private halved(all: Tile[]): Tile[] {
    const keep = this.narrowed();
    const items = keep ? all.filter((t) => keep.includes(t.id)) : all;
    this.halfGroups = [];
    this.pairMarks = [];
    // 1–2 варианта: без деления, но тоже синим и оранжевым — на доске сразу видно, где какая клетка
    if (items.length <= 2) {
      this.pairMarks = items.map((t) => [t]);
      return items.map((t, k) => ({ ...t, group: k as 0 | 1 }));
    }
    // по месту на экране: слева направо и сверху вниз (у чёрных доска перевёрнута)
    const flip = this.ctl.player === 'b';
    const f = (t: Tile) => { const x = TileFlow.sqOf(t).charCodeAt(0) - 97; return flip ? 7 - x : x; };
    const r = (t: Tile) => { const y = 8 - Number(TileFlow.sqOf(t)[1]); return flip ? 7 - y : y; };
    const spread = (g: (t: Tile) => number) => Math.max(...items.map(g)) - Math.min(...items.map(g));
    const key = spread(f) >= spread(r) ? (t: Tile) => f(t) * 10 + r(t) : (t: Tile) => r(t) * 10 + f(t);
    const sorted = [...items].sort((a, b) => key(a) - key(b));
    const mid = Math.ceil(sorted.length / 2);
    const groups = [sorted.slice(0, mid), sorted.slice(mid)];
    this.halfGroups = groups;
    return groups.map((g, k) => ({
      id: `grp:${k}`,
      label: this.step === 'move' ? g.map((t) => (t.label.includes('рокировка') ? 'рокировка' : TileFlow.sqOf(t))).join(' ') : g.map((t) => (t.glyph ? GLYPH[t.glyph] + '︎' : '•')).join(' '),
      sub: this.step === 'move' ? (k ? 'эти клетки' : 'эти клетки') : g.map((t) => TileFlow.sqOf(t)).join(' '),
      squares: g.map((t) => TileFlow.sqOf(t)),
      group: k as 0 | 1,
    }));
  }
  /** группы на экране сейчас (для подсветки на доске) */
  get groups(): { squares: string[] }[] {
    return (this.halfGroups.length ? this.halfGroups : this.pairMarks).map((g) => ({ squares: g.map((t) => TileFlow.sqOf(t)) }));
  }
  /** 1–2 варианта без деления: какой клеткой отметить каждый на доске */
  private pairMarks: Tile[][] = [];

  /** Плитки крупного режима: всего не больше 4 (2 × 2), все одного размера. */
  private bigTiles(): { options: Tile[]; nav: Tile[] } {
    this.halfGroups = [];
    this.pairMarks = [];
    const { items, reserved } = this.bigItems();
    const { per, paged } = this.bigPaging(items.length, reserved.length);
    const pages = Math.max(1, Math.ceil(items.length / per));
    if (this.page >= pages) this.page = 0;
    const out = items.slice(this.page * per, this.page * per + per);
    if (paged) out.push({ id: 'more', label: 'Ещё ▶', sub: `${this.page + 1} из ${pages}`, squares: [] });
    return { options: [...out, ...reserved], nav: [] };
  }

  /** Все плитки на экране: до 6 вариантов и ряд управления. */
  tiles(): { options: Tile[]; nav: Tile[] } {
    if (this.big) return this.bigTiles();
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
            options: [{ id: 'retry-bot', label: 'Повторить', sub: 'ответ соперника', squares: [], primary: true }],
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
      (ph === 'piece' &&
        ((this.step === 'piece' && !this.skipped.type) || (this.step === 'move' && (this.fromNear || !(this.skipped.type && this.skipped.piece)))));
    // на паузе «Продолжить» всегда на месте, на какой бы странице настроек игрок ни был
    if (ph === 'paused' && this.menu === 'main') nav.push({ id: 'resume', label: 'Продолжить', squares: [], primary: true });
    if (canBack) nav.push({ id: 'back', label: 'Назад', squares: [] });
    if (ph === 'piece' && this.step === 'type' && this.lookAt) nav.push({ id: 'all', label: 'Все фигуры', squares: [] });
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
      case 'hold':
      case 'level':
      case 'hints':
      case 'size':
      case 'threats':
      case 'blink':
      case 'side':
      case 'select':
      case 'color':
      case 'slower':
      case 'bigger':
      case 'recal':
      case 'tune':
      case 'retry-bot':
      case 'sound':
        return { moved: false, action: kind };
      case 'go':
        this.armed = true;
        this.autoAdvance();
        return { moved: false };
      case 'grp': {
        const g = this.halfGroups[Number(val)];
        if (g && g.length === 1) return this.activate(g[0].id); // в группе один вариант — он и выбран
        if (g) {
          this.narrowed();
          this.narrow.ids.push(g.map((t) => t.id));
          this.page = 0;
        }
        return { moved: false };
      }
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
        this.ctl.activate('btn:new');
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
        if (this.step === 'type') {
          // выбор из ближайших к взгляду: вид фигуры понятен сам
          this.type = this.ctl.game.get(val as Square)?.type ?? null;
          this.fromNear = true;
        }
        this.from = val;
        this.step = 'move';
        this.page = 0;
        this.skipped.piece = false;
        this.destSector = null;
        this.prevLook = this.lookAt;
        this.lookAt = null; // ходы — уже по новому взгляду на доску
        return { moved: false };
      case 'sector':
        if (Number(val) >= 10) {
          // половина доски: дальше — четверти в ней (одна — выбирается сама)
          const half = Number(val) - 10;
          this.page = 0;
          if (this.step === 'move') {
            this.destHalf = half;
            const qs = this.sectors();
            if (qs.length === 1) { this.destSector = qs[0].q; this.autoDest = true; }
            return { moved: false };
          }
          this.boardHalf = half;
          const qs = this.sectors();
          if (qs.length !== 1) return { moved: false };
          const r = this.activate(`sector:${qs[0].q}`);
          this.autoQuarter = true;
          return r;
        }
        if (this.step === 'move') {
          this.destSector = Number(val);
          this.autoDest = false;
          this.page = 0;
          return { moved: false };
        }
        this.autoQuarter = false;
        this.sector = Number(val);
        this.step = 'piece';
        this.page = 0;
        this.skipped.type = false;
        this.skipped.piece = false;
        this.autoAdvance();
        return { moved: false };
      case 'other':
        this.skipLikely = true;
        this.page = 0;
        return { moved: false };
      case 'likely': {
        const m = this.likelyLegal()[Number(val)];
        if (!m) return { moved: false };
        this.from = m.from;
        this.type = this.ctl.game.get(m.from as Square)?.type ?? null;
        this.step = 'move';
        this.skipLikely = true; // «Назад» — к ходам этой фигуры
        this.skipped = { type: false, piece: false };
        this.sector = quadrantOf(m.from);
        this.ctl.activate(`sq:${m.from}`);
        this.ctl.activate(`sq:${m.to}`);
        return { moved: false };
      }
      case 'all':
        this.lookAt = null;
        this.page = 0;
        return { moved: false };
      case 'move':
        this.promoStage = 0;
        this.ctl.activate(`sq:${this.from}`);
        this.ctl.activate(`sq:${val}`);
        return { moved: false };
      case 'promo':
        if (val === 'more') {
          this.promoStage = Math.min(2, this.promoStage + 1);
          return { moved: false };
        }
        this.promoStage = 0;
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
    if (ph === 'piece' && this.narrowed()) {
      // шаг назад по делению пополам
      this.narrow.ids.pop();
      return { moved: false };
    }
    if (ph === 'piece' && this.step === 'type' && this.boardHalf !== null) {
      // с четвертей половины — обратно к двум половинам доски
      this.boardHalf = null;
      return { moved: false };
    }
    if (this.gate && this.armed && ph === 'piece' && this.step === 'type') {
      // с четвертей — обратно к спокойной доске («Ходить», «Пауза», «Вернуть ход»)
      this.armed = false;
      return { moved: false };
    }
    if (ph === 'promo' && this.promoStage > 0) {
      this.promoStage--;
      return { moved: false };
    }
    if (ph === 'confirm' && this.ctl.promotion) {
      // ход с превращением: «Назад» — к выбору фигуры превращения, клетка остаётся
      const p = this.ctl.promotion;
      this.ctl.promotion = null;
      (this.ctl as unknown as { phase: string }).phase = 'promo';
      this.promoStage = p === 'q' ? 0 : p === 'n' ? 1 : 2;
      return { moved: false };
    }
    if (ph === 'confirm' || ph === 'promo') {
      // вернуться к выбору клетки для той же фигуры
      this.ctl.activate('btn:cancel');
      this.step = 'move';
      return { moved: false };
    }
    if (this.step === 'move' && this.destSector !== null) {
      this.destSector = null;
      if (this.autoDest) { this.destHalf = null; this.autoDest = false; }
      return { moved: false };
    }
    if (this.step === 'move' && this.destHalf !== null) {
      this.destHalf = null;
      return { moved: false };
    }
    if (this.step === 'move' && this.fromNear) {
      // обратно к фигурам рядом с тем же местом доски
      this.step = 'type';
      this.type = this.from = null;
      this.fromNear = false;
      this.lookAt = this.prevLook;
      return { moved: false };
    }
    if (this.step === 'move') {
      if (!this.skipped.piece) this.step = 'piece';
      else {
        this.step = 'type';
        this.type = null;
        this.sector = null;
        if (this.autoQuarter) { this.boardHalf = null; this.autoQuarter = false; }
      }
      this.from = null;
      this.skipped.piece = false;
      return { moved: false };
    }
    if (this.step === 'piece') {
      this.step = 'type';
      this.type = null;
      this.sector = null;
      // четверть выбралась сама — назад сразу к половинам доски
      if (this.autoQuarter) { this.boardHalf = null; this.autoQuarter = false; }
    }
    return { moved: false };
  }
}
