import { Chess } from 'chess.js';

// FEN exported by chess.js includes the en passant square only if a legal capture exists.
const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
export function drawStatus(chess: Chess): { automatic?: string; claim?: string } {
  if (chess.isStalemate()) return { automatic: 'Пат' };
  if (chess.isInsufficientMaterial()) return { automatic: 'Недостаточно материала для мата' };
  const halfmoves = Number(chess.fen().split(' ')[4]);
  if (halfmoves >= 150) return { automatic: 'Правило 75 ходов' };
  if (chess.isThreefoldRepetition()) {
    const key = positionKey(chess.fen());
    const hist = chess.history({ verbose: true });
    const count = Number(hist.length > 0 && positionKey(hist[0].before) === key)
      + hist.filter(m => positionKey(m.after) === key).length;
    if (count >= 5) return { automatic: 'Пятикратное повторение позиции' };
    return { claim: 'Троекратное повторение позиции' };
  }
  return halfmoves >= 100 ? { claim: 'Правило 50 ходов' } : {};
}
