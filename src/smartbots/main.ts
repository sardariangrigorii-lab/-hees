// Демо «Смарт-шахматы: боты». Экранная доска играет роль смарт-доски.
import { Chess, type Move } from 'chess.js';
import { SmartBot, toUci, type BotMove } from './bot';
import { explainMistake, makeHint, MOTIF_NAMES, type Hint } from './coach';
import { UciWorkerEngine, type Engine, type PvLine } from './engine';
import { moveFacts } from './features';
import { kingInCheck, miniBoard, renderBoard } from './board';
import { LEAGUE_NAMES, LEVELS, levelById, relativeTag } from './levels';
import { mirrorBook, mirrorWeights } from './mirror';
import { PERSONAS, personaById } from './personas';
import { updateRating } from './rating';
import { applyTaskResult, resolveOpponent, startAssignment, taskProgressText, type Opponent } from './resolve';
import {
  decodeAssignment, loadGame, loadProfile, loadTasks, saveGame, saveProfile, saveTasks, today,
  type GameRecord, type Moment, type Profile, type SavedGame, type TimeControl,
} from './store';

const app = document.getElementById('app')!;
let profile: Profile = loadProfile();
let tasks = loadTasks();

// --- Задание из ссылки тренера --------------------------------------------------
const params = new URLSearchParams(location.search);
const taskParam = params.get('task');
if (taskParam) {
  const a = decodeAssignment(taskParam);
  if (a && !tasks[a.id]) {
    tasks[a.id] = startAssignment(a, profile);
    saveTasks(tasks);
  }
  history.replaceState(null, '', location.pathname);
}

// --- Движки (лениво) ---------------------------------------------------------------
let botEngine: Engine | null = null;
let coachEngine: Engine | null = null;
const engineUrl = new URL('engine/stockfish-19-lite-single.js', document.baseURI).href;
const getBotEngine = () => (botEngine ??= new UciWorkerEngine(engineUrl));
const getCoachEngine = () => (coachEngine ??= new UciWorkerEngine(engineUrl));

// --- Утилиты -----------------------------------------------------------------------
const h = (html: string) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TIME_MS: Record<TimeControl, [number, number] | null> = { none: null, '10+5': [600000, 5000], '5+3': [300000, 3000], '3+2': [180000, 2000] };
const TIME_NAMES: Record<TimeControl, string> = { none: 'Без часов', '10+5': '10 мин + 5 с', '5+3': '5 мин + 3 с', '3+2': '3 мин + 2 с' };
const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const ratingShown = () => Math.round(profile.rating.r);
const persist = () => saveProfile(profile);

function header(): HTMLElement {
  return h(`<header class="sb-head"><a href="./" class="brand">♞ Смарт-шахматы · боты</a>
    <span class="rating" title="Рейтинг в этом браузере">Рейтинг ${ratingShown()}${profile.ratedGames < 5 ? ' ?' : ''}</span></header>`);
}

function screen(...children: (HTMLElement | null)[]) {
  app.innerHTML = '';
  app.appendChild(header());
  const main = document.createElement('main');
  main.className = 'sb-main';
  for (const c of children) if (c) main.appendChild(c);
  app.appendChild(main);
  window.scrollTo(0, 0);
}

function opponentCard(o: Opponent, tag?: string): HTMLElement {
  const l = levelById(o.levelId);
  const p = personaById(o.personaId);
  const colorTxt = o.color === 'w' ? 'Вы за белых' : o.color === 'b' ? 'Вы за чёрных' : 'Цвет случайно';
  return h(`<div class="opp">
    <div class="opp-name">${esc(p.name)} <span class="lvl">уровень ${l.id} · ${LEAGUE_NAMES[l.league]}</span>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</div>
    <div class="opp-meta">${colorTxt} · ${TIME_NAMES[o.time]} · ${o.help === 'friendly' ? 'с помощью' : 'самостоятельно'}</div>
    <div class="opp-tag">${esc(p.tagline)}</div></div>`);
}

