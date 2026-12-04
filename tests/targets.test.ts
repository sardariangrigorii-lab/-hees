import { describe, expect, it } from 'vitest';
import { CAREFUL_IDS, framePathAt, lightSpeed, MAX_LIGHT_SPEED, sharedPeriod } from '../src/gaze/targets';
import { chooseMove } from '../src/game/bot';
import { Chess } from 'chess.js';

describe('огонёк не быстрее 200 px/с', () => {
  it('общий период: ни на одном блоке свет не быстрее выбранной скорости', () => {
    // «Назад» во всю ширину под доской и маленькие четверти — как на экране выбора
    for (const sizes of [[[480, 180], [300, 300], [300, 300]], [[900, 200], [200, 200]], [[400, 400]], [[1200, 220], [380, 380], [380, 380]]]) {
      for (const speed of [140, MAX_LIGHT_SPEED]) {
        const f = sizes.map(([w, h]) => framePathAt({ width: w, height: h }, 9, speed));
        const period = sharedPeriod(f.map((x) => x.periodMs));
        for (const x of f) expect(lightSpeed(x, period)).toBeLessThanOrEqual(speed + 1e-6);
      }
    }
  });
});

describe('осторожные команды', () => {
  it('всё, что стирает партию или запускает настройку, выбирается только у самой кнопки', () => {
    for (const id of ['back', 'confirm', 'undo', 'new', 'new-yes', 'color', 'level-up', 'recal', 'tune']) expect(CAREFUL_IDS.has(id)).toBe(true);
  });
});

describe('бот и ничьи', () => {
  it('с ферзём лишним не повторяет позицию в третий раз (история партии доходит до бота)', () => {
    const g = new Chess('7k/8/8/8/8/8/8/K2Q4 w - - 0 1');
    for (const m of ['Qd2', 'Kg8', 'Qd1', 'Kh8', 'Qd2', 'Kg8']) g.move(m);
    // Qd1 сейчас даёт чёрным повторение (Kh8 — та же позиция в третий раз)
    for (let i = 0; i < 10; i++) {
      const m = chooseMove(g.fen(), 2, Math.random, 400, g.pgn())!;
      expect(m.from + m.to).not.toBe('d2d1');
    }
    // испорченная история — бот ходит по позиции
    expect(chooseMove(g.fen(), 1, Math.random, 200, 'мусор')).not.toBeNull();
  });
});
