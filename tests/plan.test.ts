import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { GameController } from '../src/game/controller';
import { TileFlow } from '../src/game/tiles';
import { chooseTileSize, headCanMove, tilesGeometry } from '../src/game/layout';
import { describeMove, grade, threatsTo } from '../src/game/explain';
import { analyse, chooseMove } from '../src/game/bot';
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
    expect(ids(flow)).toEqual(['resume', 'slower', 'bigger', 'recal', 'later']);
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

describe('второй отчёт: бот', () => {
  it('с лишним ферзём не соглашается на ничью по правилу 50 ходов', () => {
    for (const lvl of [1, 2, 3] as const) {
      const m = chooseMove('3q2k1/p7/8/8/8/8/8/2K5 b - - 99 60', lvl, () => 0, 3000)!;
      const g = new Chess('3q2k1/p7/8/8/8/8/8/2K5 b - - 99 60');
      g.move({ from: m.from, to: m.to, promotion: m.promotion });
      expect(g.isDraw()).toBe(false);
    }
  });
  it('укладывается во время', () => {
    const t0 = performance.now();
    chooseMove('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, () => 0, 300);
    expect(performance.now() - t0).toBeLessThan(700);
  });
});

describe('второй отчёт: управление', () => {
  const T1 = [{ id: 'confirm', rect: { x: 640, y: 0, w: 400, h: 400 } }];
  it('после 8 секунд без кадров первый кадр не завершает старое удержание', () => {
    for (const settleMs of [0, 1000]) {
      const d = new DwellSelector({ dwellMs: 2000, snapPx: 40, refractoryMs: 0, graceMs: 400, settleMs });
      d.setTargets(T1);
      let t = 0;
      for (; d.progress('confirm') < 0.92; t += 33) d.update(t, { x: 800, y: 200 });
      expect(d.progress('confirm')).toBeLessThan(1);
      t += 8000; // кадров нет вовсе
      expect(d.update(t, { x: 800, y: 200 })).toBeNull();
      expect(d.progress('confirm')).toBe(0);
    }
  });

  it('у края доски соседняя плитка не притягивает взгляд', () => {
    const d = new DwellSelector({ dwellMs: 700, snapPx: 40, refractoryMs: 0, graceMs: 400 });
    d.setTargets([{ id: 'type:p', rect: { x: 640, y: 100, w: 300, h: 200 } }]);
    d.setIdle([{ x: 16, y: 64, w: 600, h: 600 }]);
    let fired = null;
    for (let t = 0; t < 4000 && !fired; t += 33) fired = d.update(t, { x: 612, y: 200 });
    expect(fired).toBeNull();
    expect(d.state).toBe('thinking');
  });

  it('моргание не проходит во время защитной паузы', () => {
    const d = new DwellSelector({ dwellMs: 700, snapPx: 40, refractoryMs: 1500, graceMs: 400, rearm: true });
    d.setTargets(T1);
    let t = 0;
    let f = null;
    for (; !f; t += 33) f = d.update(t, { x: 800, y: 200 });
    for (const end = t + 600; t < end; t += 33) d.update(t, { x: 800, y: 200 });
    expect(d.canSelect('confirm')).toBe(false); // идёт пауза после выбора
    for (const end = t + 2000; t < end; t += 33) d.update(t, { x: 800, y: 200 });
    expect(d.canSelect('confirm')).toBe(false); // взгляд не уходил с места выбора
  });
});