// --- Главная -----------------------------------------------------------------------
function home() {
  const saved = loadGame();
  const parts: HTMLElement[] = [];
  if (saved) {
    const p = personaById(saved.personaId);
    const b = h(`<section class="card"><h2>Недоигранная партия</h2>
      <p>${saved.source === 'assignment' ? 'Задание тренера · ' : ''}${esc(p.name)}, уровень ${saved.levelId} · вы за ${saved.color === 'w' ? 'белых' : 'чёрных'}${saved.lastMoveSan ? ` · последний ход ${esc(saved.lastMoveSan)}` : ''}</p>
      <button class="primary" data-act="resume">Продолжить</button></section>`);
    b.querySelector('[data-act=resume]')!.addEventListener('click', () => void resumeGame(saved));
    parts.push(b);
  }
  const active = Object.values(tasks).filter((t) => t.status === 'active')
    .sort((a, b) => (a.assignment.deadline ?? '9999') < (b.assignment.deadline ?? '9999') ? -1 : 1);
  if (active.length) {
    const sec = h(`<section class="card"><h2>Задания от тренера</h2></section>`);
    for (const t of active) {
      const a = t.assignment;
      const row = h(`<div class="task"><div><b>${esc(a.title)}</b><div class="muted">${esc(a.coach)}${a.deadline ? ` · до ${esc(a.deadline)}` : ''}</div>
        <div>${esc(taskProgressText(t))}</div>${a.comment ? `<div class="muted">«${esc(a.comment)}»</div>` : ''}</div>
        <button class="primary">Играть</button></div>`);
      row.querySelector('button')!.addEventListener('click', () => pregame(resolveOpponent({ profile, task: t, today: today() })));
      sec.appendChild(row);
    }
    parts.push(sec);
  }
  const rec = resolveOpponent({ profile, today: today() });
  const free = h(`<section class="card"><h2>Просто поиграть</h2></section>`);
  free.appendChild(opponentCard(rec, relativeTag(levelById(rec.levelId).targetElo, profile.rating.r)));
  const btns = h(`<div class="row"><button class="primary" data-act="go">Начать</button><button data-act="choose">Выбрать соперника</button></div>`);
  btns.querySelector('[data-act=go]')!.addEventListener('click', () => void startGame(rec));
  btns.querySelector('[data-act=choose]')!.addEventListener('click', () => choose(rec));
  free.appendChild(btns);
  parts.push(free);

  const done = Object.values(tasks).filter((t) => t.status !== 'active');
  const set = profile.settings;
  const settings = h(`<section class="card"><h2>Настройки</h2>
    <label>Скорость бота <select data-k="speed"><option value="fast">быстро</option><option value="normal">обычно</option><option value="alive">как живой</option></select></label>
    <label><input type="checkbox" data-k="ledMode"> Режим «огоньков»: ход бота показывают клетки, фигуру бота переставляете вы (как на смарт-доске с датчиками)</label>
    <label><input type="checkbox" data-k="softHand"> «Мягкая рука»: бот чуть ослабевает, если сильно выигрывает (партии не идут в рейтинг)</label>
    </section>`);
  const sel = settings.querySelector('select')!;
  sel.value = set.speed;
  sel.addEventListener('change', () => { set.speed = sel.value as typeof set.speed; persist(); });
  for (const k of ['ledMode', 'softHand'] as const) {
    const cb = settings.querySelector(`[data-k=${k}]`) as HTMLInputElement;
    cb.checked = set[k];
    cb.addEventListener('change', () => { set[k] = cb.checked; persist(); });
  }
  parts.push(settings);

  if (profile.history.length || done.length) {
    const hist = h(`<section class="card"><h2>История</h2><ul class="hist"></ul></section>`);
    const ul = hist.querySelector('ul')!;
    for (const g of profile.history.slice(0, 12)) {
      const li = h(`<li><span>${g.date.slice(5)} · ${esc(personaById(g.personaId).name)} ур. ${g.levelId} · ${esc(g.resultText)}</span>
        <span class="muted">${g.source === 'assignment' ? 'задание' : g.source === 'training' ? 'тренировка' : 'свободная'}${g.helpUsed ? ' · с помощью' : ''}${g.rated ? ` · ${g.ratingAfter - g.ratingBefore >= 0 ? '+' : ''}${g.ratingAfter - g.ratingBefore}` : ''}</span></li>`);
      if (g.moments.length) {
        const b = h(`<button class="link">разбор</button>`);
        b.addEventListener('click', () => review(g));
        li.appendChild(b);
      }
      ul.appendChild(li);
    }
    for (const t of done) ul.appendChild(h(`<li><span>Задание «${esc(t.assignment.title)}»: ${t.status === 'done' ? 'выполнено' : 'серия сыграна'}</span><span class="muted">${esc(taskProgressText(t))}</span></li>`));
    parts.push(hist);
  }
  parts.push(h(`<p class="foot muted">Прототип по ТЗ. Сила ходов: Stockfish 19 (lite, GPL-3.0). Вместо Maia-3 пока работает временная модель человека на Stockfish. Всё хранится только в этом браузере. <a href="coach.html">Кабинет тренера (ссылка-задание)</a></p>`));
  screen(...parts);
}

// --- Выбор соперника ---------------------------------------------------------------
function choose(start: Opponent) {
  const o: Opponent = { ...start, locks: [], source: 'free', assignmentId: undefined, startFen: null };
  const wrap = h(`<section class="card"><h2>Выбор соперника</h2><p class="muted">Все уровни открыты. Метка показывает, насколько соперник сильнее вас.</p></section>`);
  const lv = h(`<div class="levels"></div>`);
  const draw = () => {
    lv.innerHTML = '';
    for (const lg of ['sandbox', 'club', 'tournament', 'master', 'legends'] as const) {
      const g = h(`<div class="league"><h3>${LEAGUE_NAMES[lg]}</h3><div class="lv-row"></div></div>`);
      for (const l of LEVELS.filter((x) => x.league === lg)) {
        const b = h(`<button class="lv ${o.levelId === l.id ? 'on' : ''}"><b>${l.id}</b><small>${l.id === 20 ? 'максимум' : `~${l.targetElo}`}</small><small class="rt">${relativeTag(l.targetElo, profile.rating.r)}</small></button>`);
        b.addEventListener('click', () => { o.levelId = l.id; draw(); });
        g.querySelector('.lv-row')!.appendChild(b);
      }
      lv.appendChild(g);
    }
    pl.innerHTML = '';
    for (const p of PERSONAS) {
      const locked = p.id === 'mirror' && profile.style.moves < 30;
      const b = h(`<button class="persona ${o.personaId === p.id ? 'on' : ''}" ${locked ? 'disabled' : ''}><b>${esc(p.name)}</b><small>${esc(locked ? 'Откроется после 2–3 ваших партий' : p.tagline)}</small></button>`);
      b.addEventListener('click', () => { o.personaId = p.id; draw(); });
      pl.appendChild(b);
    }
  };
  const pl = h(`<div class="personas"></div>`);
  wrap.appendChild(lv);
  wrap.appendChild(h(`<h3>Характер</h3>`));
  wrap.appendChild(pl);
  draw();
  const next = h(`<div class="row"><button class="primary">Дальше</button><button data-act="back">Назад</button></div>`);
  next.querySelector('.primary')!.addEventListener('click', () => pregame(o));
  next.querySelector('[data-act=back]')!.addEventListener('click', home);
  wrap.appendChild(next);
  screen(wrap);
}

