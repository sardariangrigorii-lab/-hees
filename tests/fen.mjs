import {parseSq} from '../site/chess.js';
export function fromFen(fen){
  const [pl,turn,cr,ep,hm,fm]=fen.split(' ');
  const board=pl.split('/').map(row=>{const out=[];for(const ch of row){if(/\d/.test(ch))for(let i=0;i<+ch;i++)out.push(null);else out.push(ch);}return out;});
  return {board,turn,castling:{K:cr.includes('K'),Q:cr.includes('Q'),k:cr.includes('k'),q:cr.includes('q')},
    ep:ep==='-'?null:parseSq(ep),halfmove:+(hm||0),fullmove:+(fm||1),lastMove:null,history:[],pastPositions:[]};
}
