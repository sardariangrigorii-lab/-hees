import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { GameController } from '../src/game/controller';
import { TileFlow } from '../src/game/tiles';
import { chooseTileSize, headCanMove, tilesGeometry } from '../src/game/layout';
import { describeMove, grade, threatsTo } from '../src/game/explain';
import { analyse } from '../src/game/bot';
import { winStreak, type GameRecord } from '../src/profile';
import { DwellSelector } from '../src/gaze/dwell';

const make = (pgn?: string) => {
  const ctl = new GameController({ needsZoom: () => false }, pgn);
  return { ctl, flow: new TileFlow(ctl) };
};
const ids = (f: TileFlow) => f.tiles().options.map((t) => t.id);
const nav = (f: TileFlow) => f.tiles().nav.map((t) => t.id);

describe('автонастройка', () => {
  const g = tilesGeometry(1470, 860);
  it('точный взгляд — 6 плиток, средний — 4, плохой — по одной', () => {
    expect(chooseTileSize(40, g)).toBe(6);
    expect(chooseTileSize(100, g)).toBe(4);
    expect(chooseTileSize(400, g)).toBe(1);
  });
  it('голова: поворот меньше ~5° — неподвижна', () => {
    expect(headCanMove(0.03)).toBe(false);
    expect(headCanMove(0.3)).toBe(true);
  });
});

describe('плитки: размер страницы, пауза, отмена хода', () => {
  it('по 4 плитки — восемь пешек на двух страницах', () => {
    const { flow } = make();
    flow.perPage = 4;
    flow.activate('type:p');
    expect(ids(flow)).toHaveLength(4);
    flow.activate('more');
    expect(ids(flow)).toEqual(['piece:e2', 'piece:f2', 'piece:g2', 'piece:h2']);
  });

  it('на паузе: «Продолжить» всегда в нижнем ряду, новая партия — только после подтверждения', () => {
    const { ctl, flow } = make();
    flow.activate('type:n');
    flow.activate('piece:b1');
    flow.activate('move:c3');
    flow.activate('confirm');
    ctl.applyBotMove({ from: 'e7', to: 'e5' });
    flow.restart();
    flow.activate('pause');
    expect(nav(flow)[0]).toBe('resume');
    expect(ids(flow)).toContain('undo');
    flow.activate('more');
    expect(nav(flow)[0]).toBe('resume');
    expect(flow.activate('speed').action).toBe('speed');
    flow.activate('new');
    expect(ids(flow)).toEqual(['menu-main', 'new-yes']);
    expect(ctl.game.history()).toHaveLength(2);
    flow.activate('menu-main');
    flow.activate('undo');
    expect(ctl.game.history()).toHaveLength(0);
    expect(ctl.phase).toBe('piece');
  });

  it('перерыв предлагает медленнее и крупнее', () => {
    const { ctl, flow } = make();
    flow.openBreak({ reason: 'tired', slower: true, bigger: true });
    expect(ctl.phase).toBe('paused');
    // не больше 3 целей: одно облегчение (медленнее важнее крупнее)
    expect(ids(flow)).toEqual(['resume', 'slower', 'tune']);
    flow.activate('resume');
    expect(ctl.phase).toBe('piece');
  });

  it('совет можно выключить', () => {
    const { flow } = make();
    flow.suggest = { from: 'g1', to: 'f3' };
    expect(flow.tiles().options.find((t) => t.id === 'type:n')!.star).toBe(true);
    flow.showStar = false;
    expect(flow.tiles().options.find((t) => t.id === 'type:n')!.star).toBe(false);
  });
});

describe('слова для шахматиста', () => {
  it('ход чёрных и угроза', () => {
    const g = new Chess('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    const m = g.move('Nf6');
    expect(describeMove(g, m)).toBe('Чёрные: конь g8 → f6, угрожает пешке e4.');
  });
  it('незащищённая фигура под боем', () => {
    // слон c4 атакован пешкой d5 — дешевле слона
    const g = new Chess('4k3/8/8/3p4/2B5/8/8/4K3 w - - 0 1');
    expect(threatsTo(g, 'w').map((t) => t.square)).toEqual(['c4']);
  });
  it('разбор: подставить слона — ошибка', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const a = analyse(fen, { from: 'f1', to: 'a6' }, 3000)!;
    expect(grade(a.lossCp)).toBe('mistake');
    const ok = analyse(fen, { from: 'g1', to: 'f3' }, 3000)!;
    expect(grade(ok.lossCp)).not.toBe('mistake');
  });
});

