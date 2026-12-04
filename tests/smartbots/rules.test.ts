import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { drawStatus } from '../../src/smartbots/rules';
describe('Момент объявления ничьей', () => {
  it('три повторения дают право заявить, пять завершают игру', () => {
    const game = new Chess();
    const cycle = () => ['Nf3','Nf6','Ng1','Ng8'].forEach(s => game.move(s));
    cycle(); cycle();
    expect(drawStatus(game)).toEqual({claim:'Троекратное повторение позиции'});
    cycle(); cycle();
    expect(drawStatus(game)).toEqual({automatic:'Пятикратное повторение позиции'});
  });
  it('50 ходов дают право заявить, 75 завершают игру', () => {
    const fen = '6k1/8/8/8/8/8/R7/6K1 w - - ';
    expect(drawStatus(new Chess(fen+'100 52')).claim).toBeTruthy();
    expect(drawStatus(new Chess(fen+'150 77')).automatic).toBeTruthy();
  });
});
