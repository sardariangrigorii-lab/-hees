import {boardCandidates, zoomSquares, BoardActions} from './board-input.js';
import {openVision} from './vision.js';
import {ScreenCalibration} from './screen-calibration.js';
import {readGame, saveGame, notation} from './saved-game.js';
import {GazeHold,MAX_SAMPLE_GAP_MS,ObservationClock} from './gaze-hold.js';
import {
  FILES,SYMBOLS,NAMES,sqName,parseSq,
  createGame,applyMove,gameStatus,drawClaim,formatMove,
  groupMovesByPiece,pickBotMove,findKing,inCheck,evaluate
} from './chess.js';

const byId=id=>document.getElementById(id);
{const status=byId('status');
  if(status.hasAttribute('data-loading')){status.removeAttribute('data-loading');status.textContent='Для игры взглядом нужен доступ к камере. После настройки удержите взгляд на белой фигуре.';}}
const status=byId('status'), start=byId('start'), stop=byId('stop'), video=byId('camera');
const heading=byId('choices'), signal=byId('signal'), arrowLayer=byId('arrow-layer');
const hold = new GazeHold();
let mode = 'manual', session = 0, stream = null, engine = null, frame = 0;
let resumeState=null;
let surface = 'board', calibration = null, profile = null, viewport = null;
let countdownEnds=0;
const eyeClock=new ObservationClock();
const changedPoseClock=new ObservationClock();
const gazeCursor=byId('gaze-cursor');
let recoverySurface = null;
const MAX_FRAME_AGE_MS = 250;
// Slow devices: adapt to the measured processing time instead of giving up.
// Above ~500 ms per frame the dwell timing (540 ms sample gap) cannot work.
const HARD_FRAME_AGE_MS = 500;
let procTimes=[];
function frameAgeLimit(){
  if(procTimes.length<8)return MAX_FRAME_AGE_MS;
  const sorted=[...procTimes].sort((a,b)=>a-b), median=sorted[sorted.length>>1];
  return Math.min(HARD_FRAME_AGE_MS,Math.max(MAX_FRAME_AGE_MS,median*1.5));
}
function adaptDwell(){
  const sorted=[...procTimes].sort((a,b)=>a-b), median=sorted[sorted.length>>1]||0;
  const need=DWELL_TIMES.find(t=>t>=median*4) ?? DWELL_TIMES.at(-1);
  if(need>dwellMs){dwellMs=need;syncSurface();}
}
// Frames are not needed at full rate while the bot thinks or the game is over.
function frameInterval(){
  if(mode!=='live')return 55;
  if(phase==='thinking')return 250;
  if(phase==='over' && performance.now()-overAt<3000)return 250;
  return 55;
}
const POSE_CHANGE_MS=5000;
let releaseAfterLoss=false;
const DWELL_TIMES = [650, 900, 1200];
let dwellMs = 650;
try {
  const saved = Number(localStorage.getItem('chess-gaze.dwell-ms'));
  if (DWELL_TIMES.includes(saved)) dwellMs = saved;
} catch { /* Optional preference. */ }
let recentVectors = [], smooth = null, highlight = null, lastSeen = null, missingSince = null;
let aimTile=null;

// Full chess game state & 2-step gaze menu state
let game=createGame();
let phase='piece'; // 'piece' | 'move' | 'promo' | 'thinking' | 'over'
let piecePage=0, movePage=0;
let selectedPiece=null; // {from, piece, moves}
let selectedMove=null;  // chosen move awaiting confirmation
let promoBase=null;     // {from, to, moves[]}
let previewTile=-1;     // tile currently hovered by gaze/mouse for live board preview
let navCooldownUntil=0; // brief pause after switching menu page/phase so user can read
let botTimer=null;
let slotActions=Array(6).fill(null);

const PROMO_ACC={q:'ферзя',r:'ладью',b:'слона',n:'коня'};
let overTimer=0;
let choiceSurface='board', restarting=false, confirming=null, overAt=0, paused=false, keyboard=false, focusAfterBot=false;
let probe=null, directAllowed=true, resizeTimer=0, resizing=false, calibratedSize=null;
let zoomAssisted=false;
let cellSize=1, sampleTimes=[], lastMetrics=0, inferMs=0, returnSlot=0;
const targets=[];
document.addEventListener('keydown',()=>{keyboard=true;},true);
// Escape steps back in the confirmation tray and in confirmation cards.
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape' || mode==='calibrating' || mode==='waiting' || mode==='review')return;
  const back=pendingActions()?.options?.find(o=>o.key==='back' || o.key==='change');
  if(back?.run){event.preventDefault();back.run();}
});
document.addEventListener('pointerdown',()=>{keyboard=false;},true);

function feedback(text){if(signal.textContent!==text)signal.textContent=text;}
function say(text){if(status.textContent!==text)status.textContent=text;}
function labels(node,items){for(const item of items){const s=document.createElement('span');s.textContent=item;node.append(s);}}
labels(document.querySelector('.files'),FILES);
labels(document.querySelector('.ranks'),'87654321');

function dedupeDestMoves(moves){
  const seen=new Map();
  for(const m of moves){
    if(!seen.has(m.to))seen.set(m.to,{...m,variants:[m]});
    else seen.get(m.to).variants.push(m);
  }
  return [...seen.values()].sort((a,b)=>(b.captured?1:0)-(a.captured?1:0) || a.to.localeCompare(b.to));
}

const board = byId('board');
const boardActions = new BoardActions(board);
let boardChoices = [];
let boardElements = new Map();
let clarify = null;
let suggestedPiece=null;
let boardSuspended = false;
let groupsPosition = null;
let availableGroups = [];

const boardMarker=document.createElement('span');
boardMarker.className='board-coordinate';
boardMarker.setAttribute('aria-hidden','true');
let lookingAt=null, lookingSince=0, lastLookMatch=0, lookExpiry=0;

function clearBoardLook(){
  clearTimeout(lookExpiry);
  boardMarker.remove();
  lookingAt=null;
}

function trackBoardLook(x,y,rect){
  const column=Math.floor((x-rect.left)*8/rect.width),row=Math.floor((y-rect.top)*8/rect.height);
  if(!(row>=0 && row<8 && column>=0 && column<8))return;
  clearTimeout(lookExpiry);
  lookExpiry=setTimeout(clearBoardLook,300);
  const square=sqName(row,column),now=performance.now();
  if(boardMarker.parentNode?.dataset.square===square)lastLookMatch=now;
  else if(now-lastLookMatch>=300)boardMarker.remove();
  if(lookingAt!==square){
    lookingAt=square;lookingSince=now;
  }else if(now-lookingSince>=150){
    const tile=boardElements.get(square);
    if(tile && boardMarker.parentNode!==tile){
      boardMarker.textContent=square;lastLookMatch=now;
      tile.append(boardMarker);
    }
  }
}

function pieceGroups(){
  if(groupsPosition!==game){
    groupsPosition=game;
    // Cards: central pieces first, so the usual opening moves need no paging.
    const centre=sq=>Math.abs(sq.charCodeAt(0)-100.5)+Math.abs(Number(sq[1])-4.5);
    availableGroups=groupMovesByPiece(game).slice().sort((a,b)=>centre(a.from)-centre(b.from));
  }
  return availableGroups;
}

function boardLocked(){
  return Boolean(restarting || confirming || phase==='over' || clarify || suggestedPiece || (phase==='move' && selectedMove) || phase==='promo');
}

function suspendBoardInput(active){
  boardSuspended=active;
  if(active){clarify=null;clearBoardLook();}
  renderBoardActions();
}

function panelActions() {
  return restarting || confirming || phase==='over' || (!clarify && (choiceSurface==='menu' || (mode==='live' && surface==='menu')));
}

function pendingActions() {
  if(confirming) return {stage:'confirm-action',title:confirming.title,options:[
    {key:'back',label:confirming.back || 'Продолжить игру',run:()=>{confirming=null;enterMenu('Игра продолжается.',returnSlot);}},
    {key:'confirm',label:confirming.label,run:()=>{const run=confirming.run;confirming=null;run();}}
  ]};
  if(restarting) return {stage:'restart',title:'Начать новую партию?',options:[
    {key:'back',label:'Продолжить партию',run:()=>{restarting=false;enterMenu('Партия продолжается.',returnSlot);}},
    {key:'reset',label:'Начать заново',run:resetGame}
  ]};
  if(clarify) return {stage:'clarify',anchor:clarify.anchor,title:phase==='piece'?'Какую фигуру?':'Куда пойти?',
    options:[...clarify.choices.map(({square,label})=>({key:square,label,run:()=>{
      clarify=null;handleBoardClick(square);
    }})),{key:'back',label:'Назад',run:()=>enterMenu('Выберите клетку на доске.')}]};
  if(suggestedPiece){
    const {square,label}=suggestedPiece;
    return {stage:'piece-check',title:'Вы смотрите на «'+label+'»?',options:[
      {key:'choose',label:'Выбрать · '+label,run:()=>{suggestedPiece=null;handleBoardClick(square,'menu');}},
      {key:'back',label:'Другая фигура',run:()=>{suggestedPiece=null;enterMenu('Посмотрите на другую фигуру или её карточку.');}}
    ]};
  }
  if(phase==='promo') return {stage:'promotion',anchor:promoBase.to,title:'Превратить пешку в…',
    options:[{key:'back',label:'Назад',run:()=>{promoBase=null;phase='move';enterMenu('Подтвердите или измените ход.');}},
      ...promoBase.variants.map(move=>({key:move.promo,label:NAMES[move.promo],run:()=>{
        confirming={title:'Превратить пешку в '+PROMO_ACC[move.promo]+'?',label:'Да, '+NAMES[move.promo].toLowerCase(),back:'Выбрать другую фигуру',run:()=>playWhiteMove(move)};
        enterMenu('Подтвердите выбор фигуры.');}}))]};
  if(selectedMove) return {stage:'confirm',anchor:selectedMove.to,title:'Подтвердите ход '+formatMove(selectedMove),options:[
    {key:'confirm',label:'Подтвердить',run:confirmSelectedMove},
    {key:'change',label:'Изменить',run:()=>{selectedMove=null;enterMenu('Выберите другое поле назначения.',returnSlot);}}
  ]};
  return null;
}

