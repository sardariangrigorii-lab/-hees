// Бот считает ход в отдельном потоке, чтобы не останавливать отслеживание взгляда.
import { analyse, chooseMove, topMoves } from './bot';

type Req =
  | { id: number; kind?: 'move'; fen: string; level: 1 | 2 | 3; timeMs?: number }
  | { id: number; kind: 'analyse'; fen: string; played: { from: string; to: string; promotion?: string } }
  | { id: number; kind: 'top'; fen: string; n: number };

self.onmessage = (e: MessageEvent<Req>) => {
  const r = e.data;
  if (r.kind === 'analyse') {
    (self as unknown as Worker).postMessage({ id: r.id, analysis: analyse(r.fen, r.played) });
    return;
  }
  if (r.kind === 'top') {
    (self as unknown as Worker).postMessage({ id: r.id, top: topMoves(r.fen, r.n) });
    return;
  }
  const move = chooseMove(r.fen, r.level, Math.random, r.timeMs);
  (self as unknown as Worker).postMessage({ id: r.id, move });
};
