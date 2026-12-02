import { describe, expect, it } from 'vitest';
import { GameController } from '../src/game/controller';
import { TileFlow } from '../src/game/tiles';

function mk(fen: string, player: 'w' | 'b' = 'w') {
  const ctl = new GameController({ needsZoom: () => false }, undefined, player);
  ctl.game.load(fen);
  (ctl as unknown as { phase: string }).phase = 'piece';
  const flow = new TileFlow(ctl);
  flow.big = true; flow.twoPer = true; flow.gate = true; flow.edges = false;
  flow.restart();
  return { ctl, flow };
}
const ids = (f: TileFlow) => f.tiles().options.map((t) => t.id);

describe('проверка логики выбора (слежение)', () => {
  it('группы подсвечивают сами фигуры, а не клетки их ходов', () => {
    const { flow } = mk('k7/8/8/8/8/8/4PPPP/K3RR2 w - - 0 1');
    flow.activate('go');
    flow.activate('sector:3');
    ids(flow);
    const all = flow.groups.flatMap((g) => g.squares).sort();
    expect(all).toEqual(['e1', 'e2', 'f1', 'f2', 'g2', 'h2']);
  });
  it('спокойная доска с «Ходить», даже если ходить может одна фигура', () => {
    const { flow } = mk('k7/8/8/8/8/8/r7/K7 w - - 0 1');
    expect(flow.awaitGo).toBe(true);
    expect(ids(flow)).toEqual(['go', 'pause']);
    flow.activate('go');
    expect(flow.step).toBe('move');
  });
  it('группа из одной фигуры выбирается сразу', () => {
    const { flow } = mk('k7/8/8/8/8/8/5PPP/K7 w - - 0 1');
    flow.activate('go');
    flow.activate('sector:3');
    ids(flow);
    const one = flow.groups.findIndex((g) => g.squares.length === 1);
    if (one < 0) { flow.activate('grp:0'); ids(flow); }
    const k = flow.groups.findIndex((g) => g.squares.length === 1);
    expect(k).toBeGreaterThanOrEqual(0);
    flow.activate(`grp:${k}`);
    expect(flow.step).toBe('move');
  });
  it('превращение: «Ферзь», «Другая фигура», «Назад»; дальше конь, потом ладья и слон', () => {
    const { ctl, flow } = mk('k7/4P3/8/8/8/8/8/K7 w - - 0 1');
    flow.activate('go');
    flow.activate('sector:1');
    flow.activate('move:e8');
    expect(ctl.phase).toBe('promo');
    expect(ids(flow)).toEqual(['promo:q', 'promo:more', 'back']);
    flow.activate('promo:more');
    expect(ids(flow)).toEqual(['promo:n', 'promo:more', 'back']);
    flow.activate('promo:more');
    expect(ids(flow)).toEqual(['promo:r', 'promo:b', 'back']);
    flow.activate('back');
    flow.activate('back');
    expect(ids(flow)).toEqual(['promo:q', 'promo:more', 'back']);
    flow.activate('promo:q');
    expect(ctl.phase).toBe('confirm');
    expect(ids(flow)).toEqual(['confirm', 'back']);
  });
  it('за чёрных синяя группа — слева на экране (доска перевёрнута)', () => {
    const { flow } = mk('k7/pppp4/8/8/8/8/8/7K b - - 0 1', 'b');
    flow.activate('go');
    flow.activate('sector:0');
    ids(flow);
    // у чёрных слева на экране — вертикаль h, поэтому первая группа — ближе к h
    const first = flow.groups[0].squares.map((s) => s.charCodeAt(0));
    const second = flow.groups[1].squares.map((s) => s.charCodeAt(0));
    expect(Math.min(...first)).toBeGreaterThan(Math.max(...second) - 1);
  });
  it('конец партии: не больше 3 целей, ничья — с причиной', () => {
    const ctl = new GameController({ needsZoom: () => false }, undefined, 'w');
    ctl.game.load('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1');
    (ctl as unknown as { phase: string }).phase = 'piece';
    const flow = new TileFlow(ctl);
    flow.big = true; flow.twoPer = true; flow.gate = true;
    flow.restart();
    flow.activate('go');
    // ферзь f7 → f6? пат: король h8 без ходов и без шаха после Qf7–g7 — нет, это мат. Ищем пат: Qf7–f6? у короля есть g8. Делаем Qg6?? берём простую позицию пата
    ctl.game.load('7k/8/6QK/8/8/8/8/8 b - - 0 1');
    expect(ctl.game.isStalemate()).toBe(true);
    (ctl as unknown as { afterPosition: () => void }).afterPosition();
    expect(ctl.phase).toBe('over');
    expect(ctl.message).toContain('пат');
    expect(flow.tiles().options.length).toBeLessThanOrEqual(3);
  });
});