// --- Карточка перед партией ---------------------------------------------------------
function pregame(o: Opponent) {
  const wrap = h(`<section class="card"><h2>${o.source === 'assignment' ? 'Задание тренера' : 'Перед партией'}</h2></section>`);
  if (o.source === 'assignment' && o.assignmentId) {
    const t = tasks[o.assignmentId];
    wrap.appendChild(h(`<p><b>${esc(t.assignment.title)}</b> · партия ${t.played.length + 1} из ${t.assignment.games}${t.assignment.comment ? `<br><span class="muted">«${esc(t.assignment.comment)}»</span>` : ''}</p>`));
  }
  wrap.appendChild(opponentCard(o, relativeTag(levelById(o.levelId).targetElo, profile.rating.r)));
  const lock = (k: Opponent['locks'][number]) => (o.locks.includes(k) ? 'disabled' : '');
  const lk = (k: Opponent['locks'][number]) => (o.locks.includes(k) ? ' 🔒' : '');
  const form = h(`<div class="form">
    <label>Цвет${lk('color')} <select data-k="color" ${lock('color')}><option value="w">белые</option><option value="b">чёрные</option><option value="random">случайно</option></select></label>
    <label>Время${lk('time')} <select data-k="time" ${lock('time')}>${(Object.keys(TIME_NAMES) as TimeControl[]).map((t) => `<option value="${t}">${TIME_NAMES[t]}</option>`).join('')}</select></label>
    <label>Помощь${lk('help')} <select data-k="help" ${lock('help')}><option value="friendly">дружеская: подсказки и возврат хода</option><option value="solo">самостоятельно: без оценок и подсказок</option></select></label>
  </div>`);
  for (const k of ['color', 'time', 'help'] as const) {
    const s = form.querySelector(`[data-k=${k}]`) as HTMLSelectElement;
    s.value = o[k];
    s.addEventListener('change', () => { (o as unknown as Record<string, string>)[k] = s.value; });
  }
  wrap.appendChild(form);
  if (o.locks.length) wrap.appendChild(h(`<p class="muted">🔒 — задал тренер.</p>`));
  const row = h(`<div class="row"><button class="primary">Начать партию</button><button data-act="back">Назад</button></div>`);
  row.querySelector('.primary')!.addEventListener('click', () => void startGame(o));
  row.querySelector('[data-act=back]')!.addEventListener('click', home);
  wrap.appendChild(row);
  screen(wrap);
}

// --- Партия ------------------------------------------------------------------------
interface Live {
  id: string;
  opp: Opponent;
  bot: SmartBot;
  chess: Chess;
  startFen: string | null;
  moves: string[];
  playerColor: 'w' | 'b';
  seed: number;
  clocks: { w: number; b: number } | null;
  inc: number;
  clockRunning: boolean;
  helpUsed: boolean;
  losses: (number | null)[];
  moments: Moment[];
  selected: string | null;
  lastMove: [string, string] | null;
  hintStep: number;
  hint: Hint | null;
  coachBest: Map<string, PvLine[]>;
  botThinking: boolean;
  ledMove: BotMove | null;
  message: string;
  botLine: string;
  lastBotEval: number;
  over: boolean;
  confirm: { undo: () => void; keep: () => void; text: string } | null;
  ratedBlocked: boolean;
}

let live: Live | null = null;
let clockTimer: number | null = null;

function makeBot(o: Opponent, seed: number) {
  const persona = personaById(o.personaId);
  const mirror = persona.id === 'mirror';
  return new SmartBot(getBotEngine(), {
    levelId: o.levelId, persona, seed, playerElo: profile.rating.r, speed: profile.settings.speed,
    softHand: profile.settings.softHand && o.source !== 'assignment',
    weightsOverride: mirror ? mirrorWeights(profile.style) : undefined,
    bookOverride: mirror ? mirrorBook(profile.history.map((g) => ({ moves: g.moves, fromStart: g.startFen === null }))) : undefined,
  });
}

