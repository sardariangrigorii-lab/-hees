import { Chess } from 'chess.js';

export function drawStatus(chess: Chess): { automatic?: string; claim?: string } {
  if (chess.isStalemate()) return { automatic: 'Пат' };
  if (chess.isInsufficientMaterial()) return { automatic: 'Недостаточно материала для мата' };
  const halfmoves = Number(chess.fen().split(' ')[4]);
  if (halfmoves >= 150) return { automatic: 'Правило 75 ходов' };
  // Для детей: троекратное повторение завершает партию сразу, без кнопки «Заявить ничью» (как на chess.com).
  if (chess.isThreefoldRepetition()) return { automatic: 'Троекратное повторение позиции' };
  return halfmoves >= 100 ? { claim: 'Правило 50 ходов' } : {};
}
