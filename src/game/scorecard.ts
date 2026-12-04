import type { Chess } from 'chess.js';

function tag<K extends keyof HTMLElementTagNameMap>(name: K, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(name);
  if (text) node.textContent = text;
  return node;
}

/** A reference sheet, deliberately outside the gaze targets and the keyboard tab order.
 * Before the first move it explains the markings directly on the board. Once play
 * starts it shows the latest real moves, numbered from the actual position. */
export function updateBoardRecord(sheet: HTMLElement, game: Chess): void {
  sheet.classList.add('gaze-match-record');
  const fen = game.fen();
  const length = game.moveNumber();
  if (sheet.dataset.position === fen && sheet.dataset.moveNumber === String(length)) return;
  sheet.dataset.position = fen;
  sheet.dataset.moveNumber = String(length);
  sheet.replaceChildren();
  const moves = game.history({verbose:true});
  if (!moves.length) {
    const title = 'Обозначения на доске';
    sheet.setAttribute('aria-label', title);
    sheet.append(tag('h2', title));
    const list = tag('ul');
    const marks = [
      ['outlined', 'Рамка', 'доступная для выбора клетка'],
      ['point', 'Точка', 'возможный ход на свободное поле'],
      ['capture', 'Кольцо', 'ход со взятием фигуры'],
    ];
    for (const [state, label, meaning] of marks) {
      const row = tag('li'), mark = tag('i');
      mark.className = 'board-key-' + state;
      mark.setAttribute('aria-hidden', 'true');
      const text = tag('div');
      text.append(tag('b', label), tag('span', meaning));
      row.append(mark, text); list.append(row);
    }
    sheet.append(list);
    return;
  }
  const title = 'Последние ходы';
  sheet.setAttribute('aria-label', title);
  sheet.append(tag('h2', title));
  const table = tag('table'), tr = tag('tr');
  for (const word of ['Ход', 'Белые', 'Чёрные']) {
    const th = tag('th', word); th.scope = 'col'; tr.append(th);
  }
  table.createTHead().append(tr);
  const recent = new Map<number, {w?:string;b?:string}>();
  for (const m of moves.slice(-8)) {
    const n = Number(m.before.split(' ')[5]);
    const entry = recent.get(n) ?? {};
    entry[m.color] = m.san;
    recent.set(n, entry);
  }
  const tbody = table.createTBody();
  for (const [n, pair] of [...recent].slice(-4)) {
    const row = tag('tr'), th = tag('th', n+'.'); th.scope='row';
    row.append(th, tag('td', pair.w ?? '…'), tag('td', pair.b ?? '…'));
    tbody.append(row);
  }
  sheet.append(table);
}