describe('история и уровень', () => {
  it('три победы подряд на уровне', () => {
    const r = (result: GameRecord['result'], level = 2): GameRecord => ({ date: '', result, moves: 20, level });
    expect(winStreak([r('loss'), r('win'), r('stopped'), r('win'), r('win')], 2)).toBe(3);
    expect(winStreak([r('win'), r('draw')], 2)).toBe(0);
  });
});

describe('«думаю»', () => {
  it('пока взгляд на доске, плитка не выбирается и накопленное сбрасывается', () => {
    const d = new DwellSelector({ dwellMs: 1000, snapPx: 40, refractoryMs: 0, graceMs: 300 });
    d.setTargets([{ id: 'a', rect: { x: 600, y: 0, w: 200, h: 200 } }]);
    d.setIdle([{ x: 0, y: 0, w: 500, h: 500 }]);
    let t = 0;
    for (; t < 700; t += 33) d.update(t, { x: 700, y: 100 });
    expect(d.progress('a')).toBeGreaterThan(0.5);
    // короткий скачок на доску не сбивает выбор, долгий взгляд — «думаю»
    d.update(t, { x: 200, y: 200 });
    expect(d.state).not.toBe('thinking');
    for (const end = t + 700; t < end; t += 33) d.update(t, { x: 200, y: 200 });
    expect(d.state).toBe('thinking');
    expect(d.progress('a')).toBe(0);
    let fired = null;
    for (t += 33; t < 3000 && !fired; t += 33) fired = d.update(t, { x: 700, y: 100 });
    expect(fired?.id).toBe('a');
  });
});

describe('одно долгое смотрение не делает два выбора', () => {
  it('шумный взгляд на месте выбора не подтверждает ход сам', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    const d = new DwellSelector({ dwellMs: 700, snapPx: 40, refractoryMs: 1500, graceMs: 400, switchMs: 250, rearm: true });
    d.setTargets([{ id: 'move', rect: { x: 1056, y: 140, w: 368, h: 500 } }]);
    let t = 0;
    let fired = null;
    for (; t < 4000 && !fired; t += 33) fired = d.update(t, { x: 1100 + rnd() * 60, y: 300 + rnd() * 60 });
    expect(fired?.id).toBe('move');
    // следующий экран: «Подтвердить» на всю сетку, игрок продолжает смотреть туда же
    d.setTargets([{ id: 'confirm', rect: { x: 672, y: 140, w: 752, h: 500 } }]);
    d.reset(t, true);
    let again = null;
    for (const end = t + 8000; t < end && !again; t += 33) again = d.update(t, { x: 1100 + rnd() * 60, y: 300 + rnd() * 60 });
    expect(again).toBeNull();
    // перевёл взгляд — теперь можно подтвердить
    for (const end = t + 4000; t < end && !again; t += 33) again = d.update(t, { x: 850 + rnd() * 60, y: 450 + rnd() * 60 });
    expect(again?.id).toBe('confirm');
  });
});

describe('проверка аудита', () => {
  it('ходит только король — пауза всё равно есть', () => {
    const { flow } = make('[FEN "4k3/8/8/8/8/8/3p4/4K3 w - - 0 1"]\n[SetUp "1"]\n\n*');
    expect(flow.step).toBe('move');
    expect(nav(flow)).toContain('pause');
  });

  it('пауза на любом шаге: после «Продолжить» тот же шаг и та же фигура', () => {
    const { ctl, flow } = make();
    flow.activate('type:n');
    flow.activate('piece:g1');
    flow.activate('pause');
    expect(ctl.phase).toBe('paused');
    flow.activate('resume');
    expect(flow.step).toBe('move');
    expect(ids(flow)).toContain('move:f3');
    flow.activate('move:f3');
    expect(nav(flow)).toContain('pause');
    flow.activate('pause');
    flow.activate('resume');
    expect(ctl.phase).toBe('confirm');
    expect(flow.tiles().options[0].id).toBe('confirm');
  });

  it('бот не ответил — плитка «Повторить», ход игрока на месте', () => {
    const { ctl, flow } = make();
    flow.activate('type:n');
    flow.activate('piece:g1');
    flow.activate('move:f3');
    flow.activate('confirm');
    expect(ctl.phase).toBe('bot');
    flow.botFailed = true;
    expect(ids(flow)).toEqual(['retry-bot']);
    expect(flow.activate('retry-bot').action).toBe('retry-bot');
    expect(ctl.game.get('f3')?.type).toBe('n');
  });
});

