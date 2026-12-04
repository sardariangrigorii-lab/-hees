import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { SmartBot, applyTopP } from '../../src/smartbots/bot';
import type { AnalyseOpts, Analysis, Engine } from '../../src/smartbots/engine';
import { MATE, parseInfo } from '../../src/smartbots/engine';
import { LEVELS, humanParams, nearestLevel, relativeTag } from '../../src/smartbots/levels';
import { PERSONAS, personaById } from '../../src/smartbots/personas';
import { START_RATING, updateRating } from '../../src/smartbots/rating';
import { applyTaskResult, resolveOpponent, startAssignment } from '../../src/smartbots/resolve';
import { decodeAssignment, encodeAssignment, newProfile, type Assignment } from '../../src/smartbots/store';
import { makeHint } from '../../src/smartbots/coach';
import { mulberry32 } from '../../src/smartbots/rng';

const VAL: Record<string, number> = { p: 100, n: 300, b: 320, r: 500, q: 900, k: 0 };
function material(c: Chess, side: 'w' | 'b') {
  let s = 0;
  for (const row of c.board()) for (const p of row) if (p) s += (p.color === side ? 1 : -1) * VAL[p.type];
  return s;
}
/** Фейковый движок: оценка = материал после хода и лучшего ответа (2 полухода). */
class FakeEngine implements Engine {
  calls: AnalyseOpts[] = [];
  async analyse(fen: string, opts: AnalyseOpts): Promise<Analysis> {
    this.calls.push(opts);
    const c = new Chess(fen);
    const me = c.turn();
    let moves = c.moves({ verbose: true });
    if (opts.searchMoves) moves = moves.filter((m) => opts.searchMoves!.includes(`${m.from}${m.to}${m.promotion ?? ''}`));
    const lines = moves.map((m) => {
      const a = new Chess(m.after);
      if (a.isCheckmate()) return { move: `${m.from}${m.to}${m.promotion ?? ''}`, cp: MATE - 10, mate: 1, pv: [] };
      let worst = material(a, me);
      for (const r of a.moves({ verbose: true })) worst = Math.min(worst, material(new Chess(r.after), me));
      return { move: `${m.from}${m.to}${m.promotion ?? ''}`, cp: worst, pv: [] };
    }).sort((x, y) => y.cp - x.cp).slice(0, opts.multiPv ?? 1);
    return { lines, bestmove: lines[0]?.move ?? '' };
  }
}

const cfg = (levelId: number, persona = 'professor', seed = 1) => ({
  levelId, persona: personaById(persona), seed, playerElo: 800, speed: 'fast' as const, softHand: false,
});

describe('уровни', () => {
  it('20 уровней по возрастанию силы', () => {
    expect(LEVELS).toHaveLength(20);
    for (let i = 1; i < LEVELS.length; i++) expect(LEVELS[i].targetElo).toBeGreaterThan(LEVELS[i - 1].targetElo);
  });
  it('модель человека: слабее → мельче и «горячее»', () => {
    expect(humanParams(300).depth).toBeLessThan(humanParams(2400).depth);
    expect(humanParams(300).tauCp).toBeGreaterThan(humanParams(2400).tauCp);
  });
  it('рекомендация уровня и метки', () => {
    expect(nearestLevel(700).targetElo).toBeGreaterThan(500);
    expect(relativeTag(1000, 1000)).toBe('Ваш уровень');
    expect(relativeTag(1500, 1000)).toBe('Очень сложно');
  });
});