async function startGame(o: Opponent, fromSaved?: SavedGame) {
  const seed = fromSaved?.seed ?? Math.floor(Math.random() * 2 ** 31);
  const color = fromSaved?.color ?? (o.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : o.color);
  const startFen = fromSaved ? fromSaved.startFen : o.startFen ?? null;
  const chess = new Chess(startFen ?? undefined);
  const tc = TIME_MS[o.time];
  live = {
    id: fromSaved?.id ?? `g${Date.now().toString(36)}`,
    opp: o, bot: makeBot(o, seed), chess, startFen, moves: [], playerColor: color, seed,
    clocks: fromSaved?.clocks ?? (tc ? { w: tc[0], b: tc[0] } : null), inc: tc ? tc[1] : 0, clockRunning: false,
    helpUsed: fromSaved?.helpUsed ?? false, losses: fromSaved?.losses ?? [], moments: fromSaved?.moments ?? [],
    selected: null, lastMove: null, hintStep: 0, hint: null, coachBest: new Map(), botThinking: false, ledMove: null,
    message: '', botLine: '', lastBotEval: 0, over: false, confirm: null, ratedBlocked: false,
  };
  for (const u of fromSaved?.moves ?? []) {
    const m = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    live.moves.push(u);
    live.lastMove = [m.from, m.to];
  }
  if (!fromSaved) live.botLine = live.bot.startLine() ?? '';
  live.message = fromSaved ? 'Партия продолжена. Расставьте фигуры как на экране.' : 'Расставьте фигуры как на экране и начинайте.';
  if (o.source !== 'free' || o.startFen) live.ratedBlocked = o.source === 'training';
  drawGame();
  saveLive();
  startClock();
  if (chess.turn() !== color) await botTurn();
  else void prepareCoach();
}

async function resumeGame(s: SavedGame) {
  const o: Opponent = { levelId: s.levelId, personaId: s.personaId, color: s.color, time: s.time, help: s.help, locks: [], source: s.source, assignmentId: s.assignmentId, startFen: s.startFen };
  await startGame(o, s);
}

function saveLive() {
  if (!live || live.over) return;
  const g: SavedGame = {
    id: live.id, levelId: live.opp.levelId, personaId: live.opp.personaId, color: live.playerColor, time: live.opp.time,
    help: live.opp.help, source: live.opp.source, assignmentId: live.opp.assignmentId, startFen: live.startFen,
    moves: live.moves, seed: live.seed, clocks: live.clocks, helpUsed: live.helpUsed, losses: live.losses, moments: live.moments,
    lastMoveSan: live.chess.history().slice(-1)[0],
  };
  saveGame(g);
}

function startClock() {
  if (clockTimer) clearInterval(clockTimer);
  if (!live?.clocks) return;
  live.clockRunning = true;
  let last = performance.now();
  clockTimer = window.setInterval(() => {
    if (!live || !live.clocks || live.over) return;
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (!live.clockRunning || live.ledMove || live.confirm) return;
    const side = live.chess.turn();
    live.clocks[side] -= dt;
    if (live.clocks[side] <= 0) {
      live.clocks[side] = 0;
      endGame(side === live.playerColor ? 0 : 1, side === live.playerColor ? 'Время вышло. Победил бот.' : 'У бота вышло время. Победа!');
      return;
    }
    const el = document.querySelector(`[data-clock=${side}]`);
    if (el) el.textContent = fmtClock(live.clocks[side]);
  }, 200);
}