function renderBoardActions(){
  const action = !boardSuspended && !probe && !panelActions() && pendingActions();
  if (action) boardActions.open(action.stage,action.anchor,action.title,action.options,clarify && {squares:clarify.squares,board:game.board});
  else if (!boardActions.node.hidden) boardActions.close();
}

function boardGazeAt(x,y,uncertaintyPx){
  if(boardSuspended)return null;
  if(boardLocked())return boardActions.hit(x,y);
  if(phase!=='piece' && phase!=='move')return null;
  const r=board.getBoundingClientRect();
  const rect={left:r.left+board.clientLeft,top:r.top+board.clientTop,width:board.clientWidth,height:board.clientHeight};
  trackBoardLook(x,y,rect);
  // Deliberately looking back at the source releases the piece. It never
  // competes with the legal destinations in the nearest-square search.
  if(selectedPiece){
    const source=boardElements.get(selectedPiece.from), b=source.getBoundingClientRect();
    if(Math.hypot((x-b.left)/b.width-.5,(y-b.top)/b.height-.5)<.31){
      return {id:'board:release:'+selectedPiece.from,el:source,title:'Другая фигура',dwellMs:850,
        run:()=>handleBoardClick(selectedPiece.from)};
    }
  }
  const choices=boardCandidates(x,y,rect,boardChoices,uncertaintyPx);
  if(!choices.length)return null;
  const first=choices[0];
  const anchor=sqName(Math.floor((y-rect.top)*8/rect.height),Math.floor((x-rect.left)*8/rect.width));
  const cell=Math.min(rect.width,rect.height)/8;
  if(uncertaintyPx>cell*1.15){
    return {id:'board:large-controls',el:boardElements.get(anchor),title:'Открыть крупные карточки',dwellMs:650,
      run:()=>{choiceSurface=surface='menu';enterMenu('Для более точного выбора удержите взгляд на крупной карточке.');}};
  }
  const zoom=zoomAssisted || choices.length>1 || uncertaintyPx>cell*.5;
  const title=zoom?'Увеличить участок доски':first.label;
  const el=boardElements.get(choices.length===1?first.square:anchor);
  const regionAnchor=choices.length>1 && !zoomAssisted ? first.square : anchor;
  return {id:'board:'+phase+':'+(zoom?'zoom-'+regionAnchor:first.square),el,title,dwellMs:650,
    run:()=>{
      if(!zoom){handleBoardClick(first.square);return;}
      const squares=zoomSquares(regionAnchor);
      clarify={choices:boardChoices.filter(choice=>squares.includes(choice.square)),squares,anchor:regionAnchor};
      clearBoardLook();
      clearFocus();
      renderBoardActions();
      syncSurface();
      say('Участок доски увеличен. Удержите взгляд на нужной клетке с рамкой.');
    }};
}

function plural(n,one,few,many){
  const d=n%10,h=n%100;
  return d===1&&h!==11?one:d>=2&&d<=4&&(h<12||h>14)?few:many;
}
function setSlot(i,cfg){
  const el=targets[i];
  const strong=el.querySelector('strong'), small=el.querySelector('small');
  slotActions[i]=cfg;
  el.disabled=!cfg || Boolean(cfg.disabled);
  if(cfg?.actionKey)el.dataset.action=cfg.actionKey;else delete el.dataset.action;
  el.classList.remove('empty','nav','confirm','confirm-ready');
  el.removeAttribute('aria-pressed');
  el.removeAttribute('aria-label');
  if(!cfg){
    strong.textContent='—';small.textContent='';
    el.setAttribute('aria-disabled','true');
    el.classList.add('empty');
    return;
  }
  strong.textContent=cfg.title;
  small.textContent=cfg.sub||'';
  // Screen readers: no chess glyph, and a pause between title and detail.
  el.setAttribute('aria-label',String(cfg.title).replace(/^[\u2654-\u265F]\uFE0E?\s*/,'')+(cfg.sub?', '+cfg.sub:''));
  el.setAttribute('aria-disabled',String(Boolean(cfg.disabled)));
  if(cfg.pressed)el.setAttribute('aria-pressed','true');
  if(cfg.kind==='nav')el.classList.add('nav');
  if(cfg.kind==='confirm')el.classList.add('confirm','confirm-ready');
}

function drawArrow(fromSq,toSq,confirmed){
  if(!fromSq||!toSq){arrowLayer.replaceChildren();return;}
  const [r1,c1]=parseSq(fromSq),[r2,c2]=parseSq(toSq);
  const x1=c1*100+50,y1=r1*100+50,x2=c2*100+50,y2=r2*100+50;
  const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)||1;
  const ux=dx/len,uy=dy/len;
  const sx=x1+ux*24,sy=y1+uy*24,ex=x2-ux*26,ey=y2-uy*26;
  const color=confirmed?'#abefb8':'#ffcf65';
  const stroke=confirmed?'#123526':'#523b0d';
  const head=26;
  const ax=x2-ux*6,ay=y2-uy*6;
  const p1x=ax-ux*head-uy*(head*.58),p1y=ay-uy*head+ux*(head*.58);
  const p2x=ax-ux*head+uy*(head*.58),p2y=ay-uy*head-ux*(head*.58);
  arrowLayer.innerHTML=
    `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${stroke}" stroke-width="20" stroke-linecap="round" opacity=".65"/>`+
    `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="13" stroke-linecap="round" opacity=".92"/>`+
    `<polygon points="${ax},${ay} ${p1x},${p1y} ${p2x},${p2y}" fill="${color}" stroke="${stroke}" stroke-width="3" opacity=".95"/>`;
}

let focusSquare='e2';
const femalePieces = new Set(['p','r']);
function boardPieceLabel(piece) {
  if (!piece) return 'пусто';
  const type=piece.toLowerCase(), white=piece!==type;
  const color=femalePieces.has(type) ? (white?'белая':'чёрная') : (white?'белый':'чёрный');
  return color+' '+NAMES[type].toLowerCase();
}
for(let r=0;r<8;r++){
  const row=document.createElement('div');
  row.className='board-row';row.setAttribute('role','row');
  for(let c=0;c<8;c++){
    const square=sqName(r,c), tile=document.createElement('div');
    tile.dataset.square=square;tile.tabIndex=square===focusSquare ? 0 : -1;
    tile.setAttribute('role','gridcell');tile.setAttribute('aria-colindex',String(c+1));
    boardElements.set(square,tile);row.append(tile);
  }
  board.append(row);
}
board.addEventListener('focusin',event=>{
  const square=event.target.dataset.square;
  if(!square)return;
  boardElements.get(focusSquare).tabIndex=-1;
  focusSquare=square;event.target.tabIndex=0;
});
board.addEventListener('keydown',event=>{
  const square=event.target.dataset.square;
  if(!square)return;
  let [r,c]=parseSq(square);
  switch(event.key){
    case 'ArrowUp':r--;break;
    case 'ArrowDown':r++;break;
    case 'ArrowLeft':c--;break;
    case 'ArrowRight':c++;break;
    case 'Home':c=0;break;
    case 'End':c=7;break;
    case 'Enter':case ' ':
      event.preventDefault();handleBoardClick(square);return;
    default:return;
  }
  event.preventDefault();
  boardElements.get(sqName(Math.max(0,Math.min(7,r)),Math.max(0,Math.min(7,c)))).focus();
});
function renderBoard(){
  boardChoices=phase==='piece'
    ?pieceGroups().map(g=>({square:g.from,label:NAMES[g.piece.toLowerCase()]+' '+g.from}))
    :phase==='move' && selectedPiece
      ?dedupeDestMoves(selectedPiece.moves).map(m=>({square:m.to,label:m.to}))
      :[];
  const checkSide=inCheck(game.board,game.turn)?game.turn:null;
  const kingPos=checkSide?findKing(game.board,checkSide):null;
  const kingSq=kingPos?sqName(kingPos[0],kingPos[1]):null;

  // Determine live preview from hovered tile or selected piece/move
  const hovered=previewTile>=0?slotActions[previewTile]:null;
  let activeFrom=selectedPiece?.from || suggestedPiece?.square || null;
  let legalTargets=new Set();
  let arrowFrom=null, arrowTo=null, arrowConfirmed=false;

  if(phase==='piece' && hovered?.group){
    activeFrom=hovered.group.from;
    for(const m of hovered.group.moves)legalTargets.add(m.to);
  }else if(phase==='move' && selectedPiece){
    for(const m of selectedPiece.moves)legalTargets.add(m.to);
    if(hovered?.move && !selectedMove){
      arrowFrom=hovered.move.from;arrowTo=hovered.move.to;
      arrowConfirmed=false;
    }else if(selectedMove){
      arrowFrom=selectedMove.from;arrowTo=selectedMove.to;arrowConfirmed=true;
    }
  }else if(phase==='promo' && promoBase){
    activeFrom=promoBase.from;arrowFrom=promoBase.from;arrowTo=promoBase.to;arrowConfirmed=true;
  }

  for(let r=0;r<8;r++)for(let c=0;c<8;c++){
    const square=sqName(r,c), tile=boardElements.get(square), piece=game.board[r][c];
    tile.className='sq'+((r+c)%2?' dark':'');tile.setAttribute('aria-label',square+', '+boardPieceLabel(piece)+(square===kingSq?', шах':''));
    if(tile===aimTile)tile.classList.add('gaze-aim');
    if(tile===highlight?.el)tile.classList.add('focused');
    tile.onclick=null;delete tile.dataset.clickable;
    if(game.lastMove && (square===game.lastMove.from || square===game.lastMove.to))tile.classList.add('last-move');
    if(probe?.kind==='board' && probe.square===square)tile.classList.add('practice');
    if(square===kingSq)tile.classList.add('in-check');
    if(square===activeFrom)tile.classList.add('piece-active');
    if(arrowFrom===square)tile.classList.add('mark','from');
    if(arrowTo===square)tile.classList.add('mark','to','target-selected');
    else if(legalTargets.has(square))tile.classList.add(piece?'legal-cap':'legal-dot');
    if(phase==='piece' || phase==='move'){
      if(legalTargets.has(square) || pieceGroups().some(g=>g.from===square)){
        tile.dataset.clickable='true';
        tile.onclick=()=>handleBoardClick(square);
      }
    }
    // Screen readers hear the same state that the board shows.
    const states=[];
    if(square===activeFrom)states.push('выбрана');
    if(arrowTo===square)states.push('выбранный ход');
    else if(legalTargets.has(square))states.push(piece?'взятие':'можно пойти');
    if(game.lastMove && (square===game.lastMove.from || square===game.lastMove.to))states.push('последний ход');
    if(states.length)tile.setAttribute('aria-label',tile.getAttribute('aria-label')+', '+states.join(', '));
    if(square===activeFrom)tile.setAttribute('aria-selected','true');else tile.removeAttribute('aria-selected');
    if(tile.dataset.piece!==(piece || '')){
      tile.replaceChildren();tile.dataset.piece=piece || '';
      if(!piece)continue;
      const el=document.createElement('span');el.setAttribute('aria-hidden','true');
      el.className='piece'+(piece===piece.toUpperCase()?' white':'');
      el.textContent=SYMBOLS[piece.toLowerCase()]+'\uFE0E';
      tile.append(el);
    }
  }
  drawArrow(arrowFrom,arrowTo,arrowConfirmed);
  byId('board').setAttribute('aria-label',game.lastMove
    ?'Последний ход '+formatMove(game.lastMove)+'. '+(game.turn==='w'?'Ход белых':'Ход чёрных')
    :'Начальная позиция. Ход белых');
}

