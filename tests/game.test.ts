import { describe, expect, it } from 'vitest';
import { GameController, quadrantOf, squaresOfQuadrant } from '../src/game/controller';
import { chooseMove } from '../src/game/bot';

const noZoom = { needsZoom: () => false };
const alwaysZoom = { needsZoom: () => true };

describe('четверти доски', () => {
  it('нумерует четверти', () => {
    expect(quadrantOf('a8')).toBe(0);
    expect(quadrantOf('h8')).toBe(1);
    expect(quadrantOf('b1')).toBe(2);
    expect(quadrantOf('h1')).toBe(3);
    expect(squaresOfQuadrant(2)).toContain('d4');
    expect(squaresOfQuadrant(2)).toHaveLength(16);
  });
});

describe('ход b1–c3 с подтверждением', () => {
  it('без увеличения', () => {
    const g = new GameController(noZoom);
    expect(g.targets()).toContain('sq:b1');
    expect(g.targets()).not.toContain('sq:e1'); // у короля нет ходов
    g.activate('sq:b1');
    expect(g.phase).toBe('dest');
    expect(g.targets().filter((t) => t.startsWith('sq:')).sort()).toEqual(['sq:a3', 'sq:c3']);
    g.activate('sq:c3');
    expect(g.phase).toBe('confirm');
    expect(g.game.get('c3')).toBeUndefined(); // до подтверждения фигура не ходит
    g.activate('btn:change'); // передумал один раз
    expect(g.phase).toBe('dest');
    g.activate('sq:c3');
    const r = g.activate('btn:confirm');
    expect(r.moved).toBe(true);
    expect(g.game.get('c3')?.type).toBe('n');
    expect(g.phase).toBe('bot');
  });

  it('с увеличением: сначала четверть, потом клетка', () => {
    const g = new GameController(alwaysZoom);
    expect(g.targets()).toEqual(['quad:2', 'quad:3', 'btn:pause']);
    g.activate('quad:2');
    expect(g.targets()).toContain('sq:b1');
    expect(g.targets()).not.toContain('sq:g1');
    expect(g.targets()).toContain('btn:back');
    g.activate('sq:b1');
    // a3 и c3 в одной четверти — увеличение сразу, без выбора четверти
    expect(g.zoom).toBe(2);
    expect(g.targets()).toEqual(['sq:a3', 'sq:c3', 'btn:cancel']);
  });
});

describe('бот', () => {
  it('забирает висящего ферзя', () => {
    const fen = 'rnb1kbnr/pppp1ppp/8/4p3/3qP3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 0 1';
    // ход чёрных, белый ферзь не висит — проверим, что бот вообще отвечает легальным ходом
    expect(chooseMove(fen, 2)).not.toBeNull();
    const hanging = 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 0 1';
    // ферзь h5 не под боем пешкой; ставим позицию, где ферзь на f6 бьётся пешкой g7
    const take = 'rnbqkbnr/pppp1ppp/5Q2/4p3/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 0 1';
    expect(chooseMove(take, 2)!.to).toBe('f6');
    expect(chooseMove(hanging, 1)).not.toBeNull();
  });
  it('ставит мат в один ход', () => {
    // чёрные: Qh4# после 1.f3 e5 2.g4
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2';
    expect(chooseMove(fen, 2)!.san).toBe('Qh4#');
  });
});
