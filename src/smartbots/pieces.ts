// Original two-tone silhouettes. One drawing per type keeps both armies equally recognisable.
import type { PieceSymbol, Color } from 'chess.js';

const silhouettes: Record<PieceSymbol, string> = {
  p: '<circle cx="32" cy="18" r="8"/><path d="M25 29Q32 26 39 29L37 33Q35 41 43 47H21Q29 41 27 33Z"/>',
  r: '<path d="M16 12h7v6h6v-6h6v6h6v-6h7v15l-6 5 2 15H20l2-15-6-5Z"/><path class="detail" d="M20 27h24M23 33h18"/>',
  n: '<path d="M17 46q1-12 12-19l-9 4-6-5 8-10 5-9 5 5 9-5-1 8q12 11 8 32H17Z"/><path class="detail" d="M37 18q7 9 6 20M21 25l4-2"/><circle class="eye" cx="30" cy="18" r="1.7"/>',
  b: '<path d="M23 35c-11-8-3-15 9-27 4 5 9 8 12 14s1 10-4 13l-3 3 6 9H21l6-9Z"/><path class="detail" d="m36 15-7 11m-5 9h16"/><circle cx="32" cy="7" r="3"/>',
  q: '<path d="m13 19 10 8 1-15 8 14 8-14 1 15 10-8-8 18H21Z"/><g><circle cx="13" cy="17" r="3"/><circle cx="24" cy="11" r="3"/><circle cx="40" cy="11" r="3"/><circle cx="51" cy="17" r="3"/></g><path d="M22 37h20l-3 5 4 5H21l4-5Z"/>',
  k: '<path d="M30 4h4v5h5v4h-5v5h-4v-5h-5V9h5Z"/><path d="M32 22c-11-12-24-2-16 8l7 8h18l7-8c8-10-5-20-16-8Z"/><path d="M23 38h18l-3 4 5 5H21l5-5Z"/><path class="detail" d="M32 22v11"/>',
};
export function pieceArt(type: PieceSymbol, side: Color): string {
  return `<svg class="piece-art ${side}" aria-hidden="true" focusable="false" viewBox="0 0 64 64"><g stroke-linejoin="round" stroke-linecap="round">${silhouettes[type]}<path d="M20 47h24l3 5 2 3v3H15v-3l2-3Z"/><path class="detail" d="M19 52h26"/></g></svg>`;
}
