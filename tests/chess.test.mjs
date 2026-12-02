// Move generation must match the reference perft counts exactly.
import test from 'node:test';
import assert from 'node:assert/strict';
import {legalMoves, applyMove, createGame} from '../site/chess.js';
import {fromFen} from './fen.mjs';

const perft = (s, d) => d === 1 ? legalMoves(s).length : legalMoves(s).reduce((n, m) => n + perft(applyMove(s, m), d - 1), 0);
const cases = [
  ['начальная позиция', null, [20, 400, 8902]],
  ['Kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039]],
  ['позиция 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812]],
  ['позиция 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['позиция 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486]],
];
for (const [name, fen, expected] of cases) {
  test('perft: ' + name, () => {
    const s = fen ? fromFen(fen) : createGame();
    expected.forEach((e, i) => assert.equal(perft(s, i + 1), e, 'глубина ' + (i + 1)));
  });
}
