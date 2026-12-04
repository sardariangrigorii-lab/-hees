import {applyMove, createGame, drawClaim, gameStatus, legalMoves} from './chess.js';

const KEY='chess-gaze.webeyetrack.game.v1';
export const notation=move=>move.from+move.to+(move.promo || '');
let id=null,revision=0,forkOnWrite=true;

function findMove(game,code){
  return legalMoves(game).find(move=>notation(move)===code);
}
function decode(raw){
  if(!raw)return null;
  try {
    const record=JSON.parse(raw);
    if(!Array.isArray(record.moves))return null;
    let game=createGame();
    for(const code of record.moves){
      const move=findMove(game,code);
      if(!move || gameStatus(game).over)return null;
      game=applyMove(game,move);
    }
    let claimed=null;
    if(record.claim){
      const intended=record.claim.move && findMove(game,record.claim.move);
      claimed=drawClaim(game) || (intended && drawClaim(applyMove(game,intended)));
      if(!claimed || claimed!==record.claim.reason)return null;
    }
    return {id:typeof record.id==='string' ? record.id : null,
      revision:Number.isSafeInteger(record.revision) ? record.revision : 0,
      result:record.moves.length ? {game,claimed} : null};
  } catch {return null;}
}
function stored(name,key=KEY){
  try {return window[name].getItem(key);} catch {return null;}
}
export function readGame(){
  const session=stored('sessionStorage'), local=stored('localStorage');
  // The history entry is private to the tab, including when a storage write fails.
  const entry=window.history?.state?.chessGazeTrialSave;
  const previous=decode(session), backup=entry===session ? previous : decode(entry);
  const tab=backup && (!previous || backup.revision>=previous.revision) ? backup : previous;
  const durable=local===session ? previous : decode(local);
  let current=tab || durable;
  if(tab?.id && tab.id===durable?.id && durable.revision>tab.revision)current=durable;
  if(!current && window.location?.pathname.replace(/index\.html$/,'')==='/demo/chess-gaze/'){
    const legacyKey='chess-gaze.game.v1';
    const oldTab=decode(stored('sessionStorage',legacyKey));
    const oldEntry=decode(window.history?.state?.chessGazeSave);
    const oldLocal=decode(stored('localStorage',legacyKey));
    current=oldEntry && (!oldTab || oldEntry.revision>=oldTab.revision) ? oldEntry : oldTab;
    if(!current || (current.id && current.id===oldLocal?.id && oldLocal.revision>current.revision))current=oldLocal;
  }
  // Fork on the first write of a new page. A duplicate tab can branch independently.
  id=tab ? current?.id : null;revision=current?.revision || 0;forkOnWrite=true;
  return current?.result || null;
}
export function saveGame(game,claim=null){
  const nextId=forkOnWrite || !id ? globalThis.crypto.getRandomValues(new Uint32Array(4)).join('-') : id;
  const record={id:nextId,revision:++revision,moves:game.history.map(notation),claim};
  let raw=JSON.stringify(record),tabSaved=false,saved=false;
  try {
    window.sessionStorage.setItem(KEY,raw);
    tabSaved=saved=true;
  } catch {
    // When the tab cannot record its fork, advance its existing lineage.
    if(id && id!==nextId){record.id=id;raw=JSON.stringify(record);}
  }
  id=record.id;forkOnWrite=false;
  try {window.localStorage.setItem(KEY,raw);saved=true;} catch { /* Session copy may still be available. */ }
  try {
    const history=window.history;
    if(history && (!tabSaved || history.state?.chessGazeTrialSave)){
      const state={...history.state};
      if(tabSaved)delete state.chessGazeTrialSave;
      else state.chessGazeTrialSave=raw;
      history.replaceState(state,'');
    }
  } catch { /* Sandbox or browser history quota. */ }
  return saved;
}
