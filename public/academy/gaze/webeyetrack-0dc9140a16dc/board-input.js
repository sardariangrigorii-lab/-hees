import {parseSq, sqName} from './chess.js';
import {pieceArt} from './piece-art.js';

// A wide gaze estimate can represent several legal squares. Keep those squares in
// reading order so a little movement cannot reorder the clarification buttons.
export function boardCandidates(x, y, rect, choices, uncertaintyPx = 0) {
  const column = (x - rect.left) * 8 / rect.width;
  const row = (y - rect.top) * 8 / rect.height;
  if (!(column >= 0 && column < 8 && row >= 0 && row < 8)) return [];
  const cellSize = Math.min(rect.width, rect.height) / 8;
  const spread = Math.max(0, uncertaintyPx / cellSize || 0);
  const ranked = choices.map(choice => {
    const [r, c] = parseSq(choice.square);
    const dist = Math.hypot(column - c - .5, row - r - .5);
    return {choice, dist, index: r * 8 + c};
  }).sort((a, b) => a.dist - b.dist || a.index - b.index);
  if (!ranked.length || ranked[0].dist > Math.max(.80, spread)) return [];
  const radius = Math.max(Math.min(.78, ranked[0].dist + .18), spread);
  const viable = ranked.filter((candidate, i) => i === 0 || candidate.dist <= radius);
  return viable.sort((a, b) => a.index - b.index).map(item => item.choice);
}

// Put the controls on the side of the square with more space. Clamp to all
// four board edges so the same layout works in the corners and on phones.
export function trayPosition(square, width, height, trayWidth, trayHeight) {
  const [r, c] = parseSq(square);
  const x = (c + .5) * width / 8;
  const y = (r + .5) * height / 8;
  const halfCell = height / 16;
  const below = y + halfCell + 6;
  const above = y - halfCell - 6 - trayHeight;
  const top = below + trayHeight <= height - 4 ? below : above >= 4 ? above : y <= height / 2 ? below : above;
  return {
    left: Math.max(4, Math.min(x - trayWidth / 2, width - trayWidth - 4)),
    top: Math.max(4, Math.min(top, height - trayHeight - 4))
  };
}

// Preserve board orientation and a full 3 by 3 region at edges and corners.
export function zoomSquares(anchor) {
  const [row,col]=parseSq(anchor);
  const top=Math.max(0,Math.min(5,row-1)), left=Math.max(0,Math.min(5,col-1));
  return Array.from({length:9},(_,i)=>sqName(top+Math.floor(i/3),left+i%3));
}

function renderZoom(grid,zoom) {
  const buttons=new Map([...grid.children].map(el=>[el.dataset.action,el]));
  grid.replaceChildren();
  for(const square of zoom.squares) {
    const [row,col]=parseSq(square), value=zoom.board[row][col];
    const tile=buttons.get(square) || document.createElement('span');
    tile.className='zoom-square '+((row+col)%2?'dark':'light');
    if(buttons.has(square))tile.setAttribute('aria-label',tile.textContent);
    else tile.setAttribute('aria-hidden','true');
    const label=document.createElement('span');
    label.className='zoom-coordinate';
    label.textContent=square;
    tile.replaceChildren(label);
    if(value){
      const piece=document.createElement('span');
      piece.className='zoom-piece'+(value===value.toUpperCase()?' white':'');
      piece.setAttribute('aria-hidden','true');
      piece.innerHTML=pieceArt(value.toLowerCase(),value===value.toUpperCase()?'w':'b');
      tile.append(piece);
    }
    grid.append(tile);
  }
  grid.append(buttons.get('back'));
}

export class BoardActions {
  constructor(board) {
    this.board = board;
    this.node = document.createElement('section');
    this.node.id = 'board-actions';
    this.node.setAttribute('aria-label', 'Выбор на доске');
    this.node.hidden = true;
    board.parentNode.append(this.node);
    this.buttons = [];
    this.square = null;
    this.observer = new ResizeObserver(() => this.position());
    this.observer.observe(board);
    this.observer.observe(this.node);
  }
  close() {
    this.node.hidden = true;
    this.square = null;
    this.buttons = [];
    delete this.node.dataset.stage;
    this.node.replaceChildren();
  }
  open(stage, square, title, actions, zoom) {
    this.square = square;
    this.node.dataset.stage = stage;
    const caption = document.createElement('strong');
    caption.className = 'board-caption';
    caption.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'board-buttons';
    this.buttons = actions.map(action => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.action = action.key;
      button.textContent = action.label;
      if (action.hint) button.setAttribute('aria-label', action.hint);
      button.onclick = action.run;
      grid.append(button);
      return {id: 'board:' + stage + ':' + square + ':' + action.key, el: button,
        title: action.hint || action.label, run: action.run, dwellMs: action.key === 'confirm' ? 850 : 690};
    });
    if(stage==='clarify' && zoom)renderZoom(grid,zoom);
    this.node.replaceChildren(caption, grid);
    this.node.hidden = false;
    this.position();
  }
  position() {
    if (!this.square || this.node.hidden) return;
    const rect = this.board.parentNode.getBoundingClientRect();
    const tray = this.node.getBoundingClientRect();
    const pos = trayPosition(this.square, rect.width, rect.height, tray.width, tray.height);
    this.node.style.left = pos.left + 'px';
    this.node.style.top = pos.top + 'px';
  }
  hit(x, y) {
    if (this.node.hidden) return null;
    return this.buttons.find(({el}) => {
      const r = el.getBoundingClientRect();
      return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    }) || null;
  }
}