describe('остальные замечания аудита', () => {
  it('связанный конь не угрожает ферзю; после снятия связки — угрожает', () => {
    const pinned = new Chess('4k3/4n3/8/5Q2/8/8/8/K3R3 w - - 0 1');
    expect(threatsTo(pinned, 'w').map((t) => t.square)).toEqual([]);
    const free = new Chess('4k3/4n3/8/5Q2/8/8/8/K7 w - - 0 1');
    expect(threatsTo(free, 'w').map((t) => t.square)).toEqual(['f5']);
  });

  it('книжная ориентация: доска сверху, плитки под ней на всю ширину', () => {
    const g = tilesGeometry(390, 844);
    expect(g.boardY).toBe(16);
    expect(g.sideY).toBeGreaterThan(g.boardY + g.S);
    expect(g.sideW).toBe(390 - 32);
    expect(g.S).toBeLessThanOrEqual(390 - 32);
  });

  it('разбор матующего хода даёт оценку', () => {
    const a = analyse('7k/8/5KQ1/8/8/8/8/8 w - - 0 1', { from: 'g6', to: 'g7' }, 2000)!;
    expect(a).not.toBeNull();
    expect(grade(a.lossCp)).toBe('good');
  });

  it('бот не ответил — пауза доступна', () => {
    const { ctl, flow } = make();
    flow.activate('type:n');
    flow.activate('piece:g1');
    flow.activate('move:f3');
    flow.activate('confirm');
    flow.botFailed = true;
    expect(nav(flow)).toContain('pause');
    flow.activate('pause');
    flow.activate('resume');
    expect(ctl.phase).toBe('bot');
    expect(ids(flow)).toEqual(['retry-bot']);
  });
});

describe('идея Олены: варианты рядом с местом взгляда на доске', () => {
  it('взгляд на королевский фланг — 4 фигуры рядом, затем ходы, «Назад» к ним же', () => {
    const { ctl, flow } = make();
    flow.lookAt = { x: 6.5, y: 7 }; // около g1
    const near = ids(flow);
    expect(near).toHaveLength(4);
    expect(near).toContain('piece:g1');
    expect(nav(flow)).toContain('all');
    flow.activate('piece:g1');
    expect(flow.step).toBe('move');
    expect(ids(flow)).toEqual(['move:f3', 'move:h3']);
    expect(nav(flow)).toContain('back');
    flow.activate('back');
    expect(flow.step).toBe('type');
    expect(ids(flow)).toEqual(near);
    flow.activate('all');
    expect(ids(flow)).toEqual(['type:p', 'type:n']);
    flow.activate('piece:g1'.replace('piece', 'type').replace(':g1', ':n'));
    expect(ctl.phase).toBe('piece');
  });

  it('«Подтвердить» требует удержания в полтора раза дольше', () => {
    const d = new DwellSelector({ dwellMs: 1000, snapPx: 40, refractoryMs: 0, graceMs: 400 });
    d.setTargets([{ id: 'confirm', rect: { x: 0, y: 0, w: 300, h: 300 }, scale: 1.5 }]);
    let t = 0;
    let f = null;
    for (; !f && t < 5000; t += 33) f = d.update(t, { x: 150, y: 150 });
    expect(t).toBeGreaterThan(1450);
  });
});

