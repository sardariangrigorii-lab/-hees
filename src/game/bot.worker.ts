// Бот считает ход в отдельном потоке, чтобы не останавливать отслеживание взгляда.
import { chooseMove } from './bot';

self.onmessage = (e: MessageEvent<{ id: number; fen: string; level: 1 | 2 | 3; timeMs?: number }>) => {
  const { id, fen, level, timeMs } = e.data;
  const move = chooseMove(fen, level, Math.random, timeMs);
  (self as unknown as Worker).postMessage({ id, move });
};