function renderPanel(){
  if(phase==='piece'){
    heading.textContent=mode==='live'?(surface==='menu'?'Выберите фигуру взглядом на доске или карточке':'Посмотрите на белую фигуру'):
      mode==='manual'?'Управление взглядом выключено':'Подключаем камеру';
    const groups=pieceGroups();
    const usePages=groups.length>5;
    const perPage=usePages?4:5;
    const pages=Math.max(1,Math.ceil(groups.length/perPage));
    piecePage=piecePage%pages;
    const slice=groups.slice(piecePage*perPage,piecePage*perPage+perPage);
    for(let i=0;i<perPage;i++){
      const g=slice[i];
      if(!g){setSlot(i,null);continue;}
      const dests=dedupeDestMoves(g.moves);
      const hasCap=dests.some(m=>m.captured);
      const sym=SYMBOLS[g.piece.toLowerCase()]+'\uFE0E ';
      setSlot(i,{
        title:sym+NAMES[g.piece.toLowerCase()]+' '+g.from,
        sub:(hasCap?'Взятие · ':'')+dests.length+' '+plural(dests.length,'ход','хода','ходов'),
        group:g, dwellMs:550,
        run:()=>{
          handleBoardClick(g.from,'menu');
        }
      });
    }
    if(usePages){
      setSlot(4,{
        title:'Ещё фигуры ›',
        sub:'стр. '+(piecePage+1)+' из '+pages,
        kind:'nav', dwellMs:550,
        run:()=>{piecePage=(piecePage+1)%pages;enterMenu();}
      });
    }
    setSlot(5,null);

  }else if(phase==='move' && selectedPiece){
    const name=NAMES[selectedPiece.piece.toLowerCase()];
    heading.textContent=name+' '+selectedPiece.from+' — выберите ход';
    const dests=dedupeDestMoves(selectedPiece.moves);
    const pages=Math.max(1,Math.ceil(dests.length/4));
    movePage=movePage%pages;
    const slice=dests.slice(movePage*4,movePage*4+4);
    for(let i=0;i<4;i++){
      const m=slice[i];
      if(!m){setSlot(i,null);continue;}
      const sub=m.castle?'Рокировка':m.promo?'Превращение':m.captured?'Взятие '+NAMES[m.captured.toLowerCase()].toLowerCase():'Ход';
      const isChosen=Boolean(selectedMove && selectedMove.to===m.to);
      setSlot(i,{
        title:formatMove(m), sub, move:m, pressed:isChosen, dwellMs:550,
        run:()=>{
          handleBoardClick(m.to,'menu');
        }
      });
    }
    if(selectedMove){
      heading.textContent='Подтвердите ход '+formatMove(selectedMove);
      for(let i=0;i<6;i++)setSlot(i,null);
    }else{
      setSlot(4,pages>1?{
        title:'Ещё ходы ›', sub:'стр. '+(movePage+1)+' из '+pages, kind:'nav', dwellMs:550,
        run:()=>{movePage=(movePage+1)%pages;enterMenu();}
      }:null);
      setSlot(5,{
        title:'← Другая фигура', sub:'вернуться к фигурам', kind:'nav', dwellMs:650,
        run:()=>{selectedPiece=null;selectedMove=null;phase='piece';enterMenu('Выберите фигуру белых.');}
      });
    }
  }else if(phase==='promo' && promoBase){
    heading.textContent='Превращение пешки ('+promoBase.to+')';
    for(let i=0;i<6;i++)setSlot(i,null);
  }else if(phase==='thinking'){
    heading.textContent='Ход чёрных…';
    for(let i=0;i<6;i++)setSlot(i,null);
  }else if(phase==='over'){
    heading.textContent='Партия окончена';
    const ready=performance.now()-overAt>=3000;
    if(!ready){clearTimeout(overTimer);overTimer=setTimeout(()=>{if(phase==='over')renderPanel();},3000-(performance.now()-overAt));}
    setSlot(0,null);
    setSlot(1,ready?{
      title:'Новая партия', sub:'сыграть ещё раз', kind:'confirm', dwellMs:1500,
      run:()=>resetGame()
    }:null);
    for(let i=2;i<6;i++)setSlot(i,null);
  }
  const actions=panelActions() && pendingActions();
  if(actions){
    heading.textContent=actions.title;
    for(let i=0;i<targets.length;i++){
      const opt=actions.options[i];
      setSlot(i,opt ? {title:opt.label,actionKey:opt.key,run:opt.run,
        kind:opt.key==='confirm'?'confirm':'',dwellMs:['reset','confirm'].includes(opt.key)?900:690} : null);
    }
  }
  byId('new-game').hidden=!game.history.length || phase==='thinking' || restarting || Boolean(confirming);
  byId('claim').hidden=phase==='over' || phase==='thinking' || restarting || Boolean(confirming) || !claimReason();
  renderBoard();
}

function enterMenu(message,slot=0){
  clearBoardLook();
  clarify=null;
  previewTile=-1;
  clearFocus();
  navCooldownUntil=performance.now()+350;
  renderPanel();
  renderBoardActions();
  syncSurface();
  if(keyboard && !boardSuspended && !probe){
    if(phase==='thinking') focusAfterBot=true;
    const boardFocus=choiceSurface==='board' && !panelActions() && (board.contains(document.activeElement) || document.activeElement===document.body);
    const target=boardActions.buttons[0]?.el || (boardFocus && boardElements.get(focusSquare)) || (!byId('targets').hidden && (targets[slot]?.disabled ? targets.find(el=>!el.disabled) : targets[slot]));
    if(target && (phase!=='thinking') && (!focusAfterBot || document.activeElement===document.body || targets.includes(document.activeElement))) target.focus({preventScroll:true});
    if(phase!=='thinking')focusAfterBot=false;
  }
  if(message)say(message);
}

function confirmSelectedMove(){
  if(phase!=='move' || !selectedMove)return;
  if(selectedMove.promo && selectedMove.variants?.length>1){
    promoBase=selectedMove;phase='promo';
    enterMenu('Выберите фигуру для превращения пешки.');
    return;
  }
  playWhiteMove(selectedMove);
}

function playWhiteMove(move){
  game=applyMove(game,move);
  persist();
  selectedPiece=null;selectedMove=null;promoBase=null;piecePage=0;movePage=0;
  const st=gameStatus(game);
  if(st.over){
    phase='over';overAt=performance.now();
    const msg=st.type==='checkmate'?'Мат! Вы победили!':st.type==='stalemate'?'Пат — ничья.':'Ничья: '+st.reason+'.';
    enterMenu(msg+' Выберите «Новая партия», чтобы сыграть ещё раз.');
    return;
  }
  phase='thinking';
  enterMenu('Вы сходили '+formatMove(move)+'. Чёрные думают…');
  scheduleBot();
}

function persist(claim=null){
  byId('save-warning').hidden=saveGame(game,claim);
}

function scheduleBot(){
  clearTimeout(botTimer);
  botTimer=setTimeout(()=>{
    if(phase!=='thinking')return;
    // The bot claims a draw only when it is not ahead.
    const claim=drawClaim(game) && evaluate(game)<=0 ? drawClaim(game) : null;
    if(claim){phase='over';overAt=performance.now();persist({reason:claim});enterMenu('Чёрные заявили ничью: '+claim+'.');return;}
    const reply=pickBotMove(game);
    if(reply){game=applyMove(game,reply);persist();}
    const st2=gameStatus(game);
    if(st2.over){
      phase='over';overAt=performance.now();
      const msg=st2.type==='checkmate'?'Мат! Победили чёрные.':st2.type==='stalemate'?'Пат — ничья.':'Ничья: '+st2.reason+'.';
      enterMenu((reply?'Чёрные сходили '+formatMove(reply)+'. ':'')+msg);
      return;
    }
    phase='piece';
    const prefix=reply?'Чёрные сходили '+formatMove(reply)+'. ':'';
    enterMenu(prefix+(st2.type==='check'?'Шах! Выберите фигуру для защиты короля.':'Выберите фигуру для следующего хода.'));
  },550);
}

