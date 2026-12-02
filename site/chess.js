// Full chess rules engine (legal moves, castling, en passant, promotion, check/mate/draw) + simple bot.
export const FILES = 'abcdefgh';
export const SYMBOLS = { r: '♜', n: '♞', b: '♝', q: '♛', k: '♚', p: '♟' };
export const NAMES = { p: 'Пешка', n: 'Конь', b: 'Слон', r: 'Ладья', q: 'Ферзь', k: 'Король' };
const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

export const sqName = (r, c) => FILES[c] + (8 - r);
export const parseSq = s => [8 - Number(s[1]), FILES.indexOf(s[0])];
const inBounds = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const colorOf = p => (!p ? null : p === p.toUpperCase() ? 'w' : 'b');
const enemyOf = side => (side === 'w' ? 'b' : 'w');

export function createGame() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  const back = 'rnbqkbnr';
  for (let c = 0; c < 8; c++) {
    board[0][c] = back[c];
    board[1][c] = 'p';
    board[6][c] = 'P';
    board[7][c] = back[c].toUpperCase();
  }
  return {
    board,
    turn: 'w',
    castling: { K: true, Q: true, k: true, q: true },
    ep: null, // [r, c] target square for en passant
    halfmove: 0,
    fullmove: 1,
    lastMove: null,
    history: [],
    pastPositions: []
  };
}

function cloneState(state) {
  return {
    board: state.board.map(row => row.slice()),
    turn: state.turn,
    castling: { ...state.castling },
    ep: state.ep ? state.ep.slice() : null,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
    lastMove: state.lastMove,
    history: state.history,
    pastPositions: state.pastPositions
  };
}

export function isAttacked(board, r, c, bySide) {
  // Pawns
  const pawnDir = bySide === 'w' ? 1 : -1;
  const pawn = bySide === 'w' ? 'P' : 'p';
  for (const dc of [-1, 1]) {
    const pr = r + pawnDir, pc = c + dc;
    if (inBounds(pr, pc) && board[pr][pc] === pawn) return true;
  }
  // Knights
  const knight = bySide === 'w' ? 'N' : 'n';
  for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
    const nr = r + dr, nc = c + dc;
    if (inBounds(nr, nc) && board[nr][nc] === knight) return true;
  }
  // King
  const king = bySide === 'w' ? 'K' : 'k';
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const kr = r + dr, kc = c + dc;
    if (inBounds(kr, kc) && board[kr][kc] === king) return true;
  }
  // Rooks / Queens (orthogonal)
  const rook = bySide === 'w' ? 'R' : 'r';
  const queen = bySide === 'w' ? 'Q' : 'q';
  for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) { if (p === rook || p === queen) return true; break; }
      nr += dr; nc += dc;
    }
  }
  // Bishops / Queens (diagonal)
  const bishop = bySide === 'w' ? 'B' : 'b';
  for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) { if (p === bishop || p === queen) return true; break; }
      nr += dr; nc += dc;
    }
  }
  return false;
}

export function findKing(board, side) {
  const target = side === 'w' ? 'K' : 'k';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    if (board[r][c] === target) return [r, c];
  }
  return null;
}

export function inCheck(board, side) {
  const pos = findKing(board, side);
  return pos ? isAttacked(board, pos[0], pos[1], enemyOf(side)) : false;
}

