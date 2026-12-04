import {boardCandidates, zoomSquares, BoardActions} from './board-input.js';
import {pieceArt} from './piece-art.js';
import {openVision} from './vision.js';
import {ScreenCalibration} from './screen-calibration.js';
import {HorizontalCalibration} from './horizontal-gaze.js';
import {readGame, saveGame, notation} from './saved-game.js';
import {GazeHold,MAX_SAMPLE_GAP_MS,ObservationClock} from './gaze-hold.js';
import {
  FILES,NAMES,sqName,parseSq,
  createGame,applyMove,gameStatus,drawClaim,formatMove,
  groupMovesByPiece,pickBotMove,findKing,inCheck
} from './chess.js';

const byId=id=>document.getElementById(id);
const status=byId('status'), start=byId('start'), stop=byId('stop'), video=byId('camera');
const heading=byId('choices'), signal=byId('signal'), arrowLayer=byId('arrow-layer');
const hold = new GazeHold();
let mode = 'manual', session = 0, stream = null, engine = null, frame = 0;
let resumeState=null;
const MAX_CAL_REVIEWS=2;
const horizontalHold=new GazeHold();
const neutralClock=new ObservationClock();
const horizontalControls=byId('horizontal-controls');
let horizontal=null,horizontalIndex=0,horizontalArmed=false,horizontalLastSeen=null;
const query=new URLSearchParams(location.search);
const showDiagnostics=query.has('debug');
const testBoard=query.get('test')==='board';
const preferHorizontal=!testBoard && query.get('mode')==='horizontal';
const MAX_BOARD_ERROR_CELLS=.75;
let surface = 'board', calibration = null, profile = null, viewport = null;
let countdownEnds=0;
let waitingSince=0;
const eyeClock=new ObservationClock();
const changedPoseClock=new ObservationClock();
const gazeCursor=byId('gaze-cursor');
let recoverySurface = null;
const MAX_FRAME_AGE_MS = 250;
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

let choiceSurface='board', restarting=false, paused=false, keyboard=false, focusAfterBot=false;
let probe=null, directAllowed=true, resizeTimer=0, resizing=false, calibratedSize=null;
let zoomAssisted=false;
let cellSize=1, sampleTimes=[], lastMetrics=0, inferMs=0, returnSlot=0;
const targets=[];
document.addEventListener('keydown',()=>{keyboard=true;},true);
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
    availableGroups=groupMovesByPiece(game);
  }
  return availableGroups;
}

function boardLocked(){
  return Boolean(restarting || clarify || suggestedPiece || (phase==='move' && selectedMove) || phase==='promo');
}

function suspendBoardInput(active){
  boardSuspended=active;
  if(active){clarify=null;clearBoardLook();}
  renderBoardActions();
}

function panelActions() {
  return restarting || (!clarify && (choiceSurface==='menu' || (mode==='live' && surface==='menu')));
}

function pendingActions() {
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
    options:[...promoBase.variants.map(move=>({key:move.promo,label:NAMES[move.promo],run:()=>playWhiteMove(move)})),
      {key:'back',label:'Назад',run:()=>{promoBase=null;phase='move';enterMenu('Подтвердите или измените ход.');}}]};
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
  if(!zoom && first.square!==anchor)return null;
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

function setSlot(i,cfg){
  const el=targets[i];
  const strong=el.querySelector('strong'), small=el.querySelector('small');
  slotActions[i]=cfg;
  el.disabled=!cfg || Boolean(cfg.disabled);
  if(cfg?.actionKey)el.dataset.action=cfg.actionKey;else delete el.dataset.action;
  el.classList.remove('empty','nav','confirm','confirm-ready');
  el.setAttribute('aria-pressed','false');
  if(!cfg){
    strong.textContent='—';small.textContent='';
    el.setAttribute('aria-disabled','true');
    el.classList.add('empty');
    return;
  }
  strong.textContent=cfg.title;
  if(cfg.group){
    const type=cfg.group.piece.toLowerCase();
    const glyph=document.createElement('span');
    glyph.className='choice-piece';glyph.setAttribute('aria-hidden','true');
    glyph.innerHTML=pieceArt(type,cfg.group.piece===type?'b':'w');
    strong.prepend(glyph);
  }
  small.textContent=cfg.sub||'';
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
    if(tile.dataset.piece!==(piece || '')){
      tile.replaceChildren();tile.dataset.piece=piece || '';
      if(!piece)continue;
      const el=document.createElement('span');el.setAttribute('aria-hidden','true');
      el.className='piece'+(piece===piece.toUpperCase()?' white':'');
      el.innerHTML=pieceArt(piece.toLowerCase(),piece===piece.toUpperCase()?'w':'b');
      tile.append(el);
    }
  }
  drawArrow(arrowFrom,arrowTo,arrowConfirmed);
  byId('board').setAttribute('aria-label',game.lastMove
    ?'Последний ход '+formatMove(game.lastMove)+'. '+(game.turn==='w'?'Ход белых':'Ход чёрных')
    :'Начальная позиция. Ход белых');
  byId('turn-label').textContent='Ход '+game.fullmove;
}
function animatePlayedMove(move){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden || !byId('calibration').hidden)return;
  const glide=(from,to)=>{
    const a=boardElements.get(from),b=boardElements.get(to),piece=b?.querySelector('.piece');
    if(!a || !piece?.animate)return;
    const ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();
    piece.animate([{transform:'translate('+(ar.left-br.left)+'px,'+(ar.top-br.top)+'px)'},{transform:'translate(0,0)'}],{duration:195,easing:'cubic-bezier(.22,.74,.28,1)'});
  };
  glide(move.from,move.to);
  if(move.castle){const rank=move.to[1];glide((move.castle==='K'?'h':'a')+rank,(move.castle==='K'?'f':'d')+rank);}

}