describe('крупный режим: доска по четвертям, плитки не мельче «Подтвердить»', () => {
  const big = (size: 4 | 1 = 4) => {
    const m = make();
    m.flow.big = true;
    m.flow.perPage = size;
    m.flow.restart();
    return m;
  };
  it('сначала четверть доски, потом её фигуры, ход, подтверждение', () => {
    const { ctl, flow } = big();
    expect(flow.pickingSector).toBe(true);
    // в начале ходят пешки и кони: обе нижние четверти
    expect(flow.sectors().map((s) => s.q)).toEqual([2, 3]);
    expect(ids(flow)).toEqual(['pause']);
    flow.activate('sector:3'); // королевский фланг
    expect(flow.pickingSector).toBe(false);
    const t = ids(flow);
    expect(t.length).toBeLessThanOrEqual(4);
    expect(t).toContain('back');
    // Кg1 и пешки e2..h2: 5 фигур — листание, конь первым
    expect(t).toContain('more');
    expect(t[0]).toBe('piece:g1');
    flow.activate('piece:g1');
    expect(ids(flow).sort()).toEqual(['back', 'move:f3', 'move:h3']);
    flow.activate('move:f3');
    expect(ctl.phase).toBe('confirm');
    expect(flow.tiles().options.map((x) => [x.id, !!x.wide])).toEqual([['confirm', true], ['back', true]]);
    flow.activate('back');
    expect(ids(flow)).toContain('move:f3');
  });
  it('у ферзя много ходов в разные стороны — сначала четверть, куда идти', () => {
    const { flow } = big();
    const c = new Chess('4k3/8/8/8/3Q4/8/8/4K3 w - - 0 1');
    const m = make(c.pgn());
    m.flow.big = true;
    m.flow.perPage = 4;
    m.flow.restart();
    void flow;
    m.flow.activate('sector:2'); // ферзь d4 и король e1 — в разных четвертях
    if (m.flow.step === 'piece') m.flow.activate('piece:d4');
    expect(m.flow.from).toBe('d4');
    expect(m.flow.pickingSector).toBe(true);
    // ходы во все 4 четверти: сначала половина доски (2 цели), потом четверть в ней
    expect(m.flow.sectors().map((x) => x.q)).toEqual([10, 11]);
    m.flow.activate('sector:11');
    expect(m.flow.sectors().map((x) => x.q)).toEqual([1, 3]);
    m.flow.activate('sector:1');
    expect(m.flow.pickingSector).toBe(false);
    const t = ids(m.flow);
    expect(t.length).toBeLessThanOrEqual(4);
    expect(t.filter((x) => x.startsWith('move:')).every((x) => ['e', 'f', 'g', 'h'].includes(x[5]) && Number(x[6]) >= 5)).toBe(true);
    m.flow.activate('back');
    expect(m.flow.sectors().map((x) => x.q)).toEqual([1, 3]);
    m.flow.activate('back');
    expect(m.flow.sectors().map((x) => x.q)).toEqual([10, 11]);
  });
  it('при любом шаге и размере — не больше 4 плиток (по одной — не больше 3)', () => {
    for (const size of [4, 1] as const) {
      const { flow } = big(size);
      const cap = size === 4 ? 4 : 3;
      const check = () => expect(flow.tiles().options.length + flow.tiles().nav.length).toBeLessThanOrEqual(cap);
      check();
      flow.activate('sector:2');
      check();
      flow.activate('pause');
      check();
      for (let i = 0; i < 6; i++) {
        flow.activate('more');
        check();
      }
    }
  });
});

describe('вероятные ходы и «Вернуть ход» на виду', () => {
  const mk = (pgn?: string, edges = true) => {
    const m = make(pgn);
    m.flow.big = true;
    m.flow.perPage = 4;
    m.flow.edges = edges;
    m.flow.showLikelyTiles = true;
    return m;
  };
  it('на доске четверти, справа 2 лучших хода; выбор хода — сразу подтверждение на весь блок', () => {
    const { ctl, flow } = mk();
    flow.likely = [{ from: 'e2', to: 'e4' }, { from: 'g1', to: 'f3' }, { from: 'd2', to: 'd4' }];
    flow.restart();
    expect(ids(flow)).toEqual(['likely:0', 'likely:1']);
    expect(flow.pickingSector).toBe(true);
    expect(flow.edgeTargets()).toMatchObject({ pause: true, back: false });
    flow.activate('likely:1');
    expect(ctl.phase).toBe('confirm');
    // «Подтвердить» — свет вдоль правого края, в середине плиток нет
    expect(ids(flow)).toEqual([]);
    expect(flow.edgeTargets()).toMatchObject({ pause: true, back: true, confirm: true, more: false });
    flow.activate('back');
    expect(flow.from).toBe('g1');
    expect(ids(flow)).toContain('move:f3');
  });
  it('при слежении: «Ходить» включает четверти, потом фигуры делятся пополам, большой «Назад»', () => {
    const { flow } = mk();
    flow.edges = false;
    flow.twoPer = true;
    flow.gate = true;
    flow.restart();
    expect(flow.awaitGo).toBe(true);
    expect(ids(flow)).toContain('go');
    flow.activate('go');
    expect(flow.awaitGo).toBe(false);
    flow.activate('sector:3'); // правый нижний угол белых: 5 фигур могут ходить
    // деление пополам: 2 группы и большой «Назад»
    expect(ids(flow)).toEqual(['grp:0', 'grp:1', 'back']);
    const g0 = flow.groups[0].squares.length, g1 = flow.groups[1].squares.length;
    expect(g0 + g1).toBe(5);
    expect(g0).toBeGreaterThanOrEqual(g1);
    flow.activate('grp:0');
    let guard = 0;
    while (ids(flow).includes('grp:0') && guard++ < 4) flow.activate('grp:0');
    const pieces = ids(flow).filter((x) => x.startsWith('piece:'));
    expect(pieces.length).toBeGreaterThanOrEqual(1);
    expect(pieces.length).toBeLessThanOrEqual(2);
    // «Назад» — на шаг деления назад, потом к четвертям
    flow.activate('back');
    expect(ids(flow)).toContain('grp:0');
  });
  it('в четверти первой идёт фигура с лучшим ходом, и её лучший ход — первым', () => {
    const { flow } = mk();
    flow.likely = [{ from: 'f2', to: 'f4' }, { from: 'g1', to: 'h3' }];
    flow.restart();
    flow.activate('sector:3');
    expect(ids(flow)[0]).toBe('piece:f2');
    expect(ids(flow)[1]).toBe('piece:g1');
    flow.activate('piece:g1');
    expect(ids(flow)[0]).toBe('move:h3');
  });
  it('после ответа чёрных видна «Вернуть ход»', () => {
    const { ctl, flow } = mk('1. e4 e5');
    flow.likely = [{ from: 'g1', to: 'f3' }, { from: 'd2', to: 'd4' }];
    flow.restart();
    expect(ids(flow)).toEqual(['likely:0', 'undo']);
    flow.activate('undo');
    expect(ctl.game.history().length).toBe(0);
  });
  it('без полосок по краям «Назад» и «Пауза» — плитками, как раньше', () => {
    const { ctl, flow } = mk(undefined, false);
    flow.restart();
    flow.activate('sector:3');
    flow.activate('piece:g1');
    flow.activate('move:f3');
    expect(ctl.phase).toBe('confirm');
    expect(ids(flow)).toEqual(['confirm', 'back']);
  });
});