function claimReason(){
  if(game.turn!=='w')return null;
  return drawClaim(game) || (selectedMove && drawClaim(applyMove(game,selectedMove))) || null;
}
function claimGame(){
  const reason=claimReason();
  if(!reason || phase==='over')return;
  if(!keyboard && mode==='live'){
    confirming={title:'Заявить ничью: '+reason+'?',label:'Заявить ничью',back:'Продолжить партию',run:doClaim};
    enterMenu('Заявить ничью или продолжить партию?');return;
  }
  doClaim();
}
function doClaim(){
  const reason=claimReason();
  if(!reason || phase==='over')return;
  persist({reason,move:selectedMove ? notation(selectedMove) : null});
  phase='over';overAt=performance.now();selectedPiece=null;selectedMove=null;promoBase=null;
  enterMenu('Ничья по заявлению: '+reason+'.');
}
function requestRestart(){
  if(phase==='over' || !game.history.length){resetGame();return;}
  if(phase==='thinking' || probe)return;
  returnSlot=Math.max(0,targets.indexOf(document.activeElement));
  restarting=true;enterMenu('Начать заново или продолжить текущую партию?');
}
function resetGame(){
  restarting=false;confirming=null;
  clearTimeout(botTimer);
  game=createGame();phase='piece';piecePage=0;movePage=0;selectedPiece=null;selectedMove=null;promoBase=null;
  persist();
  enterMenu('Новая партия. Выберите фигуру белых.');
}

function handleBoardClick(square,via='board'){
  if(mode!=='manual' && mode!=='live')return;
  if(boardLocked() || boardSuspended || probe)return;
  choiceSurface=via;
  if(phase==='move' && selectedPiece){
    if(square===selectedPiece.from){
      selectedPiece=null;selectedMove=null;phase='piece';
      enterMenu('Выберите другую фигуру белых.');
      return;
    }
    const dests=dedupeDestMoves(selectedPiece.moves);
    const hit=dests.find(m=>m.to===square);
    if(hit){
      selectedMove=hit;
      enterMenu('Выбран ход '+formatMove(hit)+'. Подтвердите или измените ход.');
      return;
    }
  }
  if(phase==='piece' || phase==='move'){
    const groups=pieceGroups();
    const g=groups.find(x=>x.from===square);
    if(g){
      selectedPiece=g;selectedMove=null;movePage=0;phase='move';
      const moves=dedupeDestMoves(g.moves).map(m=>m.to).join(', ');
      enterMenu(NAMES[g.piece.toLowerCase()]+' '+g.from+'. Доступные ходы — '+moves+'. '+(mode==='live'?'Удержите взгляд на нужном поле.':'Выберите поле назначения.'));
    }
  }
}

function activate(i){
  if(probe || (boardLocked() && !panelActions()) || (mode!=='manual'&&mode!=='live'))return;
  const cfg=slotActions[i];
  if(!cfg || cfg.disabled)return;
  if(cfg.move)returnSlot=i;
  cfg.run();
}

for(let i=0;i<6;i++){
  const el=document.createElement('button');el.type='button';el.className='target';
  const primary=document.createElement('strong'), secondary=document.createElement('small'),bar=document.createElement('span');
  bar.className='progress';bar.setAttribute('aria-hidden','true');
  el.append(primary,secondary,bar);
  el.onclick=()=>activate(i);
  el.onmouseenter=()=>{if(mode==='manual' && !boardLocked()){previewTile=i;renderBoard();}};
  el.onmouseleave=()=>{if(mode==='manual' && previewTile===i){previewTile=-1;renderBoard();}};
  targets.push(el);byId('targets').append(el);
}
function restoreGame(){
  const saved=readGame();
  if(!saved){renderPanel();return;}
  game=saved.game;
  const result=gameStatus(game);
  if(saved.claimed || result.over){
    phase='over';overAt=performance.now();
    const outcome=saved.claimed || result.reason;
    const message = outcome ? 'Ничья: '+outcome : result.type==='stalemate' ? 'Пат. Ничья.' :
      result.winner==='w' ? 'Мат. Вы победили!' : 'Мат. Победили чёрные.';
    enterMenu('Сохранённая партия окончена. '+message);
  }else if(game.turn==='b'){
    phase='thinking';enterMenu('Партия продолжена. Ход чёрных.');scheduleBot();
  }else{
    phase='piece';enterMenu('Партия продолжена. '+(result.type==='check'?'Шах! ':'')+'Ход белых.');
  }
}

function clearIndication() {
  if (highlight) {
    highlight.el.classList.remove('focused');
    highlight.el.style.removeProperty('--progress');
    highlight = null;
  }
  if (previewTile >= 0 && mode === 'live') { previewTile = -1; renderBoard(); }
}
function clearFocus() {
  hold.reset();
  gazeCursor.hidden=true;
  markAim(null);
  clearIndication();
}
function markAim(tile) {
  if(tile===aimTile)return;
  aimTile?.classList.remove('gaze-aim');
  aimTile=tile;
  aimTile?.classList.add('gaze-aim');
}
function syncSurface() {
  const live = mode === 'live', locked = boardLocked();
  const showMenu = !paused && !probe && (locked ? panelActions() : (!live || surface==='menu'));
  const toggle = byId('surface-toggle');
  toggle.hidden = !live || locked || (probe && probe.kind==='menu') || !directAllowed;
  toggle.querySelector('span').textContent = surface === 'menu' ? 'Вернуться к доске' : 'Открыть меню';
  byId('targets').hidden = !showMenu;
  byId('practice-area').hidden = byId('practice').hidden = probe?.kind!=='menu' || paused;
  byId('practice-area').dataset.step = probe?.trial !== undefined ? String(probe.trial) : '';
  document.body.dataset.probe=probe?.kind || '';
  byId('dwell-speed').hidden = !live || (!probe && !paused);
  byId('dwell-speed').textContent = 'Удержание: '+(dwellMs/1000).toLocaleString('ru')+' с';
  byId('pause').hidden=!live;
  byId('pause').setAttribute('aria-pressed',String(paused));
  byId('pause').textContent=paused?'Возобновить выбор':'Пауза выбора';
  document.body.dataset.surface = live && !paused && (showMenu || probe?.kind==='menu') ? 'menu' : 'board';
}
function switchSurface() {
  if (mode !== 'live' || !directAllowed || (boardLocked() && !probe)) return;
  if(probe){startProbe('menu',probe.reason);return;}
  clearBoardLook();
  surface = surface === 'menu' ? 'board' : 'menu';
  clearFocus();
  renderPanel();
  syncSurface();
  feedback(surface === 'menu' ? 'Выбор в меню' : 'Выбор на доске');
  say(surface === 'menu' ? 'Удержите взгляд на нужной карточке. После выбора переведите взгляд.' : 'Удержите взгляд на фигуре или на подсвеченной клетке хода.');
}
byId('surface-toggle').onclick = switchSurface;

// A hidden tab stops the camera at once, but keeps the loaded models for a few
// minutes so that coming back does not reload ~23 MB.
const PARK_MS=5*60*1000;
let parkedEngine=null, parkTimer=0;
function takeParked(){const e=parkedEngine;parkedEngine=null;clearTimeout(parkTimer);return e;}
function releaseCamera(keepEngine=false) {
  session++;
  cancelAnimationFrame(frame);
  if (stream) for (const track of stream.getTracks()) track.stop();
  stream = null; video.srcObject = null;
  showPreview(false);
  if (engine && keepEngine) {
    takeParked()?.close();
    parkedEngine=engine;engine=null;
    parkTimer=setTimeout(()=>takeParked()?.close(),PARK_MS);
  }
  if (engine) { engine.close(); engine = null; }
  if (!keepEngine) takeParked()?.close();
  clearFocus(); hold.guard = null;
  eyeClock.reset();
  changedPoseClock.reset();releaseAfterLoss=false;
  recentVectors=[];smooth=null;lastSeen=null;missingSince=null;
  resizing=false;clearTimeout(resizeTimer);sampleTimes=[];lastMetrics=0;
}
function end(message) {
  clearTimeout(reconnectTimer);
  resumeState=null;
  calPause.disabled=false;
  setCalPaused(false);
  releaseCamera();
  probe=null;paused=false;suggestedPiece=null;directAllowed=true;zoomAssisted=false;
  mode = 'manual'; profile = null; calibration = null; surface = 'board';
  recentVectors = []; smooth = null; lastSeen = null; missingSince = null;
  calibrationView(false);
  signal.hidden = true; byId('camInfo').hidden = true;
  start.textContent = 'Начать калибровку'; start.disabled = false; stop.hidden = true;
  renderPanel(); syncSurface();
  if (message) say(message);
}
const MAX_RECONNECTS=12;
let reconnects=0,reconnectTimer=0;
function cameraLost(message){
  suspendCamera();
  if(!byId('calibration').hidden)byId('cal-message').textContent=message;
  say(message);feedback(message);
  scheduleReconnect();
}
function scheduleReconnect(){
  clearTimeout(reconnectTimer);
  if(++reconnects>MAX_RECONNECTS){reconnects=0;end('Камера так и не подключилась. Проверьте камеру и перезагрузите страницу. Играть можно и мышью.');return;}
  mode='suspended';
  reconnectTimer=setTimeout(()=>{if(mode==='suspended' && !document.hidden)launch();},5000);
}
function suspendCamera(){
  if(mode==='manual' || mode==='suspended')return;
  resumeState??={mode,device:stream?.getVideoTracks()[0]?.getSettings().deviceId,calPaused};
  releaseCamera(true);
  mode='suspended';
}
function resumeCamera(){
  if(document.hidden || mode!=='suspended')return;
  launch();
}
function returningFrame(vector,now){
  if(!eyesReady(vector,now))return;
  const previous=resumeState;
  resumeState=null;
  calPause.disabled=false;
  if(previous.mode==='live'){
    mode='live';calibrationView(false);signal.hidden=false;
    if(probe){
      const step=probe.trial;
      startProbe(probe.kind,probe.reason);
      if(step!==undefined){probe.trial=step;updateMenuTrial();}
      return;
    }
    enterMenu(paused?'Выбор на паузе. Посмотрите на «Возобновить выбор».':
      selectedPiece?'Камера снова видит глаза. Продолжите выбор хода.':'Камера снова видит глаза. Посмотрите на белую фигуру.');
    if(selectedMove){
      const confirm=(panelActions()?byId('targets'):boardActions.node).querySelector('[data-action="confirm"]');
      if(confirm?.getClientRects().length){
        hold.afterAction(confirm.getBoundingClientRect(),profile?.uncertaintyPx);
        say('Ход ожидает подтверждения. Переведите взгляд на доску, затем на «Подтвердить».');
      }
    }
    feedback(paused?'Выбор на паузе':'Управление взглядом включено');
  }else if(previous.mode==='review'){
    mode='review';showPreview(false);showReview(now);
  }else{
    mode='calibrating';showPreview(false);
    if(calibration.acceptedAt!==null){countdownEnds=0;calibration.acceptedAt=now;}
    else {countdownEnds=now+3000;calibration.restartPoint(countdownEnds);}
    paintPoint();
  }
  if(previous.calPaused && mode!=='live')calPause.click();
}
const positionSection=board.closest('.position'),gameLayout=positionSection.parentNode;
const calibrationSquares=['b1','g6'];
let previewCellSize=0,estimatedTile=null;
function showCalibrationBoard(show){
  byId('calibration').dataset.boardPreview=String(show);
  if(!show){estimatedTile?.classList.remove('cal-estimate');estimatedTile=null;}
}
function calibrationView(active) {
  byId('calibration').hidden = !active;
  document.body.classList.toggle('calibrating', active);
  document.querySelector('main').inert = active;
  suspendBoardInput(active);
  // Keyboard users land inside the calibration screen, not on an inert page.
  if(active && keyboard)queueMicrotask(()=>byId('cal-pause')?.focus());
  showCalibrationBoard(false);
  if(active){
    // Measure the playing board with the same header and board layout used on entry to play.
    byId('pause').hidden=false;
    if(positionSection.parentNode!==gameLayout)gameLayout.prepend(positionSection);
    const r=board.getBoundingClientRect(),preview=byId('cal-board-preview');
    const overlay=byId('calibration');
    overlay.style.setProperty('--board-left',r.left+'px');
    overlay.style.setProperty('--board-top',r.top+'px');
    overlay.style.setProperty('--board-size',r.width+'px');
    preview.append(positionSection);
    positionSection.inert=true;
  }else{
    if(positionSection.parentNode!==gameLayout)gameLayout.prepend(positionSection);
    positionSection.inert=false;
    byId('cal-point').hidden=true;showPreview(false);
  }
}
function markEstimate(vector){
  const at=calibration.map?.predict(vector),r=board.getBoundingClientRect();
  const col=at ? Math.floor((at.x-r.left-board.clientLeft)*8/board.clientWidth) : -1;
  const row=at ? Math.floor((at.y-r.top-board.clientTop)*8/board.clientHeight) : -1;
  const tile=row>=0 && row<8 && col>=0 && col<8 ? boardElements.get(sqName(row,col)) : null;
  if(estimatedTile!==tile){
    estimatedTile?.classList.remove('cal-estimate');
    tile?.classList.add('cal-estimate');estimatedTile=tile;
  }
}