function drawGame() {
  if (!live) return;
  const L = live;
  const p = personaById(L.opp.personaId);
  const lvl = levelById(L.opp.levelId);
  const flipped = L.playerColor === 'b';
  const friendly = L.opp.help === 'friendly';
  const wrap = h(`<section class="game">
    <div class="side">
      <div class="who"><b>${esc(p.name)}</b> · уровень ${lvl.id}${L.bot.softHandActive ? ' · <span class="tag">подстраивается</span>' : ''}
        ${L.clocks ? `<span class="clock" data-clock="${L.playerColor === 'w' ? 'b' : 'w'}">${fmtClock(L.clocks[L.playerColor === 'w' ? 'b' : 'w'])}</span>` : ''}</div>
      ${L.botLine ? `<div class="bubble">«${esc(L.botLine)}»</div>` : ''}
    </div>
    <div class="board-wrap"></div>
    <div class="side">
      <div class="who">Вы · ${L.playerColor === 'w' ? 'белые' : 'чёрные'}${L.clocks ? `<span class="clock" data-clock="${L.playerColor}">${fmtClock(L.clocks[L.playerColor])}</span>` : ''}</div>
      <div class="status" role="status" aria-live="polite">${esc(statusText())}</div>
      ${L.hint && L.hintStep >= 1 ? `<div class="hintbox">${esc(L.hint.question)}${L.hintStep >= 3 ? `<br><b>Ход: ${esc(L.hint.san)}</b>` : ''}</div>` : ''}
      ${L.confirm ? `<div class="confirm"><p>${esc(L.confirm.text)}</p><button class="primary" data-act="undo">Вернуть ход</button><button data-act="keep">Оставить</button></div>` : ''}
      <div class="row actions"></div>
      <ol class="moves"></ol>
    </div></section>`);
  const marks = {
    selected: L.selected,
    targets: L.selected ? L.chess.moves({ square: L.selected as never, verbose: true }).map((m) => m.to) : [],
    lastMove: L.ledMove ? null : L.lastMove,
    hint: L.hint && L.hintStep === 2 ? L.hint.highlight : L.hint && L.hintStep >= 3 ? [L.hint.move.slice(0, 2), L.hint.move.slice(2, 4)] : [],
    led: L.ledMove ? [L.ledMove.uci.slice(0, 2), L.ledMove.uci.slice(2, 4)] : [],
    check: kingInCheck(L.chess),
  };
  renderBoard(wrap.querySelector('.board-wrap')!, L.chess, flipped, marks, onSquare);
  const acts = wrap.querySelector('.actions')!;
  const add = (label: string, fn: () => void, cls = '', disabled = false) => {
    const b = h(`<button class="${cls}" ${disabled ? 'disabled' : ''}>${label}</button>`);
    b.addEventListener('click', fn);
    acts.appendChild(b);
  };
  const myTurn = L.chess.turn() === L.playerColor && !L.botThinking && !L.ledMove && !L.over && !L.confirm;
  if (friendly) {
    add(L.hintStep === 0 ? 'Подсказка' : L.hintStep < 3 ? 'Ещё подсказка' : 'Подсказка показана', () => void nextHint(), '', !myTurn || L.hintStep >= 3);
    add('Вернуть ход', takeback, '', !myTurn || L.moves.length < 2);
  }
  if (L.clocks) add(L.clockRunning ? 'Пауза' : 'Продолжить часы', () => { L.clockRunning = !L.clockRunning; drawGame(); });
  add('Предложить ничью', offerDraw, '', !myTurn);
  add('Сдаться', () => endGame(0, 'Вы сдались.'), 'danger', L.over);
  add('Выйти', () => { saveLive(); live = null; if (clockTimer) clearInterval(clockTimer); home(); });
  if (L.confirm) {
    wrap.querySelector('[data-act=undo]')!.addEventListener('click', L.confirm.undo);
    wrap.querySelector('[data-act=keep]')!.addEventListener('click', L.confirm.keep);
  }
  const ol = wrap.querySelector('.moves')!;
  const hist = L.chess.history();
  const offset = L.startFen && L.startFen.split(' ')[1] === 'b' ? 1 : 0;
  const all = offset ? ['…', ...hist] : hist;
  for (let i = 0; i < all.length; i += 2) ol.appendChild(h(`<li>${esc(all[i])} ${all[i + 1] ? esc(all[i + 1]) : ''}</li>`));
  screen(wrap);
  ol.scrollTop = ol.scrollHeight;
}

function statusText(): string {
  const L = live!;
  const pre = L.message ? `${L.message} ` : '';
  if (L.over) return 'Партия окончена.';
  if (L.ledMove) return `${pre}Ход бота: ${L.ledMove.san}. Переставьте его фигуру (подсвечены клетки).`;
  if (L.botThinking) return `${personaById(L.opp.personaId).name} думает…`;
  if (L.chess.turn() !== L.playerColor) return pre;
  return pre + (L.chess.inCheck() ? 'Вам шах! Ваш ход.' : 'Ваш ход.');
}

function onSquare(sq: string) {
  const L = live;
  if (!L || L.over || L.confirm || L.botThinking) return;
  L.message = '';
  // Режим огоньков: игрок переставляет фигуру бота
  if (L.ledMove) {
    const from = L.ledMove.uci.slice(0, 2);
    const to = L.ledMove.uci.slice(2, 4);
    if (!L.selected) {
      if (sq === from) L.selected = sq;
      else L.message = `Возьмите фигуру бота на ${from}.`;
    } else if (sq === to) {
      L.selected = null;
      const mv = L.ledMove;
      L.ledMove = null;
      applyBotMove(mv);
      return;
    } else {
      L.selected = sq === from ? null : L.selected;
      L.message = `Поставьте фигуру на ${to}.`;
    }
    drawGame();
    return;
  }
  if (L.chess.turn() !== L.playerColor) return;
  const piece = L.chess.get(sq as never);
  if (L.selected) {
    const moves = L.chess.moves({ square: L.selected as never, verbose: true }).filter((m) => m.to === sq);
    if (moves.length) {
      if (moves.length > 1 || moves[0].promotion) {
        choosePromotion(moves, (m) => void playerMove(m));
        return;
      }
      void playerMove(moves[0]);
      return;
    }
    if (piece && piece.color === L.playerColor) L.selected = sq;
    else {
      L.selected = null;
      L.message = 'Так ходить нельзя. Позиция не изменилась.';
    }
  } else if (piece && piece.color === L.playerColor) {
    L.selected = sq;
  }
  drawGame();
}

function choosePromotion(moves: Move[], cb: (m: Move) => void) {
  const dlg = h(`<div class="modal"><div class="card"><h3>Во что превратить пешку?</h3><div class="row"></div></div></div>`);
  const names: Record<string, string> = { q: 'Ферзь', r: 'Ладья', b: 'Слон', n: 'Конь' };
  for (const m of moves) {
    const b = h(`<button>${names[m.promotion ?? 'q']}</button>`);
    b.addEventListener('click', () => { dlg.remove(); cb(m); });
    dlg.querySelector('.row')!.appendChild(b);
  }
  document.body.appendChild(dlg);
}

