import { describe, expect, it } from 'vitest';
import { GameController } from '../src/game/controller';
import { TileFlow } from '../src/game/tiles';

const make = (pgn?: string) => {
  const ctl = new GameController({ needsZoom: () => false }, pgn);
  return { ctl, flow: new TileFlow(ctl) };
};
const ids = (f: TileFlow) => f.tiles().options.map((t) => t.id);
const nav = (f: TileFlow) => f.tiles().nav.map((t) => t.id);

describe('ход плитками', () => {
  it('конь b1–c3: вид → какой → куда → подтвердить, с одним «Назад»', () => {
    const { ctl, flow } = make();
    expect(ids(flow)).toEqual(['type:p', 'type:n']);
    expect(nav(flow)).toEqual(['pause']);
    flow.activate('type:n');
    expect(ids(flow)).toEqual(['piece:b1', 'piece:g1']);
    flow.activate('piece:b1');
    expect(ids(flow)).toEqual(['move:a3', 'move:c3']);
    flow.activate('move:c3');
    expect(ctl.phase).toBe('confirm');
    expect(ctl.game.get('c3')).toBeUndefined();
    flow.activate('back');
    expect(ctl.phase).toBe('piece');
    expect(ids(flow)).toEqual(['move:a3', 'move:c3']);
    flow.activate('move:c3');
    const r = flow.activate('confirm');
    expect(r.moved).toBe(true);
    expect(ctl.game.get('c3')?.type).toBe('n');
  });

  it('восемь пешек — две страницы, «Ещё» листает', () => {
    const { flow } = make();
    flow.activate('type:p');
    expect(ids(flow)).toHaveLength(6);
    expect(nav(flow)).toContain('more');
    flow.activate('more');
    expect(ids(flow)).toEqual(['piece:g2', 'piece:h2']);
  });

  it('единственная фигура выбирается без лишнего шага, взятие подписано', () => {
    // у белых только король может ходить
    const { flow } = make('[FEN "4k3/8/8/8/8/8/3p4/4K3 w - - 0 1"]\n[SetUp "1"]\n\n*');
    expect(flow.step).toBe('move');
    const t = flow.tiles().options.find((x) => x.id === 'move:d2')!;
    expect(t.label).toBe('× d2');
    expect(t.sub).toContain('бьёт пешку');
  });
});