function showPreview(visible) {
  const preview=byId('cal-camera');
  preview.hidden=!visible;
  if(preview.srcObject!==(visible?stream:null))preview.srcObject=visible?stream:null;
}

const pointNames=['Центр','Слева вверху','Справа вверху','Справа внизу','Слева внизу','Клетка b1','Клетка g6'];
const reviewReadMs=8000;
// Without a map there is no card fallback. Keep repeating hands-free, but wait
// longer each time, and give up politely only after many attempts.
const REVIEW_WAITS=[8000,20000,40000,60000];
const MAX_UNMAPPED=8;
function reviewWait(c){return c.menuProfile ? reviewReadMs : REVIEW_WAITS[Math.min(Math.max(c.unmappedFailures-1,0),REVIEW_WAITS.length-1)];}
function autoRetryStopped(c){return !c.menuProfile && c.unmappedFailures>=MAX_UNMAPPED;}
let pointLosses=0,lossPoint=-1,waitingSince=0,eyesHintShown=false,resumePoint=false,reviewTick=0;
let calPaused=false,reviewSince=0;
const paceSelect=byId('cal-pace'),calPause=byId('cal-pause');
try {const stored=localStorage.getItem('chess-gaze.cal-pace');if(stored==='steady' || stored==='slow')paceSelect.value=stored;} catch {}
paceSelect.onchange=()=>{
  try {localStorage.setItem('chess-gaze.cal-pace',paceSelect.value);} catch {}
  if(!calibration)return;
  calibration.setPace(paceSelect.value==='slow',countdownEnds || performance.now());
  if(!calPaused && mode==='calibrating')paintPoint();
};
function setCalPaused(value){
  calPaused=value;
  byId('calibration').dataset.paused=String(value);
  calPause.setAttribute('aria-pressed',String(value));
  calPause.textContent=value?'Продолжить':'Пауза';
}
calPause.onclick=()=>{
  if(!calibration)return;
  setCalPaused(!calPaused);
  eyeClock.reset();
  if(calPaused){
    byId('cal-title').textContent='Калибровка на паузе';
    byId('cal-message').textContent='Продолжим сами, когда вы полминуты посмотрите на экран. Или нажмите «Продолжить».';
    return;
  }
  const now=performance.now();
  if(mode==='waiting'){waitForEyes('Проверка камеры');return;}
  if(mode==='review'){showReview(now);return;}
  if(calibration.acceptedAt!==null)calibration.acceptedAt=now;
  else {
    countdownEnds=countdownEnds ? now+3000 : 0;
    calibration.restartPoint(countdownEnds || now);
  }
  paintPoint();
};
function waitForEyes(title) {
  showCalibrationBoard(false);
  mode='waiting';eyeClock.reset();countdownEnds=0;
  byId('cal-title').textContent=title;
  waitingSince=performance.now();eyesHintShown=false;
  byId('cal-message').textContent='Посмотрите в камеру. Настройка начнётся сама.';
  byId('cal-point').hidden=true;
  byId('cal-recovery').hidden=true;
  showPreview(true);
}