async function coachLines(fen: string): Promise<PvLine[]> {
  const L = live!;
  const cached = L.coachBest.get(fen);
  if (cached) return cached;
  const a = await getCoachEngine().analyse(fen, { depth: 11, multiPv: 3 });
  L.coachBest.set(fen, a.lines);
  return a.lines;
}

async function prepareCoach() {
  if (!live || live.over) return;
  try {
    await coachLines(live.chess.fen());
  } catch {
    /* без тренера тоже можно играть */
  }
}

async function nextHint() {
  const L = live!;
  if (L.hintStep >= 3) return;
  L.helpUsed = true;
  if (!L.hint) {
    L.message = 'Думаю над подсказкой…';
    drawGame();
    const lines = await coachLines(L.chess.fen());
    L.message = '';
    // «Ход человека посильнее»: лучший из топ-3, но не выбираем неочевидный, если разница мала
    const best = lines[0];
    if (!best) return;
    L.hint = makeHint(L.chess.fen(), best);
  }
  L.hintStep++;
  drawGame();
}

function takeback() {
  const L = live!;
  if (L.moves.length < 2) return;
  L.chess.undo();
  L.chess.undo();
  L.moves.splice(-2);
  L.losses.splice(-1);
  L.helpUsed = true;
  L.hint = null;
  L.hintStep = 0;
  L.selected = null;
  L.lastMove = null;
  L.message = 'Ход возвращён вместе с ответом бота. В истории это будет отмечено.';
  saveLive();
  drawGame();
}

function offerDraw() {
  const L = live!;
  const ply = L.moves.length;
  if (L.bot.acceptsDraw(L.lastBotEval, ply)) endGame(0.5, 'Бот согласился на ничью.');
  else {
    L.message = `${personaById(L.opp.personaId).name} отказывается от ничьей.`;
    drawGame();
  }
}

async function playerMove(m: Move) {
  const L = live!;
  const fenBefore = L.chess.fen();
  L.chess.move(m);
  const uci = toUci(m);
  L.moves.push(uci);
  L.lastMove = [m.from, m.to];
  L.selected = null;
  L.hint = null;
  L.hintStep = 0;
  if (L.clocks) L.clocks[L.playerColor] += L.inc;
  saveLive();
  drawGame();
  if (checkOver()) return;

  // Тренер оценивает ход: потеря = лучший ход − сыгранный
  const evalPromise = (async () => {
    try {
      const lines = await coachLines(fenBefore);
      const best = lines[0];
      if (!best) return null;
      let played = lines.find((l) => l.move === uci)?.cp;
      if (played === undefined) {
        const a = await getCoachEngine().analyse(fenBefore, { depth: 11, multiPv: 1, searchMoves: [uci] });
        played = a.lines[0]?.cp ?? best.cp;
      }
      const loss = Math.max(0, Math.min(1500, best.cp - played));
      return { loss, best };
    } catch {
      return null;
    }
  })();

  const friendly = L.opp.help === 'friendly';
  const res = friendly ? await evalPromise : null;
  if (friendly && res && res.loss > 200 && !L.over) {
    const ok = await new Promise<boolean>((resolve) => {
      L.confirm = {
        text: 'Уверены? После этого хода соперник может выиграть материал или атаковать.',
        undo: () => resolve(false),
        keep: () => resolve(true),
      };
      drawGame();
    });
    L.confirm = null;
    if (!ok) {
      L.chess.undo();
      L.moves.pop();
      L.helpUsed = true;
      L.lastMove = null;
      L.message = 'Ход отменён. Подумайте ещё.';
      saveLive();
      drawGame();
      return;
    }
  }
  void evalPromise.then((r) => recordPlayerMove(fenBefore, m, uci, r));
  await botTurn();
}

function recordPlayerMove(fenBefore: string, m: Move, uci: string, r: { loss: number; best: PvLine } | null) {
  const L = live;
  if (!L) return;
  const ply = L.moves.indexOf(uci, Math.max(0, L.moves.length - 3));
  L.losses.push(r ? r.loss : null);
  // стиль игрока для Зеркала
  const facts = moveFacts(new Chess(fenBefore), m, r?.loss ?? 0, 80);
  profile.style.moves++;
  for (const [k, v] of Object.entries(facts.features)) if (v) profile.style.counts[k as keyof typeof facts.features] = (profile.style.counts[k as keyof typeof facts.features] ?? 0) + 1;
  if (r && r.loss >= 120 && r.best.move !== uci) {
    const ex = explainMistake(fenBefore, uci, r.best);
    const c = new Chess(fenBefore);
    const bestSan = c.moves({ verbose: true }).find((x) => toUci(x) === r.best.move)?.san ?? r.best.move;
    L.moments.push({ ply, fen: fenBefore, played: uci, playedSan: m.san, best: r.best.move, bestSan, loss: r.loss, text: ex.text, motif: ex.motif });
    if (r.loss >= 300) {
      const line = L.bot.playerBlunderLine();
      if (line) L.botLine = line;
    }
  }
  saveLive();
}