function renderPanel(){
  horizontalIndex=0;
  if(phase==='piece'){
    heading.textContent=mode==='live'?(surface==='menu'?'Выберите фигуру взглядом на доске или карточке':'Посмотрите на белую фигуру'):
      mode==='manual'?'Выберите белую фигуру':'Подключаем камеру';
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
      setSlot(i,{
        title:NAMES[g.piece.toLowerCase()]+' '+g.from,
        sub:(hasCap?'Взятие · ':'')+dests.length+(dests.length===1?' ход':dests.length<5?' хода':' ходов'),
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
    setSlot(0,{
      title:'Новая партия', sub:'сыграть ещё раз', kind:'confirm', dwellMs:900,
      run:()=>resetGame()
    });
    for(let i=1;i<6;i++)setSlot(i,null);
  }
  const progress=document.querySelector('.move-steps');
  progress.hidden=!['piece','move','promo'].includes(phase) || restarting;
  const activeStage=phase==='piece'?0:(!selectedMove && phase==='move'?1:2);
  for(const [i,item] of Array.from(progress.children).entries()){
    if(i===activeStage)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');
  }
  const recent=byId('recent-moves'),n=game.history.length;
  recent.hidden=!n;
  if(n){
    // Full pairs in the recent line; the next white move starts a new pair.
    const from=Math.max(0,2*Math.floor((n-1)/2)-2),lines=[];
    for(let i=from;i<n;i+=2){
      const moves=game.history.slice(i,i+2).map(m=>formatMove(m).replaceAll(' ','')+(m.promo?'='+NAMES[m.promo]:''));
      lines.push((i/2+1)+'. '+moves.join('  '));
    }
    recent.textContent='Последние ходы · '+lines.join('   ');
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
  byId('new-game').hidden=!game.history.length || phase==='thinking' || restarting;
  byId('claim').hidden=phase==='over' || phase==='thinking' || restarting || !claimReason();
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
  persist();requestAnimationFrame(()=>animatePlayedMove(move));
  selectedPiece=null;selectedMove=null;promoBase=null;piecePage=0;movePage=0;
  const st=gameStatus(game);
  if(st.over){
    phase='over';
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
    const claim=drawClaim(game);
    if(claim){phase='over';persist({reason:claim});enterMenu('Чёрные заявили ничью: '+claim+'.');return;}
    const reply=pickBotMove(game);
    if(reply){game=applyMove(game,reply);persist();requestAnimationFrame(()=>animatePlayedMove(reply));}
    const st2=gameStatus(game);
    if(st2.over){
      phase='over';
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
  persist({reason,move:selectedMove ? notation(selectedMove) : null});
  phase='over';selectedPiece=null;selectedMove=null;promoBase=null;
  enterMenu('Ничья по заявлению: '+reason+'.');
}
function requestRestart(){
  if(phase==='over' || !game.history.length){resetGame();return;}
  if(phase==='thinking' || probe)return;
  returnSlot=Math.max(0,targets.indexOf(document.activeElement));
  restarting=true;enterMenu('Начать заново или продолжить текущую партию?');
}
function resetGame(){
  restarting=false;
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
    phase='over';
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
  horizontalControls.hidden=!(live && horizontal);
  byId('practice-area').hidden = byId('practice').hidden = probe?.kind!=='menu' || paused;
  byId('practice-area').dataset.step = probe?.trial !== undefined ? String(probe.trial) : '';
  document.body.dataset.probe=probe?.kind || '';
  document.body.dataset.inputMode=mode;document.body.dataset.phase=phase;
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

function releaseCamera() {
  session++;
  cancelAnimationFrame(frame);
  if (stream) for (const track of stream.getTracks()) track.stop();
  stream = null; video.srcObject = null;
  showPreview(false);
  if (engine) { engine.close(); engine = null; }
  clearFocus(); hold.guard = null;
  eyeClock.reset();
  horizontalHold.reset();neutralClock.reset();horizontalArmed=false;horizontalLastSeen=null;
  changedPoseClock.reset();releaseAfterLoss=false;
  recentVectors=[];smooth=null;lastSeen=null;missingSince=null;
  resizing=false;clearTimeout(resizeTimer);sampleTimes=[];lastMetrics=0;
}
function end(message) {
  resumeState=null;
  horizontal=null;
  document.querySelectorAll('.horizontal-active').forEach(el=>el.classList.remove('horizontal-active'));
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
function suspendCamera(){
  if(mode==='manual' || mode==='suspended')return;
  resumeState??={mode,device:stream?.getVideoTracks()[0]?.getSettings().deviceId,calPaused,
    frameSize:video.videoWidth+'×'+video.videoHeight};
  releaseCamera();
  mode='suspended';
}
function resumeCamera(){
  if(document.hidden || mode!=='suspended')return;
  launch();
}
function returningFrame(vector,now){
  if(!eyesReady(vector,now)){
    if(now-waitingSince>22000)end('Камера не увидела глаза после возвращения. Партия сохранена. Можно начать калибровку заново.');
    return;
  }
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
    enterMenu(horizontal?'Влево — следующая карточка. Вправо — выбрать. Между командами смотрите в центр.':
      paused?'Выбор на паузе. Посмотрите на «Возобновить выбор».':
      selectedPiece?'Камера снова видит глаза. Продолжите выбор хода.':'Камера снова видит глаза. Посмотрите на белую фигуру.');
    if(selectedMove && !horizontal){
      const confirm=(panelActions()?byId('targets'):boardActions.node).querySelector('[data-action="confirm"]');
      if(confirm?.getClientRects().length){
        hold.afterAction(confirm.getBoundingClientRect());
        say('Ход ожидает подтверждения. Переведите взгляд на доску, затем на «Подтвердить».');
      }
    }
    feedback(paused?'Выбор на паузе':'Управление взглядом включено');
  }else if(previous.mode==='horizontal'){
    startHorizontal(now);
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
const calibrationSquares=['b1','g1','d4','b7','g7'];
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

const pointNames=['Центр доски','Слева вверху','Справа вверху','Справа внизу','Слева внизу',
  ...calibrationSquares.map(square=>'Клетка '+square)];
const reviewReadMs=8000;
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
    byId('cal-message').textContent='Нажмите «Продолжить», когда будете готовы.';
    return;
  }
  const now=performance.now();
  if(mode==='horizontal'){horizontal.started=now;horizontal.clock.reset();if(horizontal.step<3)horizontal.samples[horizontal.step]=[];paintHorizontal();return;}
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
  waitingSince=performance.now();
  byId('cal-title').textContent=title;
  byId('cal-message').textContent='Посмотрите в камеру. Если в окошке плохо видны глаза, прибавьте яркость экрана или включите лампу перед собой. Настройка начнётся автоматически.';
  byId('cal-point').hidden=true;
  byId('cal-recovery').hidden=true;
  showPreview(true);
}

function eyesReady(vector,now) {
  const valid=(vector?.length===4 || vector?.length===6) && vector.every(Number.isFinite);
  eyeClock.observe(valid,now);
  return valid && eyeClock.elapsed>=750 && eyeClock.samples>=4;
}
function layoutPoints() {
  const width = window.innerWidth, height = window.innerHeight;
  const r=board.getBoundingClientRect(),cell=board.clientWidth/8;
  const left=r.left+board.clientLeft+cell/2;
  const right=Math.max(r.right-cell/2,width*.90);
  const top=Math.max(35,Math.min(r.top+board.clientTop+cell/2,height*.20));
  const bottom=Math.min(Math.max(r.bottom-cell/2,height*.84),byId('cal-controls').getBoundingClientRect().top-28);
  const center={x:r.left+r.width/2,y:r.top+r.height/2};
  const checks=calibrationSquares.map(square=>{
    const r=boardElements.get(square).getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};
  });
  return [center,{x:left,y:top},{x:right,y:top},
    {x:right,y:bottom},{x:left,y:bottom},...checks];
}
function paintPoint() {
  const c = calibration, dot = byId('cal-point'), p = c.points[c.id];
  dot.dataset.countdown = countdownEnds ? String(Math.max(1,Math.ceil((countdownEnds-performance.now())/1000))) : '';
  dot.hidden = mode === 'review';
  dot.style.left = p.x + 'px'; dot.style.top = p.y + 'px';
  dot.style.setProperty('--progress', c.progress);
  const sampled=c.acceptedAt!==null, control=c.checks.includes(c.id);
  showCalibrationBoard(true);
  const onSquare=control && c.passedChecks.has(c.id);
  dot.classList.toggle('recorded',sampled && !control);
  dot.classList.toggle('verified',sampled && onSquare);
  dot.classList.toggle('missed',sampled && control && !onSquare);
  dot.classList.remove('retrying');
  const repeated=c.repeatIds.includes(c.id);
  const stage=control ? 'Проверка '+(c.checks.indexOf(c.id)+1)+' из '+c.checks.length :
    c.prior ? 'Замер центра' : 'Замер '+(c.id+1)+' из 5';
  byId('cal-title').textContent=countdownEnds ? 'Глаза видны. Приготовьтесь' :
    (repeated?'Повтор · ':'')+stage+' · '+pointNames[c.id];
  const hint=countdownEnds ? 'Сначала запишем направления взгляда, затем проверим точность.' :
    control ? c.hint : sampled?'Замер записан. Оставайтесь на круге до его перемещения.':c.hint;
  const message = byId('cal-message');
  if (message.textContent !== hint) message.textContent = hint;
}
function beginCal(recover=false) {
  horizontal=null;
  document.querySelectorAll('.horizontal-active').forEach(el=>el.classList.remove('horizontal-active'));
  byId('cal-diagnostics').hidden=true;
  changedPoseClock.reset();releaseAfterLoss=false;
  suggestedPiece=null;calPause.disabled=false;
  setCalPaused(false);
  recoverySurface=recover ? surface : null;
  const prior=recover && !calibration?.outerMap && (calibration?.profile || calibration?.menuProfile) &&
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
  const boardAnchors=[points[0],...['a8','h8','h1','a1'].map(square=>{
    const r=boardElements.get(square).getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};
  })];
  calibration = new ScreenCalibration(points,now,prior,testBoard?'steady':paceSelect.value,testBoard,previewCellSize,boardAnchors);
  calibratedSize = viewport = {width:window.innerWidth, height:window.innerHeight};
  if(preferHorizontal){startHorizontal(now);return;}
  waitForEyes(prior?'Восстановим управление взглядом':'Проверка камеры');
}
function calibrationFrame(vector, now) {
  if(calPaused)return;
  if(mode==='waiting'){
    if(!eyesReady(vector,now)){
      if(now-waitingSince>22000)showBoardReport('Камера не получила устойчивого сигнала от глаз.');
      return;
    }
    mode='calibrating';showPreview(false);
    countdownEnds=now+3000;
    calibration.restartPoint(countdownEnds);
    paintPoint();return;
  }
  if (countdownEnds && now < countdownEnds) { paintPoint(); return; }
  countdownEnds = 0;
  if(calibration.checks.includes(calibration.id))markEstimate(vector);
  let result = calibration.update(vector, now);
  if(result==='waiting' && ++calibration.signalLosses>=2){
    result=calibration.review([calibration.id],'Во время измерения камера несколько раз теряла глаза.','signal');
  }
  if (result === 'waiting') {waitForEyes('Вернитесь в кадр. Продолжим с того же круга');return;}
  if (result === 'complete') {
    if(testBoard)showBoardReport();
    else useCalibration(calibration.profile);
    return;
  }
  if (result === 'review') {
    if(testBoard){showBoardReport(calibration.missed.get(calibration.id) || calibration.missed.values().next().value);return;}
    mode='review';
    showReview(now);
    return;
  }
  paintPoint();
}
function showBoardReport(error){
  const report=byId('board-report');
  const body=report.querySelector('tbody');
  const boardRect=board.getBoundingClientRect();
  body.replaceChildren();
  for(const [i,square] of calibrationSquares.entries()){
    const checked=calibration.checkReadings.has(i+5);
    const readings=calibration.checkReadings.get(i+5) || [];
    const cells=readings.filter(Boolean).map(({x,y})=>{
      const col=Math.floor((x-boardRect.left-board.clientLeft)/previewCellSize);
      const row=Math.floor((y-boardRect.top-board.clientTop)/previewCellSize);
      return col>=0 && col<8 && row>=0 && row<8?sqName(row,col):'мимо доски';
    });
    const ranked=Array.from(new Set(cells),cell=>[cell,cells.filter(value=>value===cell).length]).sort((a,b)=>b[1]-a[1]);
    const hits=cells.filter(cell=>cell===square).length;
    const row=body.insertRow();
    for(const value of [square,calibration.passedChecks.has(i+5)?'Подтверждена':checked?'Не подтверждена':'Не проверялась',
      ranked.slice(0,3).map(([cell,count])=>cell+' × '+count).join(', ') || (checked?'Нет координат':'—'),
      readings.length?Math.round(hits/readings.length*100)+'%':'—',checked?String(cells.length)+' / '+readings.length:'—']){
      row.insertCell().textContent=value;
    }
  }
  report.querySelector('p').textContent=error ||
    'В таблице показаны чаще всего распознанные клетки. «Кадры с координатами» указаны от числа кадров, в которых камера видела глаза.';
  end('Проверка точности завершена.');
  report.showModal();
}
function showReview(now){
  const c=calibration, ids=[...c.missed.keys()],dot=byId('cal-point');
  reviewSince=now;eyeClock.reset();
  const exhausted=c.reviews>=MAX_CAL_REVIEWS;
  byId('try-menu').hidden=false;
  byId('repair').hidden=exhausted;
  if(showDiagnostics && c.diagnostics){
    byId('cal-diagnostics').hidden=false;
    const checks=calibrationSquares.map((square,i)=>({square,errorPx:c.errors.get(i+5),radiusPx:c.checkRadii.get(i+5)}));
    byId('cal-diagnostics').textContent=JSON.stringify({...c.diagnostics,checks},null,2);
    console.info('Калибровка взгляда: центр, углы и площади секторов',c.diagnostics);
  }
  const names=ids.map(i=>pointNames[i].toLocaleLowerCase('ru')).join(', ');
  const reason=c.missed.get(ids[0]);
  const geometry=c.reviewKind==='geometry';
  showCalibrationBoard(!geometry && c.checks.includes(c.id));
  const fallback=exhausted || c.validationFailures>=2;
  byId('cal-title').textContent=fallback?'Камера не различает клетки достаточно точно':geometry?'Уточним направления взгляда':'Повторим измерение';
  const retryMessage=geometry?'Снова измерим ориентиры — '+names+'.':c.reviewKind==='accuracy' ?
    (c.boardAnchors?'Снова измерим центр и четыре угла самой доски, затем проверим все пять клеток.':
      c.alternatives?.length?'Проверим все пять клеток по второму измерению взгляда.':'Заново измерим центр и углы, затем проверим клетки.') :
    'Круг останется на том же месте.';
  byId('cal-message').textContent=reason+' '+(fallback?'Покажем отчёт о попаданиях.':
    'Повтор через 8 секунд, когда глаза видны. '+retryMessage);
  byId('repair').textContent='Повторить сейчас';
  byId('cal-recovery').hidden=false;
  dot.hidden=geometry;
  if(!geometry){
    const p=c.points[c.id];
    dot.style.left=p.x+'px';dot.style.top=p.y+'px';dot.dataset.countdown='';
    dot.style.setProperty('--progress',0);
    dot.classList.remove('recorded','verified');dot.classList.add('retrying');
  }
}
function reviewFrame(vector,now){
  if(calPaused)return;
  const ready=eyesReady(vector,now);
  if(now-reviewSince<reviewReadMs)return;
  if(calibration.reviews>=MAX_CAL_REVIEWS || calibration.validationFailures>=2){
    showBoardReport('Управление по клеткам не прошло проверку. Позиция партии сохранена.');
  }
  else if(ready)repeatCalibration(now);
  else if(now-reviewSince>=30000)showBoardReport('Повтор остановлен. За 30 секунд камера не получила устойчивого сигнала от глаз.');
}
function repeatCalibration(now){
  if(mode!=='review' || calibration.reviews>=MAX_CAL_REVIEWS || !calibration.retry(now))return;
  byId('cal-diagnostics').hidden=true;
  mode='calibrating';byId('cal-recovery').hidden=true;paintPoint();
}
function startHorizontal(now,reason=''){
  if(byId('calibration').hidden)calibrationView(true);
  clearFocus();hold.guard=null;
  viewport={width:innerWidth,height:innerHeight};
  mode='horizontal';horizontal=new HorizontalCalibration(now);
  horizontal.reason=reason;
  horizontalArmed=false;horizontalHold.reset();neutralClock.reset();
  showCalibrationBoard(false);showPreview(false);
  byId('cal-recovery').hidden=true;byId('cal-diagnostics').hidden=true;
  byId('cal-point').classList.remove('verified','recorded','retrying','missed');
  byId('cal-point').dataset.countdown='';
  paintHorizontal();
}
function paintHorizontal(){
  const dot=byId('cal-point'),target=horizontal.target;
  dot.hidden=false;dot.style.left=({left:15,center:50,right:85}[target])+'vw';
  dot.style.top='53vh';dot.style.setProperty('--progress',Math.min(1,horizontal.clock.elapsed/950));
  byId('cal-title').textContent='Взгляд влево и вправо · '+(horizontal.step+1)+' из 5';
  byId('cal-message').textContent=horizontal.reason+'Переведите взгляд на круг и удерживайте его до смены цели.';
}
function horizontalFrame(vector,now){
  const result=horizontal.update(vector?.slice(0,4),now);
  if(result==='failed'){
    end('Камера пока не различает взгляд влево и вправо. Партия сохранена. Можно настроить камеру заново или продолжить вручную.');
    return;
  }
  if(result!=='ready'){paintHorizontal();return;}
  mode='live';profile=null;surface=choiceSurface='menu';directAllowed=false;probe=null;paused=false;
  calibrationView(false);signal.hidden=false;
  enterMenu('Влево — следующая карточка. Вправо — выбрать. Между командами смотрите в центр.');
}
function horizontalPlay(vector,now){
  const direction=horizontal.classify(vector?.slice(0,4));
  if(vector)horizontalLastSeen=now;
  else if(horizontalLastSeen!==null && now-horizontalLastSeen>300)horizontalArmed=false;
  neutralClock.observe(direction==='center',now);
  if(vector && direction!=='center')neutralClock.reset();
  if(neutralClock.elapsed>=350 && neutralClock.samples>=4)horizontalArmed=true;
  const choices=paused?[byId('pause')]:[
    ...targets.filter(el=>!el.disabled),
    ...[byId('pause'),byId('new-game'),byId('claim'),start,stop].filter(el=>!el.hidden && !el.disabled)
  ];
  const active=choices[horizontalIndex%choices.length];
  horizontalControls.querySelector('output').textContent=active?.querySelector('strong')?.textContent || active?.textContent.trim() || '';
  for(const el of [...targets,...document.querySelectorAll('header button')])el.classList.toggle('horizontal-active',el===active);
  feedback(!direction?'Камера ищет направление взгляда':horizontalArmed?'Влево — дальше, вправо — выбрать':'Посмотрите в центр, затем влево или вправо');
  horizontalControls.style.setProperty('--left-hold',0);
  horizontalControls.style.setProperty('--right-hold',0);
  if(!vector && horizontalArmed){horizontalHold.missingFrame(now);return;}
  if(now<navCooldownUntil || !active || !horizontalArmed || direction==='center' || !direction){horizontalHold.reset();return;}
  const result=horizontalHold.update({id:direction,dwellMs:direction==='left'?650:Math.max(dwellMs,900)},{x:0,y:0},now);
  horizontalControls.style.setProperty(direction==='left'?'--left-hold':'--right-hold',result.progress);
  if(!result.activate)return;
  horizontalArmed=false;horizontalHold.reset();neutralClock.reset();
  if(direction==='left')horizontalIndex=(horizontalIndex+1)%choices.length;
  else{horizontalIndex=0;keyboard=false;active.click();}
}
function useCalibration(candidate){
  const watched=byId('cal-point').getBoundingClientRect();
  const errorInSquares=Math.max(candidate.uncertaintyPx/previewCellSize,
    ...Array.from(calibration.checkRadii.values(),radius=>radius/previewCellSize));
  if(errorInSquares>MAX_BOARD_ERROR_CELLS){
    const reason='Пять удержаний подтверждены, но разброс измерений достигает '+errorInSquares.toLocaleString('ru',{maximumFractionDigits:1})+' клетки.';
    if(calibration.reviews===0){
      calibration.review([calibration.id],reason,'accuracy');
      mode='review';showReview(performance.now());
    }else showBoardReport(reason);
    return;
  }
  calibration.prior=null;profile=candidate;mode='live';recentVectors=[];smooth=null;
  calibrationView(false);signal.hidden=false;cellSize=board.clientWidth/8;
  directAllowed=true;
  zoomAssisted=directAllowed && errorInSquares>.5;
  if(recoverySurface==='menu'){
    choiceSurface=surface='menu';probe=null;
    enterMenu('Доска готова. Жёлтое кольцо показывает, куда направлен взгляд по оценке камеры. Удержите взгляд на фигуре или на её крупной карточке.');
    feedback('Выбор на доске или карточке');
  }else{
    surface='board';
    enterMenu(zoomAssisted?'Доска готова. Удержите взгляд на участке с нужной фигурой, затем выберите клетку в увеличении.':phase==='piece'?'Доска готова. Жёлтое кольцо показывает, куда направлен взгляд по оценке камеры. Удержите взгляд на белой фигуре, чтобы увидеть её ходы.':
    'Доска готова. Продолжайте партию с текущей позиции.');
    feedback('Выбор на доске');
  }
  if(watched.width)hold.afterAction(watched);
}
byId('try-menu').onclick=()=>{
  if(mode==='review'){setCalPaused(false);startHorizontal(performance.now());}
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
  for (const el of [byId('pause'),stop]) {
    if(hitButton(el,point))return controlTarget(el);
  }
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
    if (hitButton(el,point)) return {id:'control:'+el.id, el, title:el.textContent, dwellMs:1150, run:()=>el.click()};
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
  let raw = profile.predict(vector);
  // The board-specific retake covers the board itself. Keep the wide map
  // for visible controls outside it; it cannot nominate a board square.
  if(calibration?.outerMap){
    const sx=innerWidth/calibratedSize.width,sy=innerHeight/calibratedSize.height;
    const r=board.getBoundingClientRect();
    if(!raw || raw.x*sx<r.left || raw.x*sx>=r.right || raw.y*sy<r.top || raw.y*sy>=r.bottom){
      const wide=calibration.outerMap.predict(vector);
      if(wide){
        const el=document.elementFromPoint(wide.x*sx,wide.y*sy);
        if(el?.closest('header button,.panel button'))raw=wide;
      }
    }
  }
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
      if(probe.kind==='board'){directAllowed=false;startProbe('menu','initial');return;}
      feedback('Цель пока не выбрана. Можно настроить взгляд заново или выключить камеру.');
    }
  }
  if (lastSeen !== null && now - lastSeen > MAX_SAMPLE_GAP_MS) { clearFocus(); recentVectors = []; smooth = null; }
  lastSeen = now; missingSince = null;
  recentVectors.push(raw);
  if (recentVectors.length > 3) recentVectors.shift();
  // Select an observed pair; separate medians can invent a square between looks.
  const cost=p=>recentVectors.reduce((sum,q)=>sum+Math.hypot(p.x-q.x,p.y-q.y),0);
  const {x,y}=recentVectors.reduce((best,p)=>cost(p)<=cost(best)?p:best);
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
    if(boardLocked() && hit)hold.afterAction(hit.el.getBoundingClientRect());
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
    const inside=p=>p.x>=r.left && p.x<r.right && p.y>=r.top && p.y<r.bottom;
    if(!inside(raw) || recentVectors.filter(inside).length<=recentVectors.length/2){
      clearFocus();
      return;
    }
    const guard = {left:Math.min(r.left,smooth.x-8),right:Math.max(r.right,smooth.x+8),top:Math.min(r.top,smooth.y-8),bottom:Math.max(r.bottom,smooth.y+8)};
    clearFocus(); keyboard=false;hit.run();
    if (mode === 'live') hold.afterAction(guard);
  }
}
function trackingPause(now,text,missingFrame=false) {
  if(missingFrame)hold.missingFrame(now);else hold.pause(now);
  changedPoseClock.observe(!missingFrame,now);
  missingSince ??= now;
  if (now - missingSince >= 230) { recentVectors=[];smooth=null;gazeCursor.hidden=true;markAim(null);clearIndication(); clearBoardLook(); feedback(text); }
  if(now-missingSince>=1000){releaseAfterLoss=true;hold.reset();}
  if(!paused && !missingFrame && changedPoseClock.elapsed>=POSE_CHANGE_MS)beginCal(true);
}
function missing(now) {
  if(mode==='horizontal' && !calPaused){horizontalFrame(null,now);return;}
  if(mode==='live' && horizontal){horizontalPlay(null,now);return;}
  if (mode === 'calibrating' || mode === 'waiting') calibrationFrame(null,now);
  else if (mode === 'review') reviewFrame(null,now);
  else if (mode === 'returning') returningFrame(null,now);
  else if (mode === 'live') trackingPause(now,'Камера ищет глаза. Вернитесь в кадр, игра продолжится с этой позиции.',true);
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
  const prefix=reason==='resize'?'Размер окна изменился. ':'';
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
    'При проверке 80 % измерений укладывались в '+Math.round(radius)+' пикс. от цели. Ширина клетки — '+Math.round(previewCellSize)+' пикс. ' :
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
  const error=Number.isFinite(profile?.validationErrorPx) ? ' · Средняя ошибка: '+(profile.validationErrorPx*Math.max(innerWidth/calibratedSize.width,innerHeight/calibratedSize.height)/cellSize).toFixed(2)+' клетки' : '';
  byId('metrics').textContent=fps.toFixed(1)+' кадров/с · Обработка: '+Math.round(inferMs)+' мс'+error;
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
    const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'user'},width:{ideal:640},height:{ideal:480}},audio:false});
    if(token!==session){source.getTracks().forEach(t=>t.stop());return;}
    stream=source;source.getVideoTracks()[0].addEventListener('ended',()=>{if(token===session)end('Камера отключилась. Проверьте подключение камеры.');});
    video.srcObject=source;byId('camInfo').hidden=false;await video.play();
    if(token!==session)return;
    const model=await openVision();
    if(token!==session){model.close();return;}engine=model;
    if(resumeState && calibration && resumeState.mode!=='loading' &&
      resumeState.device===source.getVideoTracks()[0].getSettings().deviceId &&
      resumeState.frameSize===video.videoWidth+'×'+video.videoHeight &&
      viewport?.width===innerWidth && viewport?.height===innerHeight){
      mode='returning';waitingSince=performance.now();eyeClock.reset();showPreview(true);
      byId('cal-message').textContent='Держите глаза в кадре. Игра продолжится автоматически.';
      start.disabled=false;
    }else{resumeState=null;beginCal();}
    let lastVideo=-1, lastTick=performance.now(), lateFrames=0;
    let frameSize=video.videoWidth+'×'+video.videoHeight;
    async function tick(now){
      if(token!==session)return;
      if(calPaused){lastTick=now;frame=requestAnimationFrame(tick);return;}
      if(now-lastTick>=55 && video.readyState>=2 && video.videoWidth>0 && video.videoHeight>0 && video.currentTime!==lastVideo){
        lastVideo=video.currentTime;lastTick=now;
        const dimensions=video.videoWidth+'×'+video.videoHeight;
        if(dimensions!==frameSize){
          frameSize=dimensions;resumeState=null;beginCal();
          byId('cal-message').textContent='Размер видео изменился. Настроим взгляд заново по новым кадрам.';
        }
        let vector, received;
        try {
          vector=await model.detect(video,now,video.videoWidth,video.videoHeight);
          if(token!==session)return;
          if(calPaused){frame=requestAnimationFrame(tick);return;}
          received=performance.now();
          recordFrame(now,received-now);
        }
        catch {if(token!==session)return;end('Не удалось обработать кадр с камеры. Откройте игру взглядом ещё раз.');return;}
        if(received-now>MAX_FRAME_AGE_MS){
          clearFocus();lastSeen=null;recentVectors=[];smooth=null;hold.pause(received);
          missingSince=null;
          eyeClock.reset();
          horizontalArmed=false;horizontalHold.reset();neutralClock.reset();
          if(++lateFrames>=3){
            const hint='Видео запаздывает. Ждём свежих кадров.';
            if(mode!=='live')byId('cal-message').textContent=hint;
            else feedback(hint);
            if(lateFrames>=10){
              end('Камера обрабатывает кадры слишком долго. Закройте другие приложения с видео и откройте игру взглядом ещё раз.');
              return;
            }
          }
        }else if(mode==='horizontal'){
          horizontalFrame(vector,now);
        }else if(mode==='returning'){
          returningFrame(vector,now);
        }else if(mode==='review'){
          reviewFrame(vector,now);
        }else if(mode==='calibrating' || mode==='waiting')calibrationFrame(vector,now);
        else if(mode==='live'){
          if(horizontal)horizontalPlay(vector,now);else if(vector)dwell(vector,now);else missing(now);
        }
        if(received-now<=MAX_FRAME_AGE_MS){
          if(lateFrames>=3 && mode==='waiting')byId('cal-message').textContent='Посмотрите в камеру так, чтобы были видны глаза.';
          lateFrames=0;
        }
      }else if(now-lastTick>MAX_SAMPLE_GAP_MS)missing(now);
      if(token===session)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
  }catch(error){
    if(token!==session)return;
    const messages={NotAllowedError:'Браузер закрыл доступ к камере. Разрешите камеру для этого сайта и откройте игру взглядом снова.',NotFoundError:'Камера не найдена. Подключите камеру и откройте игру взглядом снова.',NotReadableError:'Камера занята. Закройте другое приложение с камерой и попробуйте снова.'};
    end(messages[error.name]||'Не удалось включить распознавание. Откройте игру взглядом в браузере с доступом к камере.');
  }
}
function stopByChoice(){
  try {sessionStorage.setItem('chess-gaze.camera-off','1');} catch {}
  end('Камера выключена. Для игры взглядом откройте «Начать калибровку».');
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
  if (!viewport || !['live','waiting','calibrating','review','horizontal'].includes(mode))return;
  const changed=Math.abs(viewport.width-innerWidth)>30 || Math.abs(viewport.height-innerHeight)>70;
  clearTimeout(resizeTimer);
  if(!changed){resizing=false;return;}
  resizing=true;clearFocus();
  resizeTimer=setTimeout(()=>{
    resizing=false;
    if(horizontal){startHorizontal(performance.now());return;}
    if(mode!=='live'){if(mode==='calibrating' || mode==='waiting' || mode==='review')beginCal();return;}
    viewport={width:innerWidth,height:innerHeight};
    const knownWidth=board.clientWidth;
    if(knownWidth)cellSize=knownWidth/8;
    const errorInSquares=profile.uncertaintyPx*Math.max(innerWidth/calibratedSize.width,innerHeight/calibratedSize.height)/cellSize;
    if(errorInSquares>MAX_BOARD_ERROR_CELLS){
      beginCal();
      return;
    }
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