function eyesReady(vector,now) {
  const valid=vector?.length===4 && vector.every(Number.isFinite);
  eyeClock.observe(valid,now);
  return valid && eyeClock.elapsed>=750 && eyeClock.samples>=4;
}
function layoutPoints() {
  const width = window.innerWidth, height = window.innerHeight;
  const left=Math.max(32,width*.1),right=width-left,top=Math.max(56,height*.18);
  const bottom=Math.min(height*.84,byId('cal-controls').getBoundingClientRect().top-32);
  const checks=calibrationSquares.map(square=>{
    const r=boardElements.get(square).getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};
  });
  return [{x:(left+right)/2,y:(top+bottom)/2},{x:left,y:top},{x:right,y:top},
    {x:right,y:bottom},{x:left,y:bottom},...checks];
}
function paintPoint() {
  const c = calibration, dot = byId('cal-point'), p = c.points[c.id];
  dot.dataset.countdown = countdownEnds ? String(Math.max(1,Math.ceil((countdownEnds-performance.now())/1000))) : '';
  dot.hidden = mode === 'review';
  dot.style.left = p.x + 'px'; dot.style.top = p.y + 'px';
  dot.style.setProperty('--progress', c.progress);
  const sampled=c.acceptedAt!==null, control=c.checks.includes(c.id);
  showCalibrationBoard(control);
  const radius=c.checkRadii.get(c.id);
  const onSquare=control && Math.max(c.errors.get(c.id),radius)<=previewCellSize/2;
  dot.classList.toggle('recorded',sampled && !onSquare);
  dot.classList.toggle('verified',sampled && onSquare);
  dot.classList.remove('retrying');
  const repeated=c.repeatIds.includes(c.id);
  const stage=control ? 'Проверка '+(c.checks.indexOf(c.id)+1)+' из '+c.checks.length :
    c.prior ? 'Замер центра' : 'Замер '+(c.id+1)+' из 5';
  byId('cal-title').textContent=countdownEnds ? 'Глаза видны. Приготовьтесь' :
    (repeated?'Повтор · ':'')+stage+' · '+pointNames[c.id];
  const hint=countdownEnds ? 'Сначала запишем направления взгляда, затем проверим точность.' :
    sampled ? (control ? (onSquare?'Клетка '+calibrationSquares[c.id-5]+' распознана.':'Замер записан. Проверяем, какой размер цели подойдёт.') :
      'Замер записан. Оставайтесь на круге до его перемещения.') : control && c.hint.startsWith('Переведите взгляд') ?
      'Смотрите на круг. Рамка показывает клетку, которую определяет камера.' : c.hint;
  const message = byId('cal-message');
  if (message.textContent !== hint) message.textContent = hint;
}
function beginCal(recover=false) {
  changedPoseClock.reset();releaseAfterLoss=false;
  suggestedPiece=null;calPause.disabled=false;
  setCalPaused(false);
  recoverySurface=recover ? surface : null;
  const prior=recover && (calibration?.profile || calibration?.menuProfile) &&
    calibratedSize?.width===innerWidth && calibratedSize?.height===innerHeight ? calibration : null;
  probe=null;paused=false;resizing=false;clearTimeout(resizeTimer);
  clearFocus(); hold.guard = null; surface = 'board'; mode = 'calibrating';
  profile = null; recentVectors = []; smooth = null; missingSince = null; lastSeen = null;
  start.textContent = 'Настроить заново'; start.disabled = false;
  stop.hidden=false;
  syncSurface(); calibrationView(true);
  byId('cal-recovery').hidden = true; signal.hidden = true;
  const now = performance.now();
  previewCellSize=board.clientWidth/8;
  const points=layoutPoints();
  calibration = new ScreenCalibration(points,now,prior,paceSelect.value);
  calibratedSize = viewport = {width:window.innerWidth, height:window.innerHeight};
  waitForEyes(prior?'Восстановим управление взглядом':'Проверка камеры');
}
const PAUSE_AUTO_RESUME_MS=30000;
// A pause left on by a helper must not trap a player who cannot use their hands.
function pausedFrame(vector,now){
  if(eyesReady(vector,now) && eyeClock.elapsed>=PAUSE_AUTO_RESUME_MS)calPause.click();
}
function calibrationFrame(vector, now) {
  if(calPaused)return;
  if(mode==='waiting'){
    if(!eyesReady(vector,now)){
      if(!eyesHintShown && now-waitingSince>=10000){
        eyesHintShown=true;
        byId('cal-title').textContent='Камера пока не видит глаза';
        byId('cal-message').textContent='Лицо должно быть в окошке целиком, глаза открыты. Сядьте напротив экрана. Помогает свет спереди.';
      }
      return;
    }
    mode='calibrating';showPreview(false);
    if(resumePoint){
      // Coming back to the same point: no countdown, short settle time.
      resumePoint=false;countdownEnds=0;
      calibration.restartPoint(now,true);
    }else{
      countdownEnds=now+3000;
      calibration.restartPoint(countdownEnds);
    }
    paintPoint();return;
  }
  if (countdownEnds && now < countdownEnds) { paintPoint(); return; }
  countdownEnds = 0;
  if(calibration.checks.includes(calibration.id))markEstimate(calibration.acceptedAt===null?vector:calibration.fixes[calibration.id].center);
  const result = calibration.update(vector, now);
  if (result === 'waiting') {
    if(lossPoint!==calibration.id){lossPoint=calibration.id;pointLosses=0;}
    if(++pointLosses>=4){
      pointLosses=0;
      calibration.review([calibration.id],'Камера часто теряет глаза на этой точке.','signal');
      mode='review';showReview(now);return;
    }
    resumePoint=true;
    waitForEyes('Вернитесь в кадр. Продолжим с того же круга');return;
  }
  if (result === 'accepted') pointLosses=0;
  if (result === 'complete') {
    useCalibration(calibration.profile,false);
    return;
  }
  if (result === 'review') {
    mode='review';
    showReview(now);
    return;
  }
  paintPoint();
}
function showReview(now){
  const c=calibration, ids=[...c.missed.keys()],dot=byId('cal-point');
  reviewSince=now;eyeClock.reset();
  const hasMap=Boolean(c.menuProfile);
  byId('try-menu').hidden=!hasMap;
  const names=ids.map(i=>pointNames[i].toLocaleLowerCase('ru')).join(', ');
  const reason=c.missed.get(ids[0]);
  const geometry=c.reviewKind==='geometry';
  showCalibrationBoard(!geometry && c.checks.includes(c.id));
  const fallback=hasMap && c.validationFailures>=2;
  // After the first failure without a map, slow the pace down automatically.
  if(!hasMap && c.unmappedFailures>=1 && paceSelect.value!=='slow'){
    paceSelect.value='slow';c.setPace(true,now);
    try {localStorage.setItem('chess-gaze.cal-pace','slow');} catch {}
  }
  if(autoRetryStopped(c)){
    stopByChoice('Камера не смогла надёжно определить направление взгляда, поэтому мы её выключили. Помощнику: поставьте свет спереди, камеру по центру над экраном, затем нажмите «Начать калибровку». Играть можно и мышью.');
    return;
  }
  byId('cal-title').textContent=fallback?'Перейдём к крупным карточкам':geometry?'Уточним направления взгляда':'Повторим измерение';
  reviewNote=reason+' '+(fallback?'Крупные карточки надёжнее при неточном взгляде.':
    (c.unmappedFailures>=2?'Можно отдохнуть. Помощнику: свет спереди и камера по центру над экраном помогают. ':'')+
    (geometry?'Ориентиры для повтора — '+names+'.':'Круг останется на том же месте.'));
  paintReviewCountdown(now);
  byId('repair').textContent='Повторить сейчас';
  byId('repair').hidden=false;
  byId('cal-recovery').hidden=false;
  dot.hidden=geometry;
  if(!geometry){
    const p=c.points[c.id];
    dot.style.left=p.x+'px';dot.style.top=p.y+'px';dot.dataset.countdown='';
    dot.style.setProperty('--progress',0);
    dot.classList.remove('recorded','verified');dot.classList.add('retrying');
  }
}
let reviewNote='';
function paintReviewCountdown(now){
  const left=Math.max(0,Math.ceil((reviewWait(calibration)-(now-reviewSince))/1000));
  const fallback=calibration.menuProfile && calibration.validationFailures>=2;
  const text=reviewNote+' '+(left>0 ? (fallback?'Карточки откроются через '+left+' с.':'Повторим сами через '+left+' с.') :
    'Продолжим, как только камера увидит глаза.');
  const message=byId('cal-message');
  if(message.textContent!==text)message.textContent=text;
  const dot=byId('cal-point');
  if(!dot.hidden)dot.dataset.countdown=String(Math.max(1,left));
}
function reviewFrame(vector,now){
  if(calPaused)return;
  const ready=eyesReady(vector,now);
  if(now-reviewTick>=250){reviewTick=now;paintReviewCountdown(now);}
  if(!ready || now-reviewSince<reviewWait(calibration))return;
  if(calibration.menuProfile && calibration.validationFailures>=2)useCalibration(calibration.menuProfile,true);
  else repeatCalibration(now);
}
function repeatCalibration(now){
  if(mode!=='review' || !calibration.retry(now))return;
  mode='calibrating';byId('cal-recovery').hidden=true;paintPoint();
}
function useCalibration(candidate,coarse){
  const watched=byId('cal-point').getBoundingClientRect();
  calibration.prior=null;profile=candidate;mode='live';recentVectors=[];smooth=null;
  calibrationView(false);signal.hidden=false;cellSize=board.clientWidth/8;
  const errorInSquares=Math.max(profile.uncertaintyPx/cellSize,
    ...Array.from(calibration.checkRadii.values(),radius=>radius/previewCellSize));
  directAllowed=!coarse && errorInSquares<=1.15;
  zoomAssisted=directAllowed && errorInSquares>.5;
  if(!directAllowed || recoverySurface==='menu'){
    choiceSurface=surface='menu';probe=null;
    enterMenu('Доска готова. Жёлтое кольцо показывает, куда направлен взгляд по оценке камеры. Удержите взгляд на фигуре или на её крупной карточке.');
    feedback('Выбор на доске или карточке');
    // A coarse map has not been tried on the cards yet: check them before play.
    if(coarse)startProbe('menu','coarse');
  }else{
    surface='board';
    enterMenu(zoomAssisted?'Доска готова. Удержите взгляд на участке с нужной фигурой, затем выберите клетку в увеличении.':phase==='piece'?'Доска готова. Жёлтое кольцо показывает, куда направлен взгляд по оценке камеры. Удержите взгляд на белой фигуре, чтобы увидеть её ходы.':
    'Доска готова. Продолжайте партию с текущей позиции.');
    feedback('Выбор на доске');
  }
  if(watched.width)hold.afterAction(watched,profile?.uncertaintyPx);
}
byId('try-menu').onclick=()=>{
  if(mode==='review' && calibration.menuProfile)useCalibration(calibration.menuProfile,true);
};
byId('repair').onclick=()=>repeatCalibration(performance.now());
byId('use-buttons').onclick = stopByChoice;