describe('бот', () => {
  it('всегда отвечает легальным ходом на всех уровнях', async () => {
    const eng = new FakeEngine();
    for (const l of LEVELS) {
      const bot = new SmartBot(eng, cfg(l.id, PERSONAS[l.id % 7].id, l.id));
      const c = new Chess('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
      const mv = await bot.getMove({ fen: c.fen(), history: [], fromStart: false });
      expect(c.moves({ verbose: true }).some((m) => `${m.from}${m.to}${m.promotion ?? ''}` === mv.uci)).toBe(true);
      expect(mv.thinkMs).toBeGreaterThan(0);
    }
  });
  it('сильный бот забирает подставленного ферзя', async () => {
    const fen = 'rnb1kbnr/pppp1ppp/8/4p1q1/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 1 3';
    let took = 0;
    for (let s = 1; s <= 10; s++) {
      const bot = new SmartBot(new FakeEngine(), cfg(14, 'professor', s));
      const mv = await bot.getMove({ fen, history: [], fromStart: false });
      if (mv.uci === 'c1g5') took++;
    }
    expect(took).toBeGreaterThanOrEqual(9);
  });
  it('один и тот же seed — одинаковые ходы', async () => {
    const fen = new Chess().fen();
    const a = await new SmartBot(new FakeEngine(), cfg(5, 'chaos', 42)).getMove({ fen, history: [], fromStart: false });
    const b = await new SmartBot(new FakeEngine(), cfg(5, 'chaos', 42)).getMove({ fen, history: [], fromStart: false });
    expect(a.uci).toBe(b.uci);
  });
  it('дебютная книга персонажа из начальной позиции', async () => {
    const bot = new SmartBot(new FakeEngine(), cfg(8, 'professor'));
    const mv = await bot.getMove({ fen: new Chess().fen(), history: [], fromStart: true });
    expect(mv.source).toBe('book');
  });
  it('уровень 20 — полная сила без ограничения Elo', async () => {
    const eng = new FakeEngine();
    const bot = new SmartBot(eng, cfg(20));
    await bot.getMove({ fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', history: [], fromStart: false });
    expect(eng.calls.at(-1)?.limitElo).toBeUndefined();
  });
  it('top-p оставляет сумму 1', () => {
    const r = applyTopP([0.5, 0.3, 0.15, 0.05], 0.8);
    expect(r.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(r[3]).toBe(0);
  });
});

describe('движок и тренер', () => {
  it('разбирает строки UCI', () => {
    const p = parseInfo('info depth 12 seldepth 18 multipv 2 score cp -35 nodes 1 pv e7e5 g1f3');
    expect(p?.multipv).toBe(2);
    expect(p?.cp).toBe(-35);
    expect(p?.move).toBe('e7e5');
    expect(parseInfo('info depth 5 multipv 1 score mate 2 pv d1h5')?.mate).toBe(2);
  });
  it('подсказка про мат', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const h = makeHint(fen, { move: 'f3f7', cp: MATE - 10, mate: 1, pv: [] });
    expect(h?.motif).toBe('mate');
    expect(h?.san).toBe('Qxf7#');
  });
});

describe('рейтинг', () => {
  it('победа над сильным повышает, поражение от слабого понижает', () => {
    expect(updateRating(START_RATING, 0, 900, 1, null).r).toBeGreaterThan(700);
    expect(updateRating(START_RATING, 0, 500, 0, null).r).toBeLessThan(700);
  });
  it('одна партия не роняет больше чем на 25 из-за качества ходов', () => {
    const r = { r: 1200, rd: 60, vol: 0.06 };
    expect(updateRating(r, 30, 1200, 0.5, 400).r).toBeGreaterThan(1200 - 26);
  });
});

describe('задания тренера', () => {
  const a: Assignment = { id: 't1', title: 'Серия', coach: 'Ирина', type: 'series', games: 3, needPoints: 2, relative: 150, persona: 'beton', color: 'b', help: false };
  it('ссылка кодируется и читается с кириллицей', () => {
    expect(decodeAssignment(encodeAssignment(a))).toEqual(a);
    expect(decodeAssignment('мусор')).toBeNull();
  });
  it('задание фиксирует соперника и блокирует поля', () => {
    const p = newProfile();
    const t = startAssignment(a, p);
    const o = resolveOpponent({ profile: p, task: t, today: '2026-12-04' });
    expect(o.personaId).toBe('beton');
    expect(o.color).toBe('b');
    expect(o.help).toBe('solo');
    expect(o.locks).toEqual(expect.arrayContaining(['level', 'persona', 'color', 'help']));
    expect(o.source).toBe('assignment');
  });
  it('статус: выполнено по очкам, провалено по числу партий', () => {
    let t = startAssignment(a, newProfile());
    t = applyTaskResult(t, 'g1', 1);
    t = applyTaskResult(t, 'g2', 1);
    expect(t.status).toBe('done');
    let f = startAssignment(a, newProfile());
    for (const g of ['a', 'b', 'c']) f = applyTaskResult(f, g, 0);
    expect(f.status).toBe('failed');
  });
  it('без задания — свободная игра с рекомендацией', () => {
    const o = resolveOpponent({ profile: newProfile(), today: '2026-12-04' });
    expect(o.source).toBe('free');
    expect(o.locks).toEqual([]);
  });
});

it('ГСЧ детерминирован', () => {
  const r1 = mulberry32(7), r2 = mulberry32(7);
  expect([r1(), r1()]).toEqual([r2(), r2()]);
});