function pseudoMoves(state, side) {
  const { board, castling, ep } = state;
  const enemy = enemyOf(side);
  const moves = [];
  const add = (r, c, nr, nc, extra = {}) => {
    const piece = board[r][c];
    const captured = extra.ep ? board[r][nc] : board[nr][nc];
    moves.push({
      from: sqName(r, c), to: sqName(nr, nc),
      r, c, nr, nc, piece, captured, ...extra
    });
  };

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || colorOf(p) !== side) continue;
      const type = p.toLowerCase();
      if (type === 'p') {
        const dir = side === 'w' ? -1 : 1;
        const startRow = side === 'w' ? 6 : 1;
        const promoRow = side === 'w' ? 0 : 7;
        const nr = r + dir;
        if (inBounds(nr, c) && !board[nr][c]) {
          if (nr === promoRow) {
            for (const promo of ['q', 'r', 'b', 'n']) add(r, c, nr, c, { promo });
          } else {
            add(r, c, nr, c);
            if (r === startRow && !board[r + 2 * dir][c]) {
              add(r, c, r + 2 * dir, c, { doublePush: true });
            }
          }
        }
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          if (board[nr][nc] && colorOf(board[nr][nc]) === enemy) {
            if (nr === promoRow) {
              for (const promo of ['q', 'r', 'b', 'n']) add(r, c, nr, nc, { promo });
            } else add(r, c, nr, nc);
          } else if (ep && ep[0] === nr && ep[1] === nc) {
            add(r, c, nr, nc, { ep: true });
          }
        }
      } else if (type === 'n') {
        for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
          const nr = r + dr, nc = c + dc;
          if (inBounds(nr, nc) && colorOf(board[nr][nc]) !== side) add(r, c, nr, nc);
        }
      } else if (type === 'k') {
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr, nc = c + dc;
          if (inBounds(nr, nc) && colorOf(board[nr][nc]) !== side) add(r, c, nr, nc);
        }
        const home = side === 'w' ? 7 : 0;
        if (r === home && c === 4 && !inCheck(board, side)) {
          if ((side === 'w' ? castling.K : castling.k) &&
              !board[home][5] && !board[home][6] &&
              !isAttacked(board, home, 5, enemy) && !isAttacked(board, home, 6, enemy)) {
            add(r, c, home, 6, { castle: 'K' });
          }
          if ((side === 'w' ? castling.Q : castling.q) &&
              !board[home][3] && !board[home][2] && !board[home][1] &&
              !isAttacked(board, home, 3, enemy) && !isAttacked(board, home, 2, enemy)) {
            add(r, c, home, 2, { castle: 'Q' });
          }
        }
      } else {
        const dirs = type === 'r' ? [[-1,0],[1,0],[0,-1],[0,1]]
          : type === 'b' ? [[-1,-1],[-1,1],[1,-1],[1,1]]
          : [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
        for (const [dr, dc] of dirs) {
          let nr = r + dr, nc = c + dc;
          while (inBounds(nr, nc)) {
            const target = board[nr][nc];
            if (!target) add(r, c, nr, nc);
            else {
              if (colorOf(target) === enemy) add(r, c, nr, nc);
              break;
            }
            nr += dr; nc += dc;
          }
        }
      }
    }
  }
  return moves;
}

function advance(state, move) {
  const next = cloneState(state);
  const { board, castling } = next;
  const side = state.turn;
  const { r, c, nr, nc, piece, captured, promo, ep, castle, doublePush } = move;

  board[r][c] = null;
  if (ep) board[r][nc] = null;
  board[nr][nc] = promo ? (side === 'w' ? promo.toUpperCase() : promo) : piece;

  if (castle === 'K') { board[nr][5] = board[nr][7]; board[nr][7] = null; }
  if (castle === 'Q') { board[nr][3] = board[nr][0]; board[nr][0] = null; }

  // Update castling rights
  if (piece === 'K') { castling.K = false; castling.Q = false; }
  if (piece === 'k') { castling.k = false; castling.q = false; }
  if ((r === 7 && c === 7) || (nr === 7 && nc === 7)) castling.K = false;
  if ((r === 7 && c === 0) || (nr === 7 && nc === 0)) castling.Q = false;
  if ((r === 0 && c === 7) || (nr === 0 && nc === 7)) castling.k = false;
  if ((r === 0 && c === 0) || (nr === 0 && nc === 0)) castling.q = false;

  next.ep = doublePush ? [(r + nr) / 2, c] : null;
  next.halfmove = (piece.toLowerCase() === 'p' || captured) ? 0 : state.halfmove + 1;
  next.turn = enemyOf(side);
  if (side === 'b') next.fullmove = state.fullmove + 1;
  next.lastMove = move;

  return next;
}

