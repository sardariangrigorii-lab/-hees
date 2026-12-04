// Кабинет тренера (прототип): форма задания → ссылка ?task=… для ученика.
import { Chess } from 'chess.js';
import { LEVELS } from './levels';
import { PERSONAS } from './personas';
import { encodeAssignment, type Assignment } from './store';

const app = document.getElementById('app')!;
app.innerHTML = `
<header class="sb-head"><a href="./" class="brand">♞ Смарт-шахматы · кабинет тренера</a></header>
<main class="sb-main"><section class="card"><h2>Новое задание</h2>
<p class="muted">В настоящем сервисе задание уходит ученику в личный кабинет, а результат возвращается тренеру. В прототипе нет сервера, поэтому задание — это ссылка.</p>
<div class="form">
<label>Название <input data-k="title" value="Серия против Бетона"></label>
<label>Тренер <input data-k="coach" value="Тренер"></label>
<label>Тип <select data-k="type"><option value="series">серия партий</option><option value="position">доиграть позицию</option></select></label>
<label>Партий <input data-k="games" type="number" min="1" max="20" value="3"></label>
<label>Нужно очков (0 — просто сыграть) <input data-k="needPoints" type="number" min="0" max="20" step="0.5" value="2"></label>
<label>Уровень <select data-k="level"><option value="">относительно рейтинга ученика</option>${LEVELS.map((l) => `<option value="${l.id}">${l.id} · ~${l.targetElo}</option>`).join('')}</select></label>
<label>Сдвиг от рейтинга <select data-k="relative"><option value="-200">−200 (разминка)</option><option value="0" selected>0 (свой уровень)</option><option value="150">+150 (вызов)</option><option value="300">+300</option></select></label>
<label>Характер <select data-k="persona"><option value="any">любой (по очереди)</option>${PERSONAS.filter((p) => p.id !== 'mirror').map((p) => `<option value="${p.id}" ${p.id === 'beton' ? 'selected' : ''}>${p.name}</option>`).join('')}</select></label>
<label>Цвет <select data-k="color"><option value="">ученик выбирает (по очереди)</option><option value="w">белые</option><option value="b">чёрные</option><option value="random">случайно</option></select></label>
<label>Время <select data-k="time"><option value="">ученик выбирает</option><option value="none">без часов</option><option value="10+5">10+5</option><option value="5+3">5+3</option><option value="3+2">3+2</option></select></label>
<label>Помощь <select data-k="help"><option value="">ученик выбирает</option><option value="1">разрешена</option><option value="0">запрещена</option></select></label>
<label>Позиция (FEN, для «доиграть») <input data-k="fen" placeholder="r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"></label>
<label>Срок <input data-k="deadline" type="date"></label>
<label>Комментарий <input data-k="comment" value="Следи за висящими фигурами"></label>
</div>
<div class="row"><button class="primary" id="make">Создать ссылку</button></div>
<p id="err" class="danger-text"></p>
<div id="out" hidden><p>Отправьте ученику:</p><input id="link" readonly style="width:100%"><div class="row"><button id="copy">Скопировать</button><a id="open" class="btn" target="_blank">Открыть как ученик</a></div></div>
</section></main>`;

const v = (k: string) => (app.querySelector(`[data-k=${k}]`) as HTMLInputElement).value.trim();
app.querySelector('#make')!.addEventListener('click', () => {
  const err = app.querySelector('#err')!;
  err.textContent = '';
  const a: Assignment = {
    id: `t${Date.now().toString(36)}`,
    title: v('title') || 'Задание',
    coach: v('coach') || 'Тренер',
    type: v('type') as Assignment['type'],
    games: Math.max(1, Number(v('games')) || 1),
    needPoints: Math.max(0, Number(v('needPoints')) || 0),
  };
  if (v('level')) a.level = Number(v('level'));
  else a.relative = Number(v('relative'));
  a.persona = v('persona');
  if (v('color')) a.color = v('color') as Assignment['color'];
  if (v('time')) a.time = v('time') as Assignment['time'];
  if (v('help')) a.help = v('help') === '1';
  if (v('comment')) a.comment = v('comment');
  if (v('deadline')) a.deadline = v('deadline');
  if (a.type === 'position') {
    try {
      new Chess(v('fen'));
      a.fen = v('fen');
    } catch {
      err.textContent = 'Проверьте FEN позиции.';
      return;
    }
  }
  if (!Number.isInteger(a.games) || a.games > 20) { err.textContent = 'Укажите от 1 до 20 целых партий.'; return; }
  if (a.needPoints > a.games) {
    err.textContent = 'Очков нужно больше, чем партий.';
    return;
  }
  const url = new URL('./', location.href);
  url.searchParams.set('task', encodeAssignment(a));
  (app.querySelector('#link') as HTMLInputElement).value = url.href;
  (app.querySelector('#open') as HTMLAnchorElement).href = url.href;
  (app.querySelector('#out') as HTMLElement).hidden = false;
});
app.querySelector('#copy')!.addEventListener('click', () => {
  void navigator.clipboard?.writeText((app.querySelector('#link') as HTMLInputElement).value);
});