async function botTurn() {
  const L = live!;
  if (L.over) return;
  L.botThinking = true;
  drawGame();
  const t0 = performance.now();
  const side = L.chess.turn();
  let mv: BotMove;
  try {
    mv = await L.bot.getMove({
      fen: L.chess.fen(), history: L.moves, fromStart: L.startFen === null,
      botClockMs: L.clocks ? L.clocks[side] : null, botClockInitialMs: TIME_MS[L.opp.time]?.[0] ?? null,
    });
  } catch {
    L.botThinking = false;
    L.message = 'Бот не ответил. Нажмите «Повторить ход бота».';
    drawGame();
    const b = h(`<button class="primary">Повторить ход бота</button>`);
    b.addEventListener('click', () => void botTurn());
    document.querySelector('.actions')?.prepend(b);
    return;
  }
  const wait = mv.thinkMs - (performance.now() - t0);
  if (wait > 0) await sleep(wait);
  if (live !== L || L.over) return;
  L.botThinking = false;
  L.lastBotEval = mv.evalCp;
  if (mv.line) L.botLine = mv.line;
  if (mv.resign) {
    endGame(1, `${personaById(L.opp.personaId).name} сдался.`);
    return;
  }
  if (profile.settings.ledMode) {
    L.ledMove = mv;
    drawGame();
    return;
  }
  applyBotMove(mv);
  if (mv.offerDraw && !L.over) {
    const accept = confirmDraw();
    void accept.then((yes) => { if (yes) endGame(0.5, 'Ничья по соглашению.'); });
  }
}

function confirmDraw(): Promise<boolean> {
  return new Promise((resolve) => {
    const L = live!;
    L.confirm = { text: `${personaById(L.opp.personaId).name} предлагает ничью.`, undo: () => { L.confirm = null; resolve(true); }, keep: () => { L.confirm = null; drawGame(); resolve(false); } };
    drawGame();
    const btns = document.querySelectorAll('.confirm button');
    if (btns[0]) btns[0].textContent = 'Согласиться';
    if (btns[1]) btns[1].textContent = 'Играть дальше';
  });
}

function applyBotMove(mv: BotMove) {
  const L = live!;
  const side = L.chess.turn();
  const m = L.chess.move({ from: mv.uci.slice(0, 2), to: mv.uci.slice(2, 4), promotion: mv.uci[4] });
  L.moves.push(mv.uci);
  L.lastMove = [m.from, m.to];
  if (L.clocks) L.clocks[side] += L.inc;
  saveLive();
  drawGame();
  if (checkOver()) return;
  void prepareCoach();
}

function checkOver(): boolean {
  const L = live!;
  const c = L.chess;
  if (!c.isGameOver()) return false;
  if (c.isCheckmate()) {
    const loserIsPlayer = c.turn() === L.playerColor;
    endGame(loserIsPlayer ? 0 : 1, loserIsPlayer ? 'Мат. Победил бот.' : 'Мат! Вы победили.');
  } else if (c.isStalemate()) endGame(0.5, 'Пат. Ничья.');
  else if (c.isThreefoldRepetition()) endGame(0.5, 'Троекратное повторение. Ничья.');
  else if (c.isInsufficientMaterial()) endGame(0.5, 'Недостаточно материала. Ничья.');
  else endGame(0.5, 'Ничья.');
  return true;
}

function endGame(score: 0 | 0.5 | 1, text: string) {
  const L = live;
  if (!L || L.over) return;
  L.over = true;
  if (clockTimer) clearInterval(clockTimer);
  saveGame(null);
  const p = personaById(L.opp.personaId);
  const endLine = L.bot.endLine(score === 1 ? 'botLoses' : score === 0 ? 'botWins' : 'draw');
  const src = L.opp.source;
  const rated = L.startFen === null && !L.helpUsed && !L.bot.cfg.softHand && src !== 'training' && L.moves.length >= 6;
  const before = Math.round(profile.rating.r);
  const counted = L.losses.slice(4).filter((x): x is number => x !== null);
  const avgLoss = counted.length >= 5 ? counted.reduce((a, b) => a + b, 0) / counted.length : null;
  if (rated) {
    profile.rating = updateRating(profile.rating, profile.ratedGames, L.bot.effectiveElo(), score, avgLoss);
    profile.ratedGames++;
  }
  const rec: GameRecord = {
    id: L.id, date: new Date().toISOString().slice(0, 16).replace('T', ' '), levelId: L.opp.levelId, personaId: p.id,
    color: L.playerColor, time: L.opp.time, help: L.opp.help, score, resultText: score === 1 ? 'победа' : score === 0 ? 'поражение' : 'ничья',
    rated, helpUsed: L.helpUsed, source: src, assignmentId: L.opp.assignmentId, startFen: L.startFen, moves: L.moves,
    moments: [...L.moments].sort((a, b) => b.loss - a.loss).slice(0, 3), ratingBefore: before, ratingAfter: Math.round(profile.rating.r), avgLoss,
  };
  profile.history.unshift(rec);
  profile.personaLastPlayed[p.id] = new Date().toISOString();
  const st = profile.lossStreak[p.id] ?? { n: 0, day: today() };
  profile.lossStreak[p.id] = score === 0 ? { n: (st.day === today() ? st.n : 0) + 1, day: today() } : { n: 0, day: today() };
  if (src === 'free') profile.lastFree = { levelId: L.opp.levelId, personaId: p.id, color: L.opp.color, time: L.opp.time, help: L.opp.help };
  persist();
  let taskNote = '';
  if (src === 'assignment' && L.opp.assignmentId && tasks[L.opp.assignmentId]) {
    tasks[L.opp.assignmentId] = applyTaskResult(tasks[L.opp.assignmentId], L.id, score);
    saveTasks(tasks);
    taskNote = L.opp.assignmentId;
  }
  postGame(rec, text, endLine, taskNote);
}

