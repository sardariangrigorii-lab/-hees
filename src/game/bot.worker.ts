// Бот считает ход в отдельном потоке, чтобы не останавливать отслеживание взгляда.
import { analyse, chooseMove } from './bot';

type Req =
  | { id: number; kind?: 'move'; fen: string; level: 1 | 2 | 3; timeMs?: number }
  | { id: number; kind: 'analyse'; fen: string; played: { from: string; to: string; promotion?: string } };

self.onmessage = (e: MessageEvent<Req>) => {
  const r = e.data;
  if (r.kind === 'analyse') {
    (self as unknown as Worker).postMessage({ id: r.id, analysis: analyse(r.fen, r.played) });
    return;
  }
  const move = chooseMove(r.fen, r.level, Math.random, r.timeMs);
  (self as unknown as Worker).postMessage({ id: r.id, move });
};