// En passant changes position identity only if at least one such capture is legal.
function positionKey(state) {
  const {board, turn, castling, ep} = state;
  let epSquare = '-';
  if (ep) {
    const [nr, nc] = ep;
    const r = nr + (turn === 'w' ? 1 : -1);
    const piece = turn === 'w' ? 'P' : 'p';
    for (const c of [nc - 1, nc + 1]) {
      if (board[r]?.[c] !== piece) continue;
      const after = advance(state, {r,c,nr,nc,piece,ep:true,captured:board[r][nc]});
      if (!inCheck(after.board,turn)) {epSquare=sqName(nr,nc); break;}
    }
  }
  const rights = ['K','Q','k','q'].filter(k => castling[k]).join('');
  return [board.map(row => row.map(p => p || '.').join('')).join('/'),turn,rights,epSquare].join(' ');
}

export function applyMove(state, move) {
  const next = advance(state, move);
  next.history = [...state.history, move];
  next.pastPositions = next.halfmove ? [...(state.pastPositions || []), positionKey(state)] : [];
  return next;
}

export function legalMoves(state, side = state.turn) {
  return pseudoMoves(state, side).filter(m => {
    const after = advance({ ...state, turn: side }, m);
    return !inCheck(after.board, side);
  });
}

function insufficientMaterial(board) {
  const bishops = new Set();
  let knights = 0, count = 0;
  for (let r=0; r<8; r++) for (let c=0; c<8; c++) {
    const p = board[r][c]?.toLowerCase();
    if (!p || p === 'k') continue;
    count++;
    if (p === 'b') bishops.add((r+c)%2);
    else if (p === 'n') knights++;
    else return false;
  }
  return count <= 1 || (knights === 0 && bishops.size === 1);
}

// A sufficient proof for locked king-and-pawn endings. Remove the kings as
// blockers and allow each king to walk as if the other were absent. Even in
// that larger search space, the pawns must be unable to move or be captured.
function lockedPawnPosition(state) {
  const {board}=state;
  if(state.ep)return false;
  const kings={},attacked={w:new Set(),b:new Set()};
  let pawnCount=0;
  for(let r=0;r<8;r++)for(let c=0;c<8;c++){
    const p=board[r][c];
    if(!p)continue;
    const side=colorOf(p);
    if(p.toLowerCase()==='k'){kings[side]=r*8+c;continue;}
    if(p.toLowerCase()!=='p')return false;
    pawnCount++;
    const next=r+(side==='w'?-1:1);
    if(board[next]?.[c]?.toLowerCase()!=='p')return false;
    for(const dc of [-1,1]){
      const file=c+dc;
      if(!inBounds(next,file))continue;
      attacked[side].add(next*8+file);
      const target=board[next][file];
      if(target?.toLowerCase()==='p' && colorOf(target)!==side)return false;
    }
  }
  if(!pawnCount || kings.w===undefined || kings.b===undefined)return false;
  for(const side of ['w','b']){
    const enemy=enemyOf(side), pending=[kings[side]],visited=new Set(pending);
    if(attacked[enemy].has(kings[side]))return false;
    while(pending.length){
      const pos=pending.pop(),row=Math.floor(pos/8),col=pos%8;
      for(let r=row-1;r<=row+1;r++)for(let c=col-1;c<=col+1;c++){
        const square=r*8+c;
        if(!inBounds(r,c) || visited.has(square) || attacked[enemy].has(square))continue;
        visited.add(square);
        const piece=board[r][c];
        if(piece?.toLowerCase()==='p'){
          if(colorOf(piece)===enemy)return false;
        }else pending.push(square);
      }
    }
  }
  return true;
}

export function drawClaim(state) {
  if (state.halfmove >= 100) return '50 ходов без взятия и хода пешкой';
  if (occurrences(state) >= 3) return 'троекратное повторение позиции';
  return null;
}

function occurrences(state) {
  const key = positionKey(state);
  return 1 + (state.pastPositions || []).filter(p => p === key).length;

}