// --- После партии ------------------------------------------------------------------
function postGame(rec: GameRecord, text: string, endLine: string | null, taskId: string) {
  const L = live!;
  const o = L.opp;
  const wrap = h(`<section class="card post"><h2>${esc(text)}</h2></section>`);
  if (endLine) wrap.appendChild(h(`<div class="bubble">${esc(personaById(rec.personaId).name)}: «${esc(endLine)}»</div>`));
  const d = rec.ratingAfter - rec.ratingBefore;
  wrap.appendChild(h(`<p>${rec.rated ? `Рейтинг: ${rec.ratingBefore} → <b>${rec.ratingAfter}</b> (${d >= 0 ? '+' : ''}${d})` : `Партия не влияет на рейтинг${rec.helpUsed ? ' (была помощь)' : rec.source === 'training' ? ' (тренировка)' : ''}.`}</p>`));
  const row = h(`<div class="row"></div>`);
  const btn = (label: string, fn: () => void, primary = false) => {
    const b = h(`<button class="${primary ? 'primary' : ''}">${label}</button>`);
    b.addEventListener('click', fn);
    row.appendChild(b);
  };
  const t = taskId ? tasks[taskId] : null;
  if (t) {
    wrap.appendChild(h(`<p><b>${esc(t.assignment.title)}</b>: ${esc(taskProgressText(t))}</p>`));
    if (t.status === 'active') btn('Следующая партия задания', () => pregame(resolveOpponent({ profile, task: t, today: today() })), true);
    else {
      wrap.appendChild(h(`<p>${t.status === 'done' ? 'Задание выполнено.' : 'Серия сыграна, тренер увидит партии.'} В прототипе нет сервера: отправьте тренеру отчёт кнопкой ниже.</p>`));
      btn('Отправить отчёт тренеру', () => shareReport(t), true);
    }
    if (rec.moments.length) btn('Разобрать момент', () => review(rec));
    btn('На главную', home);
  } else {
    btn('Реванш', () => void startGame({ ...o, color: o.color === 'random' ? 'random' : o.color }), true);
    if (rec.moments.length) btn('Разобрать момент', () => review(rec));
    btn('Сменить соперника', () => choose(o));
    btn('На главную', home);
  }
  wrap.appendChild(row);
  live = null;
  screen(wrap);
}

function shareReport(t: (typeof tasks)[string]) {
  const games = t.played.map((g, i) => {
    const r = profile.history.find((x) => x.id === g.gameId);
    return `${i + 1}. ${r ? `${personaById(r.personaId).name}, ${r.resultText}, ходы: ${r.moves.join(' ')}` : g.score}`;
  });
  const text = `Задание «${t.assignment.title}»: ${taskProgressText(t)}\n${games.join('\n')}`;
  void navigator.clipboard?.writeText(text).then(() => alertBox('Отчёт скопирован — вставьте его в сообщение тренеру.'), () => alertBox(text));
}

function alertBox(text: string) {
  const dlg = h(`<div class="modal"><div class="card"><p style="white-space:pre-wrap">${esc(text)}</p><button class="primary">Понятно</button></div></div>`);
  dlg.querySelector('button')!.addEventListener('click', () => dlg.remove());
  document.body.appendChild(dlg);
}

// --- Разбор ------------------------------------------------------------------------
function review(rec: GameRecord) {
  const wrap = h(`<section class="card"><h2>Разбор: ключевые моменты</h2></section>`);
  if (!rec.moments.length) wrap.appendChild(h(`<p>Крупных ошибок не нашлось. Вот запись партии: ${esc(rec.moves.join(' '))}</p>`));
  for (const m of rec.moments) {
    const c = new Chess(m.fen);
    const box = h(`<div class="moment"><div class="mtext"><p>Вы сыграли <b>${esc(m.playedSan)}</b>. ${esc(m.text)}</p>
      <p class="muted">Тема: ${esc(MOTIF_NAMES[m.motif as keyof typeof MOTIF_NAMES] ?? m.motif)} · потеря ≈ ${Math.round(m.loss / 100 * 10) / 10} пешки</p>
      <div class="row"><button class="primary">Сыграть с этой позиции</button></div>
      <p class="muted small">Рядом будут задачи и урок по этой теме из каталога школы.</p></div></div>`);
    box.prepend(miniBoard(c, rec.color === 'b', { lastMove: null, hint: [m.best.slice(0, 2), m.best.slice(2, 4)] }));
    box.querySelector('button')!.addEventListener('click', () => void startGame({
      levelId: rec.levelId, personaId: rec.personaId, color: rec.color, time: 'none', help: 'friendly', locks: [], source: 'training', startFen: m.fen,
    }));
    wrap.appendChild(box);
  }
  const back = h(`<div class="row"><button>На главную</button></div>`);
  back.querySelector('button')!.addEventListener('click', home);
  wrap.appendChild(back);
  screen(wrap);
}

home();