describe('слежение: на экране не больше 3 целей со светом', () => {
  // как в игре: крупный режим, деление пополам, «Ходить»
  const pursuit = (pgn?: string) => {
    const m = make(pgn);
    m.flow.big = true;
    m.flow.perPage = 4;
    m.flow.twoPer = true;
    m.flow.gate = true;
    m.flow.restart();
    return m;
  };
  /** цели экрана: плитки и (если выбирается четверть) части доски */
  const targets = (flow: TileFlow) => {
    const t = flow.tiles();
    const board = flow.big && !flow.awaitGo && flow.pickingSector ? flow.sectors().length : 0;
    return t.options.length + t.nav.length + board;
  };
  it('середина партии: фигуры во всех четвертях — сначала половина доски', () => {
    const { flow } = pursuit(new Chess('r3k2r/ppp2ppp/2n5/3QN3/2B1P3/8/PPP2PPP/R1B1K2R w KQkq - 0 1').pgn());
    flow.activate('go');
    expect(flow.sectors().map((x) => x.q)).toEqual([10, 11]);
    expect(targets(flow)).toBeLessThanOrEqual(3);
    flow.activate('sector:10');
    expect(targets(flow)).toBeLessThanOrEqual(3);
    flow.activate('back');
    expect(flow.sectors().map((x) => x.q)).toEqual([10, 11]);
  });
  it('пауза, «Ещё», подтверждение новой партии и перерыв', () => {
    const { flow } = pursuit();
    flow.activate('pause');
    for (let i = 0; i < 8; i++) {
      expect(targets(flow)).toBeLessThanOrEqual(3);
      flow.activate('more');
    }
    flow.menu = 'main';
    flow.activate('new');
    expect(targets(flow)).toBeLessThanOrEqual(3);
    flow.activate('menu-main');
    flow.activate('resume');
    flow.openBreak({ reason: 'tired', slower: true, bigger: true });
    expect(targets(flow)).toBeLessThanOrEqual(3);
  });
  it('в паузе игрока — главное; редкие настройки у помощника', () => {
    const { flow } = pursuit();
    flow.activate('pause');
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      flow.tiles().options.forEach((t) => seen.add(t.id));
      flow.activate('more');
    }
    for (const id of ['new', 'level', 'hints', 'speed', 'sound', 'resume']) expect(seen.has(id)).toBe(true);
    for (const id of ['size', 'side', 'blink', 'recal']) expect(seen.has(id)).toBe(false);
  });
  it('1–2 варианта тоже отмечены синим и оранжевым', () => {
    const { flow } = pursuit();
    flow.activate('go');
    flow.activate('sector:2');
    // дошли до вариантов, где их 1–2: у каждого есть цвет группы, и он же на доске
    for (let i = 0; i < 4 && flow.step !== 'move'; i++) {
      const g = flow.tiles().options.find((t) => t.id.startsWith('grp:') || t.id.startsWith('piece:'));
      if (!g) break;
      flow.activate(g.id);
    }
    const opts = flow.tiles().options.filter((t) => t.id !== 'back');
    expect(opts.every((t) => t.group === 0 || t.group === 1)).toBe(true);
    expect(flow.groups.length).toBe(opts.length);
  });
});