function hitButton(el, point) {
  if (!el || !el.getClientRects().length || el.hidden || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
  if(!el.contains(point.visible))return false;
  const r = el.getBoundingClientRect();
  const inset = Math.min(7, r.height * .1);
  return point.x >= r.left + inset && point.x <= r.right - inset && point.y >= r.top + inset && point.y <= r.bottom - inset;
}
function gazeTarget(point) {
  const {x,y,uncertaintyPx} = point;
  const view=window.visualViewport;
  const left=view?.offsetLeft || 0, top=view?.offsetTop || 0;
  if(x<left || y<top || x>=left+(view?.width ?? innerWidth) || y>=top+(view?.height ?? innerHeight))return null;
  point.visible=document.elementFromPoint(x,y);
  if(!point.visible)return null;
  if(hitButton(byId('pause'),point))return controlTarget(byId('pause'));
  if(!paused && !confirming && hitButton(stop,point))return {id:'control:stop',el:stop,title:stop.textContent,dwellMs:1500,run:askStopCamera};
  if(paused && hitButton(byId('dwell-speed'),point))return controlTarget(byId('dwell-speed'));
  if(paused || resizing)return null;
  const toggle = byId('surface-toggle');
  if (hitButton(toggle,point)) return {id:'surface:'+surface, el:toggle, title:toggle.textContent.trim(), dwellMs:760, run:switchSurface};
  if(probe){
    if(hitButton(byId('dwell-speed'),point))return controlTarget(byId('dwell-speed'));
    if(hitButton(start,point))return controlTarget(start);
    if(probe.kind==='menu'){
      const el=byId('practice');
      return hitButton(el,point)?{id:'practice:menu',el,title:'Пробный выбор',dwellMs:650,run:finishProbe}:null;
    }
    const el=boardElements.get(probe.square);
    const r=el?.getBoundingClientRect();
    if(!r || !el.contains(point.visible) || x<r.left || x>=r.right || y<r.top || y>=r.bottom)return null;
    return {id:'practice:'+probe.square,el,title:probe.square,dwellMs:650,run:finishProbe};
  }
  for (const el of [byId('new-game'),byId('claim'),start]) {
    if (hitButton(el,point)) return {id:'control:'+el.id, el, title:el.textContent, dwellMs:1150, run:el===start ? askRecalibrate : ()=>el.click()};
  }
  if(boardLocked() ? !panelActions() : surface==='board'){
    if(boardLocked())return boardActions.buttons.find(({el})=>el.contains(point.visible)) || null;
    return board.contains(point.visible) ? boardGazeAt(x,y,uncertaintyPx) : null;
  }
  if(!boardLocked() && board.contains(point.visible)){
    const tile=point.visible.closest('.sq');
    const choice=boardChoices.find(c=>c.square===tile?.dataset.square);
    if(!choice)return null;
    return {id:'menu-board:'+phase+':'+choice.square,el:tile,title:choice.label,dwellMs:650,run:()=>{
      if(phase==='move'){handleBoardClick(choice.square,'menu');return;}
      suggestedPiece=choice;choiceSurface='menu';
      enterMenu('Проверьте название фигуры. Чтобы выбрать её, удержите взгляд на карточке «Выбрать».');
    }};
  }
  const i = targets.findIndex(el=>hitButton(el,point));
  if (i < 0 || !slotActions[i]) return null;
  const cfg = slotActions[i];
  return {id:`menu:${phase}:${i}:${cfg.title}`, el:targets[i], title:cfg.title, dwellMs:Math.max(650,cfg.dwellMs || 0), run:()=>activate(i), preview:()=>{if(cfg.move || cfg.group){previewTile=i;renderBoard();}}};
}
function dwell(vector,now) {
  const raw = profile.predict(vector);
  if (!raw) {
    if(profile.hasPose(vector)){
      changedPoseClock.reset();
      // Looking beyond the screen is a release gesture, not a change of head pose.
      clearFocus();hold.pause(now);clearBoardLook();recentVectors=[];smooth=null;lastSeen=null;missingSince=null;
      if(!paused)feedback('Взгляд вне области выбора');
      return;
    }
    trackingPause(now,'Верните голову в положение калибровки');
    return;
  }
  changedPoseClock.reset();
  raw.x*=window.innerWidth/calibratedSize.width; raw.y*=window.innerHeight/calibratedSize.height;
  raw.uncertaintyPx*=Math.max(window.innerWidth/calibratedSize.width,window.innerHeight/calibratedSize.height);
  if(probe && !paused && !resizing){
    if(lastSeen!==null && now-lastSeen<=MAX_SAMPLE_GAP_MS)probe.validMs+=now-lastSeen;
    if(probe.validMs>11000){
      if(probe.reason==='resize'){beginCal();say('После изменения окна требуется новая настройка.');return;}
      if(probe.reason==='drift'){beginCal(true);say('Уточним настройку под новую позу. Это короче полной настройки.');return;}
      if(probe.kind==='board'){directAllowed=false;startProbe('menu','initial');return;}
      feedback('Цель пока не выбрана. Можно настроить взгляд заново или выключить камеру.');
    }
  }
  if (lastSeen !== null && now - lastSeen > MAX_SAMPLE_GAP_MS) { clearFocus(); recentVectors = []; smooth = null; }
  lastSeen = now; missingSince = null;
  recentVectors.push(raw);
  if (recentVectors.length > 3) recentVectors.shift();
  const middle = axis=>recentVectors.map(p=>p[axis]).sort((a,b)=>a-b)[Math.floor(recentVectors.length/2)];
  const x = middle('x'), y = middle('y');
  const jump = smooth ? Math.hypot(smooth.x-x,smooth.y-y) : Infinity;
  const alpha = jump > Math.max(12,board.clientWidth/18) ? .85 : .49;
  smooth = smooth ? {x:smooth.x+(x-smooth.x)*alpha, y:smooth.y+(y-smooth.y)*alpha} : {x,y};
  const onScreen=smooth.x>=0 && smooth.y>=0 && smooth.x<innerWidth && smooth.y<innerHeight;
  gazeCursor.hidden=!onScreen;
  if(onScreen)gazeCursor.style.transform='translate('+smooth.x+'px,'+smooth.y+'px) translate(-50%,-50%)';
  if (now < navCooldownUntil) return;
  const point={...smooth,uncertaintyPx:raw.uncertaintyPx};
  const hit=gazeTarget(point);
  if(releaseAfterLoss){
    if(boardLocked() && hit)hold.afterAction(hit.el.getBoundingClientRect(),profile?.uncertaintyPx);
    releaseAfterLoss=false;
  }
  const timedHit = hit && {...hit,dwellMs:(hit.dwellMs || 650)*dwellMs/650};
  const result = hold.update(timedHit,smooth,now);
  markAim(!result.guarded && hit?.el.classList.contains('sq')?hit.el:null);
  if (!result.settled) {
    if (!hold.settled) clearIndication();
    if (!highlight && !probe && !paused){
      const tile=point.visible?.closest('.sq');
      if(result.guarded)feedback('Переведите взгляд к следующей цели');
      else if(boardLocked())feedback('Удержите взгляд на нужном действии');
      else if(!hit && tile && phase==='piece' && tile.dataset.piece){
        const piece=tile.dataset.piece;
        feedback(tile.dataset.square+' · '+boardPieceLabel(piece)+(piece===piece.toLowerCase()?'. Сейчас ход белых.':'. У этой фигуры нет хода.'));
      }else if(!onScreen)feedback('Взгляд за пределами экрана');
      else if(tile)feedback('Камера видит взгляд · '+tile.dataset.square);
      else feedback(surface==='menu'?'Выбор на доске или карточке':'Камера видит взгляд · вне доски');
    }
    return;
  }
  if (highlight?.id !== hit.id || highlight.el !== hit.el) {
    clearIndication(); hit.preview?.();
    highlight = {id:hit.id, el:hit.el}; hit.el.classList.add('focused');
    feedback('Взгляд на «'+hit.title+'»');
  }
  hit.el.style.setProperty('--progress',result.progress);
  if (result.activate) {
    const r = hit.el.getBoundingClientRect();
    const guard = {left:Math.min(r.left,smooth.x-8),right:Math.max(r.right,smooth.x+8),top:Math.min(r.top,smooth.y-8),bottom:Math.max(r.bottom,smooth.y+8)};
    recenter(hit.el,r);
    clearFocus(); keyboard=false;hit.run();
    if (mode === 'live') hold.afterAction(guard,profile?.uncertaintyPx);
  }
}
// Cell-sized targets have a meaningful centre; use them to follow slow drift.
const DRIFT_ALPHA=.2;
function recenter(el,r){
  if(!profile?.nudge || !smooth || !(el.classList.contains('sq') || el.classList.contains('zoom-square')))return;
  const sx=innerWidth/calibratedSize.width, sy=innerHeight/calibratedSize.height, cell=board.clientWidth/8;
  const dx=(r.left+r.width/2-smooth.x)*DRIFT_ALPHA/sx, dy=(r.top+r.height/2-smooth.y)*DRIFT_ALPHA/sy;
  const atLimit=profile.nudge(dx,dy,cell*.5/sx,cell*1.5/sx);
  if(atLimit && !probe && !profile.driftChecked){profile.driftChecked=true;startProbe(directAllowed?'board':'menu','drift');}
}
function trackingPause(now,text,missingFrame=false) {
  if(missingFrame)hold.missingFrame(now);else hold.pause(now);
  changedPoseClock.observe(!missingFrame,now);
  recentVectors=[];smooth=null;
  missingSince ??= now;
  if (now - missingSince >= 230) { gazeCursor.hidden=true;markAim(null);clearIndication(); clearBoardLook(); feedback(text); }
  if(now-missingSince>=1000){releaseAfterLoss=true;hold.reset();}
  if(!paused && !missingFrame && changedPoseClock.elapsed>=POSE_CHANGE_MS)beginCal(true);
}
function missing(now) {
  if (mode === 'calibrating' || mode === 'waiting') calibrationFrame(null,now);
  else if (mode === 'review' || mode === 'returning') eyeClock.observe(false,now);
  else if (mode === 'live') trackingPause(now,'Камера ищет глаза. Вернитесь в кадр, игра продолжится с этой позиции.',true);
}

function askStopCamera(){
  returnSlot=0;
  confirming={title:'Выключить камеру? Снова включить её взглядом будет нельзя.',label:'Выключить камеру',run:stopByChoice};
  enterMenu('Выключить камеру или продолжить игру?');
}
function askRecalibrate(){
  if(probe){start.click();return;}
  returnSlot=0;
  confirming={title:'Настроить взгляд заново?',label:'Настроить заново',run:()=>start.click()};
  enterMenu('Настроить заново или продолжить игру?');
}
function controlTarget(el){
  return {id:'control:'+el.id,el,title:el.textContent,dwellMs:950,run:()=>el.click()};
}
byId('dwell-speed').onclick=()=>{
  dwellMs=DWELL_TIMES[(DWELL_TIMES.indexOf(dwellMs)+1)%DWELL_TIMES.length];
  try {localStorage.setItem('chess-gaze.dwell-ms',String(dwellMs));} catch { /* Session setting still applies. */ }
  clearFocus();syncSurface();
};
function startProbe(kind,reason){
  surface=kind==='menu'?'menu':'board';
  if(kind==='menu')choiceSurface='menu';
  const square=selectedPiece?.from || pieceGroups().find(g=>g.from==='e2')?.from || pieceGroups()[0]?.from || 'e4';
  probe={kind,reason,square,validMs:0};
  if(reason==='coarse')probe.trial=0;
  clearFocus();hold.guard=null;lastSeen=null;recentVectors=[];smooth=null;
  renderPanel();renderBoardActions();syncSurface();
  heading.textContent=kind==='menu'?'Посмотрите на пробную карточку':'Проверьте выбор на доске';
  if(reason==='coarse'){updateMenuTrial();return;}
  const prefix=reason==='resize'?'Размер окна изменился. ':reason==='drift'?'Похоже, вы сменили позу. Проверим выбор. ':'';
  say(prefix+(kind==='menu'?'Удержите взгляд на карточке «Пробный выбор».':'Удержите взгляд на подсвеченной клетке '+square+'.')+' Позиция сохранится.');
  feedback(kind==='menu'?'Проверка выбора взглядом':'Проверка выбора клетки');
}
function updateMenuTrial(){
  byId('practice-area').dataset.step=String(probe.trial);
  heading.textContent='Проверка меню · '+(probe.trial+1)+' из 3';
  const radii=calibration ? [...calibration.checkRadii.values()] : [];
  const radius=Math.max(...radii);
  let evidence='';
  if(radii.length) evidence=Number.isFinite(radius) ?
    (radius>previewCellSize ? 'Камера определяет взгляд не точнее '+Math.max(2,Math.round(radius/previewCellSize))+' клеток, поэтому выбирать будем на крупных карточках. ' : '') :
    'Камера часто определяла взгляд за пределами проверяемой области. ';
  else if(calibration?.map) evidence='Координаты контрольной клетки пока получить не удалось. ';
  say((probe.trial===0?evidence:'')+'Удержите взгляд на подсвеченной карточке.');
  feedback('Проверка управления взглядом');
}
function finishProbe(){
  if(probe?.trial!==undefined && probe.trial<2){
    probe.trial++;probe.validMs=0;clearFocus();updateMenuTrial();return;
  }
  probe=null;
  enterMenu(boardLocked()?'Продолжите выбор действия.':surface==='menu'?'Удержите взгляд на нужной карточке. Можно также посмотреть на фигуру на доске и проверить её название.':'Доска готова. Удержите взгляд на белой фигуре.');
  feedback(surface==='menu'?'Выбор в меню':'Выбор на доске');
}
function togglePause(){
  if(mode!=='live')return;
  paused=!paused;clearFocus();hold.guard=null;recentVectors=[];smooth=null;lastSeen=null;
  syncSurface();feedback(paused?'Выбор на паузе':'Выбор включён');
  say(paused?'Можно рассмотреть позицию. Для продолжения выберите «Возобновить выбор».':
    probe?'Продолжите пробный выбор.':'Выбор взглядом возобновлён.');
}
function recordFrame(now,elapsed){
  sampleTimes.push(now);
  sampleTimes=sampleTimes.filter(t=>now-t<=3000);
  inferMs=elapsed;
  if(now-lastMetrics<700)return;
  lastMetrics=now;
  const fps=sampleTimes.length>1 ? 1000*(sampleTimes.length-1)/(now-sampleTimes[0]) : 0;
  const boardWidth=board.clientWidth;
  if(boardWidth)cellSize=boardWidth/8;
  const error=Number.isFinite(profile?.validationErrorPx) ? ' · Средняя ошибка: '+(profile.validationErrorPx*Math.max(innerWidth/calibratedSize.width,innerHeight/calibratedSize.height)/cellSize).toLocaleString('ru',{maximumFractionDigits:2})+' клетки' : '';
  byId('metrics').textContent=fps.toLocaleString('ru',{maximumFractionDigits:1})+' кадров/с · Обработка: '+Math.round(inferMs)+' мс'+error;
}
async function launch(){
  if(document.hidden)return;
  if(engine){beginCal();return;}
  if(mode==='loading')return;
  const token=++session;mode='loading';start.disabled=true;stop.hidden=false;
  renderPanel();
  if(resumeState){
    setCalPaused(false);calPause.disabled=true;
    calibrationView(true);byId('cal-point').hidden=true;byId('cal-recovery').hidden=true;
    byId('cal-title').textContent='Возвращаем управление взглядом';
    byId('cal-message').textContent='Подключаем камеру. Посмотрите на экран, чтобы продолжить.';
  }
  say('Подключаем распознавание глаз. Если браузер запросит доступ к камере, разрешите его.');
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('unsupported');
    const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'user'},width:{ideal:960},height:{ideal:720}},audio:false});
    if(token!==session){source.getTracks().forEach(t=>t.stop());return;}
    stream=source;source.getVideoTracks()[0].addEventListener('ended',()=>{if(token===session)cameraLost('Камера отключилась. Подключим её снова автоматически.');});
    video.srcObject=source;byId('camInfo').hidden=false;await video.play();
    if(token!==session)return;
    // Never leave the player on "Подключаем…" forever.
    let timer;
    const model=takeParked() || await Promise.race([openVision(),new Promise((_,reject)=>{timer=setTimeout(()=>{const e=Error('timeout');e.name='VisionTimeoutError';reject(e);},90000);})])
      .finally(()=>clearTimeout(timer));
    reconnects=0;
    if(token!==session){model.close();return;}engine=model;
    if(resumeState && calibration && resumeState.mode!=='loading' &&
      resumeState.device===source.getVideoTracks()[0].getSettings().deviceId &&
      viewport?.width===innerWidth && viewport?.height===innerHeight){
      mode='returning';eyeClock.reset();showPreview(true);
      byId('cal-message').textContent='Держите глаза в кадре. Игра продолжится автоматически.';
      start.disabled=false;
    }else{resumeState=null;beginCal();}
    let lastVideo=-1, lastTick=performance.now(), lateFrames=0, reduced=false, videoMovedAt=performance.now();
    async function tick(now){
      try{await tickFrame(now);}
      catch(error){
        console.error(error);
        if(token===session)end('Внутренняя ошибка распознавания. Перезагрузите страницу. Играть можно и мышью.');
      }
    }
    async function tickFrame(now){
      if(token!==session)return;
      if(video.currentTime!==lastVideo)videoMovedAt=now;
      else if(now-videoMovedAt>4000 && !calPaused){
        cameraLost('Камера перестала передавать изображение. Проверьте шторку камеры или подключение. Подключим её снова автоматически.');
        return;
      }
      if(now-lastTick>=frameInterval() && video.readyState>=2 && video.videoWidth>0 && video.videoHeight>0 && video.currentTime!==lastVideo){
        lastVideo=video.currentTime;lastTick=now;
        let vector, received;
        try {
          vector=await model.detect(video,now,video.videoWidth,video.videoHeight);
          if(token!==session)return;
          if(calPaused){pausedFrame(vector,now);frame=requestAnimationFrame(tick);return;}
          received=performance.now();
          recordFrame(now,received-now);
        }
        catch {if(token!==session)return;end('Не удалось обработать кадр с камеры. Перезагрузите страницу, чтобы снова играть взглядом.');return;}
        procTimes.push(received-now);if(procTimes.length>20)procTimes.shift();
        if(procTimes.length>=8 && frameAgeLimit()>MAX_FRAME_AGE_MS)adaptDwell();
        if(received-now>frameAgeLimit()){
          clearFocus();lastSeen=null;recentVectors=[];smooth=null;hold.pause(received);
          missingSince=null;
          eyeClock.reset();
          if(++lateFrames>=3){
            const hint='Видео запаздывает. Проверяем работу с уменьшенным кадром.';
            if(mode==='waiting' || mode==='calibrating' || mode==='review')byId('cal-message').textContent=hint;
            else feedback(hint);
            if(!reduced){
              reduced=true;
              try {await source.getVideoTracks()[0].applyConstraints({width:{ideal:480},height:{ideal:360}});} catch { /* Measure the next frames even if the device has a fixed format. */ }
              if(token!==session)return;
            }else if(lateFrames>=10){
              end('Этот компьютер обрабатывает кадры слишком медленно для игры взглядом. Закройте другие программы с видео и перезагрузите страницу. Играть можно и мышью.');
              return;
            }
          }
        }else if(mode==='returning'){
          returningFrame(vector,now);
        }else if(mode==='review'){
          reviewFrame(vector,now);
        }else if(mode==='calibrating' || mode==='waiting')calibrationFrame(vector,now);
        else if(mode==='live'){
          if(vector)dwell(vector,now);else missing(now);
        }
        if(received-now<=frameAgeLimit()){
          if(lateFrames>=3 && mode==='waiting')byId('cal-message').textContent='Посмотрите в камеру так, чтобы были видны глаза.';
          lateFrames=0;
        }
      }else if(now-lastTick>MAX_SAMPLE_GAP_MS)missing(now);
      if(token===session)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
  }catch(error){
    if(token!==session)return;
    if(reconnects>0 && reconnects<MAX_RECONNECTS && error.name!=='NotAllowedError'){scheduleReconnect();return;}
    const messages={VisionTimeoutError:'Модель взгляда не загрузилась за полторы минуты. Перезагрузите страницу. Играть можно и мышью.',NotAllowedError:'Браузер закрыл доступ к камере. Разрешите камеру для этого сайта и перезагрузите страницу.',NotFoundError:'Камера не найдена. Подключите камеру и перезагрузите страницу.',NotReadableError:'Камера занята. Закройте другое приложение с камерой и попробуйте снова.',NoWebGLError:'Браузер не даёт доступ к графическому ускорению (WebGL). Включите аппаратное ускорение в настройках браузера и перезагрузите страницу. Играть можно и мышью.'};
    end(messages[error.name]||'Не удалось включить распознавание. Перезагрузите страницу в браузере с доступом к камере.');
  }
}
function stopByChoice(message){
  try {sessionStorage.setItem('chess-gaze.camera-off','1');} catch {}
  end(typeof message==='string' ? message : 'Камера выключена. Чтобы снова играть взглядом, нажмите «Начать калибровку».');
}
start.onclick=()=>{
  try {sessionStorage.removeItem('chess-gaze.camera-off');} catch {}
  launch();
};
stop.onclick=stopByChoice;
byId('new-game').onclick=requestRestart;
byId('pause').onclick=togglePause;byId('claim').onclick=claimGame;
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspendCamera();else resumeCamera();});
window.addEventListener('pagehide',event=>{if(event.persisted)suspendCamera();else end();});
window.addEventListener('pageshow',resumeCamera);
window.addEventListener('resize',()=>{
  if (!viewport || !['live','waiting','calibrating','review'].includes(mode))return;
  const changed=Math.abs(viewport.width-innerWidth)>30 || Math.abs(viewport.height-innerHeight)>70;
  clearTimeout(resizeTimer);
  if(!changed){resizing=false;return;}
  resizing=true;clearFocus();
  resizeTimer=setTimeout(()=>{
    resizing=false;
    if(mode!=='live'){if(mode==='calibrating' || mode==='waiting' || mode==='review')beginCal();return;}
    viewport={width:innerWidth,height:innerHeight};
    const knownWidth=board.clientWidth;
    if(knownWidth)cellSize=knownWidth/8;
    const errorInSquares=profile.uncertaintyPx*Math.max(innerWidth/calibratedSize.width,innerHeight/calibratedSize.height)/cellSize;
    directAllowed=directAllowed && errorInSquares<=1.15;
    zoomAssisted ||= errorInSquares>.5;
    startProbe(directAllowed && surface==='board'?'board':'menu',profile.validationErrorPx===null?'coarse':'resize');
  },450);
});
window.addEventListener('scroll',()=>{
  if (mode!=='live') return;
  clearFocus(); clearBoardLook(); navCooldownUntil=performance.now()+360;
},{passive:true});
restoreGame();
syncSurface();
const playMode=new URLSearchParams(location.search).get('play');
let autoCamera=playMode!=='manual';
try {
  if(playMode==='gaze' && performance.getEntriesByType('navigation')[0]?.type==='navigate')sessionStorage.removeItem('chess-gaze.camera-off');
  autoCamera &&= !sessionStorage.getItem('chess-gaze.camera-off');
} catch {}
if(autoCamera){
  if(document.hidden){mode='suspended';}else launch();
}