export function gameStatus(state) {
  const canMove = pseudoMoves(state,state.turn).some(move => !inCheck(advance(state,move).board,state.turn));
  const check = inCheck(state.board, state.turn);
  if (!canMove) {
    return check ? { over: true, type: 'checkmate', winner: enemyOf(state.turn) }
      : { over: true, type: 'stalemate', winner: null };
  }
  const reason = (insufficientMaterial(state.board) || lockedPawnPosition(state)) ? 'мат невозможен' :
    state.halfmove >= 150 ? '75 ходов без взятия и хода пешкой' :
    occurrences(state) >= 5 ? 'пятикратное повторение позиции' : null;
  if (reason) {
    return { over: true, type: 'draw', winner: null, reason };
  }
  return { over: false, type: check ? 'check' : 'playing', winner: null };
}

export function formatMove(move) {
  if (move.castle === 'K') return '0-0';
  if (move.castle === 'Q') return '0-0-0';
  const sep = move.captured ? ' × ' : ' – ';
  return move.from + sep + move.to + (move.promo ? ' = ' + NAMES[move.promo].toLowerCase() : '');
}

// Group legal moves by source square for the 2-step gaze menu.
// For promotion squares, collapse 4 promotions into 1 destination entry so player picks piece next.
export function groupMovesByPiece(state) {
  const all = legalMoves(state);
  const bySquare = new Map();
  for (const m of all) {
    if (!bySquare.has(m.from)) {
      bySquare.set(m.from, { from: m.from, piece: m.piece, moves: [] });
    }
    bySquare.get(m.from).moves.push(m);
  }
  // Sort pieces: tactical (captures/checks) first, then knights/bishops/pawns/queen/rook/king
  const order = { n: 1, b: 2, p: 3, q: 4, r: 5, k: 6 };
  return [...bySquare.values()].sort((a, b) => {
    const aCap = a.moves.some(m => m.captured) ? 0 : 1;
    const bCap = b.moves.some(m => m.captured) ? 0 : 1;
    if (aCap !== bCap) return aCap - bCap;
    const diff = (order[a.piece.toLowerCase()] || 9) - (order[b.piece.toLowerCase()] || 9);
    return diff || a.from.localeCompare(b.from);
  });
}

export function evaluate(state) {
  let score = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = state.board[r][c];
    if (!p) continue;
    const type = p.toLowerCase();
    const center = (3.5 - Math.abs(r - 3.5)) + (3.5 - Math.abs(c - 3.5));
    const bonus = type === 'p' ? (colorOf(p) === 'w' ? (6 - r) * 8 : (r - 1) * 8) : center * 6;
    const val = VALUES[type] + bonus;
    score += colorOf(p) === 'b' ? val : -val;
  }
  return score;
}

export function pickBotMove(state) {
  const moves = legalMoves(state);
  if (!moves.length) return null;
  // 2-ply minimax (Black maximizes, White minimizes)
  let bestScore = -Infinity;
  let best = [];
  for (const m of moves) {
    const s1 = applyMove(state, m);
    const status = gameStatus(s1);
    let score;
    if (status.over) {
      score = status.winner === 'b' ? 100000 : 0;
    } else {
      let worst = Infinity;
      for (const r of legalMoves(s1)) {
        const leaf = applyMove(s1, r);
        const outcome = gameStatus(leaf);
        const val = outcome.over ? (outcome.winner === 'w' ? -100000 : 0) : evaluate(leaf) + (m.captured ? 15 : 0);
        if (val < worst) worst = val;
        if (worst < bestScore - 1) break;
      }
      score = worst;
      // A position White may claim as a draw is worth 0 to a winning bot.
      if (score > 0 && drawClaim(s1)) score = 0;
    }
    if (score > bestScore + 1) { bestScore = score; best = [m]; }
    else if (Math.abs(score - bestScore) <= 1) best.push(m);
  }
  return best[Math.floor(Math.random() * best.length)];
}
