import { updateBoardRecord } from './game/scorecard';
import { introduction } from './gaze-intro';
import { pieceArt } from './smartbots/pieces';
import type { Color, PieceSymbol } from 'chess.js';
// Точка входа: экраны настройки, калибровки, результатов, игры и проверки точности.

import { arrangeFrames } from './gaze/arrange';
import { CAREFUL_IDS, framePathAt, MAX_LIGHT_SPEED, NAV_IDS, sharedPeriod } from './gaze/targets';
import { headHintText, headOffset, headRefFrom, roomCheck, type HeadRef } from './gaze/headpos';
import { Chess } from 'chess.js';
import { Calibrator, MIN_POINTS, type PointRecording } from './gaze/calibrator';
import { DwellSelector, type DwellFire } from './gaze/dwell';
import { onVerticalEdge, pearson, phases, PursuitSelector } from './gaze/pursuit';
import { GazeSmoother, type Point } from './gaze/filter';
import type { FrameStatus } from './gaze/features';
import { percentile } from './gaze/regression';
import { Tracker } from './gaze/tracker';
import { SyntheticTracker } from './gaze/synthetic';
import { FILES, GameController, squaresOfQuadrant } from './game/controller';
import { reportText } from './report';
import { setSound, soundBreakDone, soundConfirm, soundOpponent, soundPick, unlockSound } from './sound';
import { NAME, NEAR, TileFlow, type Tile } from './game/tiles';
import { addGame, HINTS_LABEL, LEVEL_LABEL, loadHistory, loadProfile, removeLastGame, saveProfile, SIZE_LABEL, SPEEDS, summary, winStreak } from './profile';
import { biggerSize, chooseTileSize, directGeometry, headCanMove, tileBox, tilesGeometry } from './game/layout';
import { coachText, describeMove, grade, sanRu, threatsTo, threatText, type Grade } from './game/explain';
import type { Analysis } from './game/bot';

// ---------- настройки из адреса ----------
const params = new URLSearchParams(location.search);
const num = (k: string, d: number) => (params.has(k) && !Number.isNaN(Number(params.get(k))) ? Number(params.get(k)) : d);
const settings = {
  mouse: params.has('mouse'), // отладка: мышь вместо глаз
  noise: num('noise', 0), // отладка: искусственная ошибка мыши, px
  dwellMs: num('dwell', 0), // 0 — по выбранной скорости
  level: Math.min(3, Math.max(1, num('level', 2))) as 1 | 2 | 3,
  zoom: (params.get('zoom') ?? 'auto') as 'auto' | 'always' | 'never' | 'scan',
  test: params.get('test'), // 'accuracy' — экран проверки точности
  // кружок взгляда по умолчанию скрыт: он дрожит и отвлекает; ?cursor=1 — показать
  cursor: params.get('cursor') === '1',
  // 'head' — управление поворотом головы (точнее), 'eyes' — только глаза
  input: (params.get('input') ?? '') as '' | 'eyes' | 'head',
  // 'tiles' — выбор хода крупными плитками (по умолчанию), 'board' — прямо на доске
  ui: (params.get('ui') ?? 'tiles') as 'tiles' | 'board',
};
const ASSET_BASE = new URL('./', location.href).href;
const SAVE_KEY = 'chess-gaze-pgn';

const app = document.getElementById('app')!;
const cursor = document.getElementById('cursor')!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const storage = {
  get(k: string) {
    try { return localStorage.getItem(k); } catch { return null; }
  },
  set(k: string, v: string): boolean {
    try { localStorage.setItem(k, v); return true; } catch { return false; /* приватный режим или нет места */ }
  },
};

/** Запись партии: не получилось — заметное предупреждение, позиция на экране остаётся, игра идёт дальше. */
// игра открыта в двух вкладках: пишет только одна (ведущая), вторая не трогает сохранение.
// Ведущая закрылась — вторая становится ведущей и берёт партию из сохранения (свежую, а не свою старую).
let otherTab = false;
const TAB_WARN = 'Игра открыта в другой вкладке. Здесь ходы не сохраняются — закройте эту вкладку.';
function tabWarn(on: boolean) {
  document.querySelector('.save-warn.tab')?.remove();
  if (on) document.body.append(el('div', 'save-warn tab', TAB_WARN));
}
const locks = (navigator as Navigator & { locks?: LockManager }).locks;
if (locks?.request) {
  const hold = () => new Promise<void>(() => {});
  locks.request('chess-gaze-game', { ifAvailable: true }, async (lock) => {
    if (lock) return hold();
    otherTab = true;
    tabWarn(true);
    // ждём, пока другая вкладка закроется
    void locks.request('chess-gaze-game', async () => {
      otherTab = false;
      shadowSave = null;
      tabWarn(false);
      if (tilesSession && document.querySelector('.game')) {
        tilesSession = null; // партия — из сохранения той вкладки
        handler = null;
        showGame();
      } else tilesSession = null;
      return hold();
    });
  }).catch(() => {});
} else {
  // старый браузер без замков: после чужой записи эта вкладка больше не пишет
  addEventListener('storage', (e) => {
    if (e.key !== SAVE_KEY || otherTab) return;
    otherTab = true;
    tabWarn(true);
  });
}

/** Вторая вкладка не пишет в хранилище: её партия живёт только в памяти (новая партия — своя, не чужая). */
let shadowSave: string | null = null;
function readSave(): string {
  return shadowSave ?? storage.get(SAVE_KEY) ?? '';
}
function saveGame(pgn: string) {
  if (otherTab) { shadowSave = pgn; return; }
  const ok = storage.set(SAVE_KEY, pgn);
  let w = document.querySelector<HTMLElement>('.save-warn');
  if (ok) { w?.remove(); return; }
  if (!w) {
    w = el('div', 'save-warn', 'Партия не сохранилась: в браузере не хватает места. Играть можно дальше, но после перезагрузки последние ходы пропадут.');
    document.body.append(w);
  }
}

// ---------- общий перехват ошибок ----------
// любая ошибка записывается в данные для помощника; если после неё экран «застыл» (ничего не выбирается),
// игрок получает выбор взглядом: вернуться к партии или настроить заново
const errorLog: string[] = [];
let lastRescue = 0;
function onAppError(e: unknown) {
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  errorLog.push(msg.slice(0, 300));
  if (errorLog.length > 20) errorLog.shift();
  const check = (k: number) => setTimeout(() => {
    const busy = handler !== null || !!document.querySelector('.countdown, .calib, .follow-trial, .home, .screen');
    if (busy || performance.now() - lastRescue < 20000) return;
    if (k < 1) return check(k + 1);
    lastRescue = performance.now();
    pursuitHalves('<b>Что-то пошло не так.</b><br>Партия сохранена.', ['Продолжить партию', 'вернуться к игре'], ['Настроить заново', 'около минуты'], (p) => (p === 'left' ? showGame() : runFollowSetup()), true);
  }, 3000);
  check(0);
}
addEventListener('error', (e) => onAppError(e.error ?? e.message));
addEventListener('unhandledrejection', (e) => onAppError(e.reason));

// ---------- поток взгляда ----------
interface GazeSample {
  t: number;
  point: Point | null;
  features: number[] | null;
  status: FrameStatus;
}

const calibrator = new Calibrator();
// профиль игрока: режим, скорость, размер плиток, подсказки — всё сохраняется
const profile = loadProfile();
if (params.get('select') === 'dwell') profile.select = 'dwell'; // только для проверок
const saveProf = () => saveProfile(profile);
setSound(profile.sound === 'on');
// явное время удержания в адресе (?dwell=…) — выбор удержанием взгляда (отладка, проверки)
if (settings.dwellMs) profile.select = 'dwell';
function speed() {
  return SPEEDS.find((s) => s.id === profile.speed) ?? SPEEDS[1];
}
function nextSpeed() {
  const i = (SPEEDS.indexOf(speed()) + 1) % SPEEDS.length;
  profile.speed = SPEEDS[i].id;
  saveProf();
  return SPEEDS[i];
}
const dwellMs = () => settings.dwellMs || speed().ms;
const botLevel = (): 1 | 2 | 3 => (params.has('level') ? settings.level : profile.level);
/** Каким способом управлять: адрес > выбор помощника > что намерила автонастройка. */
function inputMode(): 'eyes' | 'head' {
  if (settings.input) return settings.input;
  if (profile.input !== 'auto') return profile.input;
  return profile.headMoves === false ? 'eyes' : 'head';
}
/** Нужно ли перед калибровкой проверить, двигается ли голова. */
const needHeadTest = () => !settings.input && profile.input === 'auto';
// сильное сглаживание: спокойная точка важнее скорости, плитки большие
const smoother = new GazeSmoother(0.35, 0.002);
let handler: ((s: GazeSample) => void) | null = null;
let lastPointT = 0;
let cursorVisible = false;

/** счётчики кадров для диагностики: видно, почему калибровка не получилась */
const stats = { total: 0, ok: 0, blink: 0, noface: 0, times: [] as number[] };
(window as any).__stats = stats;
function fps() {
  const t = stats.times;
  return t.length > 1 ? ((t.length - 1) * 1000) / (t[t.length - 1] - t[0]) : 0;
}

function dispatch(s: GazeSample) {
  stats.total++;
  stats[s.status]++;
  stats.times.push(s.t);
  if (stats.times.length > 30) stats.times.shift();
  if (s.point) lastPointT = s.t;
  lastFrameT = performance.now();
  if (settings.cursor && cursorVisible && s.point) {
    cursor.hidden = false;
    cursor.style.left = `${s.point.x}px`;
    cursor.style.top = `${s.point.y}px`;
    cursor.classList.remove('lost');
  } else if (!s.point) cursor.classList.add('lost');
  if (!cursorVisible) cursor.hidden = true;
  handler?.(s);
}

const tracker = settings.mouse ? null : params.has('synthetic') ? (new SyntheticTracker(Number(params.get('snoise') ?? 0.004), params.has('blinks')) as unknown as Tracker) : new Tracker();
if (tracker) {
  tracker.onFrame((f) => {
    let point: Point | null = null;
    if (f.features && calibrator.ready) {
      const p = calibrator.predict(f.features)!;
      point = smoother.push(p, f.t);
    }
    dispatch({ t: f.t, point, features: f.features, status: f.status });
  });
  if (tracker instanceof Tracker) tracker.onError = onAppError;
  document.addEventListener('visibilitychange', async () => {
    // скрытая вкладка — камера выключается; при возвращении включается снова
    if (document.hidden) tracker.stop();
    else if (!tracker.active && cameraWanted) {
      try { await tracker.startCamera(); } catch { /* покажется при следующем кадре */ }
    }
  });
}
let cameraWanted = false;

// зажатый Enter не проходит шаг за шагом до хода: одно нажатие — один выбор
addEventListener('keydown', (e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); } }, true);

// камера пропала (занята другой программой, отключилась, браузер остановил поток):
// крупное сообщение и повторное подключение каждые 3 с; после восстановления выбор начинается заново
let lastFrameT = 0;
if (tracker instanceof Tracker) {
  let camWarn: HTMLElement | null = null;
  let retrying = false;
  const reconnect = async () => {
    if (retrying) return;
    retrying = true;
    try {
      await tracker.startCamera();
      camWarn?.querySelector('.cam-why')?.replaceChildren('Подключаюсь снова… Если камера занята другой программой, закройте её.');
    } catch (e) {
      const n = (e as { name?: string })?.name;
      if (n === 'NotAllowedError' || n === 'SecurityError') camWarn?.querySelector('.cam-why')?.replaceChildren('Камера запрещена для сайта. Помощнику: значок камеры в адресной строке → Разрешить.');
    }
    retrying = false;
  };
  setInterval(() => {
    if (!cameraWanted || document.hidden || !lastFrameT) return;
    const lost = performance.now() - lastFrameT > 3000;
    if (lost && !camWarn) {
      camWarn = el('div', 'cam-warn');
      const b = el('button', 'help', 'Подключить камеру');
      b.onclick = () => void reconnect();
      camWarn.append(el('div', 'cam-warn-title', 'Камера отключена'), el('div', 'cam-why', 'Подключаюсь снова… Если камера занята другой программой, закройте её.'), b);
      document.body.append(camWarn);
    }
    if (!lost && camWarn) { camWarn.remove(); camWarn = null; }
    if (lost) void reconnect();
  }, 3000);
}

function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}

if (settings.mouse) {
  let mouse: Point | null = null;
  window.addEventListener('mousemove', (e: MouseEvent) => (mouse = { x: e.clientX, y: e.clientY }));
  addEventListener('mouseleave', () => (mouse = null));
  setInterval(() => {
    const t = performance.now();
    const p = mouse ? { x: mouse.x + gaussian() * settings.noise, y: mouse.y + gaussian() * settings.noise } : null;
    dispatch({ t, point: p ? smoother.push(p, t) : null, features: null, status: p ? 'ok' : 'noface' });
  }, 33);
  calibrator.setValidationErrors([settings.noise * 1.2 + 15]);
}

// ---------- цели с удержанием ----------
class GazeTargets {
  sel = new DwellSelector({ dwellMs: dwellMs(), snapPx: 120, refractoryMs: 600, graceMs: 400 });
  private els = new Map<string, HTMLElement>();
  private key = '';
  /** цели, на которых держать взгляд дольше обычного */
  scales = new Map<string, number>();

  /** Задать цели. Если набор не изменился, накопленное удержание сохраняется. */
  set(els: Map<string, HTMLElement>, force = false) {
    const key = [...els.keys()].join('|');
    for (const [id, e] of this.els) if (!els.has(id) || els.get(id) !== e) this.clear(e);
    this.els = els;
    if (key !== this.key || force) this.sel.reset(performance.now(), true);
    this.key = key;
  }

  private clear(e: HTMLElement) {
    e.classList.remove('dwelling', 'focus');
    e.style.removeProperty('--p');
  }

  step(s: GazeSample): DwellFire | null {
    const targets = [...this.els].map(([id, e]) => {
      const r = e.getBoundingClientRect();
      return { id, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, scale: this.scales.get(id) };
    });
    this.sel.setTargets(targets);
    const fire = this.sel.update(s.t, s.point, s.features);
    for (const [id, e] of this.els) {
      const p = this.sel.progress(id);
      e.classList.toggle('dwelling', p > 0.03);
      e.style.setProperty('--p', p.toFixed(3));
      e.classList.toggle('focus', this.sel.focused === id);
    }
    return fire;
  }
}

// ---------- геометрия игрового экрана ----------
function gameLayout() {
  return directGeometry(innerWidth, innerHeight);
}

function errorInCells(px: number) {
  return px / gameLayout().cell;
}

// ---------- экран: подготовка камеры ----------
/** Главная: «Шахматы взглядом» и одна большая кнопка «Старт». Камера включается только после неё. */
function showHome() {
  cursorVisible = false;
  handler = null;
  app.replaceChildren();
  app.append(introduction(() => { unlockSound(); void showSetup(); }));
  // распознавание грузится уже сейчас (камера не нужна): пока помощник усаживает игрока, файлы качаются
  if (tracker instanceof Tracker) tracker.init(ASSET_BASE).catch(() => {});
}

async function showSetup() {
  cursorVisible = false;
  handler = null;
  app.replaceChildren();
  const s = el('section', 'screen camera-setup');
  const cap=el('span','setup-label','Шахматная академия · Настройка взгляда');
  const h = el('h1', '', 'Подготовка камеры');
  const p = el('p', 'big', 'Загружаем распознавание лица…');
  const hint = el('p', '', 'Сядьте прямо, лицо примерно в 50–70 см от экрана, свет спереди. Во время игры старайтесь не двигать головой.');
  const prev = el('div', 'preview');
  const row = el('div', 'setup-actions');
  const go = el('button', 'help setup-start', 'Начать калибровку');
  const fs = el('button', 'help', 'На весь экран');
  const modeBtn = el('button', 'help');
  const MODE_TEXT = {
    auto: 'Управление: игра подберёт сама',
    head: 'Управление: голова + глаза',
    eyes: 'Управление: только глаза',
  };
  const showMode = () => {
    modeBtn.textContent = (settings.input ? MODE_TEXT[settings.input] : MODE_TEXT[profile.input]) + ' (нажмите, чтобы сменить)';
    const m = settings.input || profile.input;
    hint.textContent =
      'Свет спереди, экран на уровне глаз, 50–70 см. ' +
      (profile.select === 'pursuit'
        ? 'Голову держите спокойно. Сначала глазами обведёте кнопки по свету, потом выберете цвет.'
        : m === 'auto'
        ? 'Сначала игра проверит, удобно ли вам поворачивать голову, и подберёт управление.'
        : m === 'head'
          ? 'Наводите на цель кончик носа, как указкой, — небольшими поворотами головы.'
          : 'Голову держите спокойно, выбирайте только глазами.');
  };
  modeBtn.onclick = () => {
    settings.input = '';
    profile.input = profile.input === 'auto' ? 'head' : profile.input === 'head' ? 'eyes' : 'auto';
    saveProf();
    showMode();
  };
  const speedBtn = el('button', 'help', `Скорость выбора: ${speed().label}`);
  speedBtn.onclick = () => (speedBtn.textContent = `Скорость выбора: ${nextSpeed().label}`);
  row.append(go, ' ', fs, ' ', modeBtn, ' ', speedBtn);
  if (profile.select === 'pursuit') modeBtn.hidden = speedBtn.hidden = true; // только глаза — без лишних кнопок
  hint.className='setup-hint';
  const fallback=el('a','setup-manual','Играть без камеры');
  fallback.href='?mouse=1';
  row.append(fallback);
  p.setAttribute('role','status');
  s.append(cap,h, p, prev, hint, row);
  app.append(s);
  fs.onclick = () => document.documentElement.requestFullscreen?.().catch(() => {});

  showMode();
  // до готовности камеры калибровку начать нельзя; при ошибке кнопка становится «Повторить»
  go.disabled = true;
  let loadFailed = false;
  try {
    if (!tracker) throw new Error('нет трекера');
    if (!tracker.active || !tracker.ready) {
      // загрузка и камера — одновременно: разрешение камеры спрашивается сразу, не после загрузки
      const t0 = performance.now();
      let mb = '';
      if (tracker instanceof Tracker) tracker.onProgress = (l, t) => { mb = t ? `Загружено ${(l / 1048576).toFixed(1)} из ${(t / 1048576).toFixed(1)} МБ` : ''; };
      const tick = setInterval(() => {
        if (!tracker.ready) p.textContent = `Загружаем распознавание лица… ${mb || Math.round((performance.now() - t0) / 1000) + ' с'}. Разрешите доступ к камере, если браузер спросит.`;
      }, 300);
      cameraWanted = true;
      try {
        await Promise.all([
          tracker.init(ASSET_BASE).catch((e) => { loadFailed = true; throw e; }),
          tracker.startCamera(),
        ]);
      } finally {
        clearInterval(tick);
        if (tracker instanceof Tracker) tracker.onProgress = null;
      }
    }
  } catch (e) {
    const name = (e as { name?: string })?.name;
    p.textContent =
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Камера запрещена для этого сайта. Разрешите её: значок камеры или замка слева в адресной строке → Камера → Разрешить. Потом нажмите «Повторить».'
        : name === 'NotFoundError' || name === 'OverconstrainedError'
          ? 'Камера не найдена. Проверьте, что она подключена и не занята другой программой, и нажмите «Повторить».'
          : name === 'NotReadableError'
            ? 'Камеру занимает другая программа (например, видеозвонок). Закройте её и нажмите «Повторить».'
            : loadFailed
              ? 'Не удалось загрузить распознавание лица. Проверьте интернет и нажмите «Повторить».'
              : 'Не удалось включить камеру. Нажмите «Повторить». Если не поможет — обновите страницу.';
    s.classList.add('camera-unavailable');
    prev.hidden=true;
    hint.textContent='Партию можно начать без камеры. Если хотите управлять взглядом, проверьте доступ и повторите настройку.';
    console.error(e);
    go.textContent = 'Повторить';
    go.disabled = false;
    go.onclick = () => showSetup();
    return;
  }
  go.disabled = false;
  showCamera(prev);
  const diag = el('p', 'setup-diag');
  s.insertBefore(diag, hint);

  let okSince: number | null = null;
  let lastOkFrame = 0;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    handler = null;
    hideCamera();
    // калибровка с прошлого раза подходит — только короткая проверка, без полного круга
    // выбор слежением: без точек — настройка прямо на кнопках, потом выбор цвета
    if (profile.select === 'pursuit' && !settings.test) {
      loadCalibration();
      runFollowSetup();
    } else if (!settings.test && loadCalibration()) runQuickCheck();
    else runCalibration();
  };
  go.onclick = start;
  const follow = profile.select === 'pursuit' && !settings.test;
  if (follow) go.textContent = 'Начать';
  else if (storage.get(CALIB_KEY)) {
    // калибровка с прошлого раза есть: по умолчанию короткая проверка, полная — по желанию помощника
    go.textContent = 'Начать (короткая проверка)';
    const full = el('button', 'help', 'Полная калибровка');
    full.onclick = () => {
      if (started) return;
      started = true;
      handler = null;
      hideCamera();
      runCalibration();
    };
    row.append(' ', full);
  }
  // условия перед игрой: темно, свет сзади, лицо далеко или близко — предупреждение крупно (игру не держит)
  const room = el('p', 'room-warn');
  room.hidden = true;
  s.insertBefore(room, hint);
  const cv = document.createElement('canvas');
  cv.width = 32;
  cv.height = 24;
  let roomAt = 0;
  const luma = (d: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number) => {
    let sum = 0, n = 0;
    for (let y = Math.max(0, y0); y < Math.min(24, y1); y++) for (let x = Math.max(0, x0); x < Math.min(32, x1); x++) {
      const i = (y * 32 + x) * 4;
      sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      n++;
    }
    return n ? sum / n : 0;
  };
  const checkRoom = (feat: number[] | null) => {
    const v = tracker?.video;
    if (!v || !v.videoWidth || settings.mouse || params.has('synthetic')) return;
    try {
      const ctx = cv.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(v, 0, 0, 32, 24);
      const d = ctx.getImageData(0, 0, 32, 24).data;
      const frame = luma(d, 0, 0, 32, 24);
      let face: number | null = null;
      if (feat) {
        const cx = Math.round(feat[11] * 32), cy = Math.round(feat[12] * 24);
        face = luma(d, cx - 4, cy - 2, cx + 4, cy + 6);
      }
      const w = roomCheck({ frame, face, scale: feat ? feat[13] : null });
      room.hidden = !w;
      if (w) room.textContent = w;
      sessionData.room = { frame: Math.round(frame), face: face === null ? null : Math.round(face), scale: feat ? +feat[13].toFixed(3) : null };
    } catch {
      /* кадр недоступен — без проверки */
    }
  };
  handler = (f) => {
    if (f.t - roomAt > 500) { roomAt = f.t; checkRoom(f.status === 'ok' ? f.features : null); }
    diag.textContent = `Кадров в секунду: ${fps().toFixed(0)} · камера ${tracker.video.videoWidth}×${tracker.video.videoHeight}`;
    if (f.status === 'ok') {
      lastOkFrame = f.t;
      okSince ??= f.t;
      const left = Math.ceil((3000 - (f.t - okSince)) / 1000);
      prev.classList.add('ok');
      if (follow) {
        // отсчёт без надписей: только крупные цифры
        p.textContent = left > 0 ? String(left) : '';
        p.classList.add('digits');
      } else p.textContent = left > 0 ? `Глаза видно. ${storage.get(CALIB_KEY) ? 'Короткая проверка' : 'Калибровка'} начнётся через ${left}…` : 'Начинаем.';
      if (f.t - okSince >= 3000) start();
    } else if (follow && okSince !== null && f.t - lastOkFrame < 1500) {
      // моргание во время отсчёта — отсчёт не начинается заново
    } else {
      okSince = null;
      prev.classList.remove('ok');
      p.classList.remove('digits');
      p.textContent = f.status === 'blink' ? 'Глаза закрыты или прищурены. Откройте глаза.' : 'Лицо не видно. Посмотрите в камеру.';
    }
  };
}

// ---------- видео камеры ----------
// Видео всегда остаётся в документе: убранный из страницы <video> браузер ставит на паузу,
// и распознавание перестаёт получать кадры.
const camWrap = el('div', 'camwrap');
document.body.append(camWrap);
let camFollow = 0;
function showCamera(placeholder: HTMLElement) {
  if (!tracker) return;
  if (tracker.video.parentElement !== camWrap) camWrap.append(tracker.video);
  camWrap.classList.add('show');
  cancelAnimationFrame(camFollow);
  const follow = () => {
    if (!placeholder.isConnected) return hideCamera();
    const r = placeholder.getBoundingClientRect();
    Object.assign(camWrap.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    camFollow = requestAnimationFrame(follow);
  };
  follow();
}
function hideCamera() {
  cancelAnimationFrame(camFollow);
  camWrap.classList.remove('show');
  camWrap.removeAttribute('style');
}

// ---------- экран: калибровка ----------
const CALIB_POINTS: [number, number][] = [
  // по кругу к соседней точке (короткие переходы, точка плавно переезжает), центр — последним
  [0.06, 0.08], [0.5, 0.08], [0.94, 0.08], [0.94, 0.5],
  [0.94, 0.92], [0.5, 0.92], [0.06, 0.92], [0.06, 0.5], [0.5, 0.5],
];
const VALID_POINTS: [number, number][] = [[0.28, 0.3], [0.72, 0.3], [0.72, 0.7], [0.28, 0.7]];

interface PointStats {
  ok: number;
  blink: number;
  noface: number;
}
const calibLog: { x: number; y: number; ok: number; blink: number; noface: number }[] = [];

/** Собирает кадры не меньше minMs; если хороших кадров мало (медленная камера), ждёт до maxMs. */
function collect(minMs: number, maxMs: number, want: number): Promise<{ features: number[][]; st: PointStats }> {
  return new Promise((resolve) => {
    const out: number[][] = [];
    const st: PointStats = { ok: 0, blink: 0, noface: 0 };
    const t0 = performance.now();
    const done = () => {
      handler = null;
      resolve({ features: out, st });
    };
    const mine = (s: GazeSample) => {
      st[s.status]++;
      if (s.features && s.status === 'ok') out.push(s.features);
      const dt = s.t - t0;
      if ((dt >= minMs && out.length >= want) || dt >= maxMs) done();
    };
    handler = mine;
    // на случай, если кадры не приходят вовсе
    setTimeout(() => handler === mine && done(), maxMs + 1000);
  });
}

/**
 * Настройка слежения на настоящих местах кнопок: свет по очереди идёт вдоль всех 4 краёв экрана
 * («Ещё», «Пауза», «Назад», «Подтвердить»), по рамкам четвертей доски и двух плиток справа — там же, где в игре.
 * Игрок просто следит глазами. По тому, насколько уверенно игра узнаёт слежение за каждой целью
 * среди всех остальных, подбираются пороги выбора под глаза игрока. Около минуты: 4 края, 4 четверти, 2 плитки.
 */
const EDGE_IDS = ['more', 'pause', 'back', 'confirm'];

async function followTrial(dot: HTMLElement, note: HTMLElement, fit = false, quick = false): Promise<boolean> {
  dot.style.display = 'none';
  const layer = el('div', 'follow-trial');
  app.append(layer);
  const EDGE = 0;
  const G = tilesGeometry(innerWidth, innerHeight, profile.side, 0.55);
  G.boardX += EDGE;
  G.sideX += EDGE;
  const box = (cls: string, x: number, y: number, w: number, h: number) => {
    const e = el('div', cls);
    Object.assign(e.style, { position: 'fixed', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    layer.append(e);
    return e;
  };
  const items: { id: string; e: HTMLElement; edge: boolean; label: string }[] = [];
  const S = G.S, bx = G.boardX, by = G.boardY + EDGE;
  for (const q of [2, 3, 0, 1]) items.push({ id: `sector:${q}`, e: box('sector trial', bx + (q % 2) * (S / 2), by + (q >= 2 ? S / 2 : 0), S / 2, S / 2), edge: false, label: 'по рамке четверти доски' });
  // плитки, как в игре: 2 × 2 (два варианта, «Ещё», «Назад» / «Подтвердить»)
  const gw = (G.sideW - 16) / 2, gh = (G.sideH - 160) / 2, gx0 = G.sideX, gy0 = G.sideY + EDGE + 140;
  for (let k = 0; k < 4; k++) items.push({ id: `tile:${k}`, e: box('tile trial', gx0 + (k % 2) * (gw + 16), gy0 + Math.floor(k / 2) * (gh + 16), gw, gh), edge: false, label: 'по рамке плитки' });
  const msg = box('follow-note', G.sideX, G.sideY + EDGE, G.sideW, 120);
  // фазы — как в игре: четверти доски вместе, плитки вместе (на одном экране не больше 4 рамок)
  const ph = [...phases(4), ...phases(4)];
  const targets = items.map((it, i) => {
    const r = it.e.getBoundingClientRect();
    const c = { id: it.id, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: 0 };
    if (it.id === 'pause' || it.id === 'confirm') return { ...c, shape: 'vline' as const, hw: 0, hh: r.height / 2 - 70, dir: 1, phase: it.id === 'pause' ? Math.PI / 2 : (3 * Math.PI) / 2, strict: true, periodMs: (4 * (r.height / 2 - 70) * 1000) / EDGE_SPEED };
    if (it.edge) return { ...c, shape: 'hline' as const, hw: r.width / 2 - 150, hh: 0, dir: 1, phase: it.id === 'back' ? Math.PI : 0, strict: true, periodMs: (4 * (r.width / 2 - 150) * 1000) / EDGE_SPEED };
    return { ...c, shape: 'rect' as const, ...framePath(r, it.id.startsWith('sector') ? 16 : 9), dir: i % 2 ? -1 : 1, phase: ph[i] };
  });
  // свет каждой цели записывается целиком: сначала по этим кадрам строится карта взгляда,
  // потом по ней же считается, узнаёт ли игра каждую цель среди остальных
  const probe = new PursuitSelector({ periodMs: CIRCLE_MS });
  const recs: { t0: number; frames: { t: number; f: number[] | null; p: Point | null }[] }[] = [];
  const okBlocks: boolean[] = items.map(() => false);
  // повторный запуск, когда пороги уже подобраны: хватает 4 блоков — по 2 четверти и 2 плитки накрест
  const active = quick ? [0, 3, 4, 7] : items.map((_, i) => i);
  items.forEach((it, i) => { if (!active.includes(i)) it.e.style.visibility = 'hidden'; });
  let todo = [...active];
  // второй проход — только блоки, где слежение не засчиталось
  // два блока подряд не засчитаны — дальше не мучаем: отдых и повтор (иначе ожидание тянется минутами)
  let missRow = 0, giveUp = false;
  for (let pass = 0; pass < 2 && todo.length && !giveUp; pass++) {
  if (pass) {
    for (const i of todo) items[i].e.classList.remove('done-trial');
    msg.textContent = 'Ещё раз — только блоки, где не получилось';
    await sleep(1800);
  }
  for (const i of todo) {
    if (giveUp) break;
    const it = items[i], tg = targets[i];
    for (const x of items) x.e.classList.toggle('dim', x !== it);
    // засчитано — свет останавливается, на блоке крупно «✓ Готово», блок притухает, следующий
    // уверенное слежение засчитывается за 3,5 с, не дожидаясь полного круга света
    const dur = 3500;
    const rec = { t0: performance.now(), frames: [] as { t: number; f: number[] | null; p: Point | null }[] };
    recs[i] = rec;
    {
      // свет едет по рамке без остановки, пока игра не засчитает слежение (не больше 40 с)
      msg.textContent = `Следите глазами за светом ${it.label}`;
      const light = el('div', 'pdot');
      it.e.append(light);
      const t0 = performance.now();
      rec.t0 = t0;
      rec.frames = [];
      // живой отклик: игра видит слежение — светло-зелёный
      // (сравнивается само движение глаз со светом: корреляция не зависит от масштаба)
      let followMs = 0, lastT = 0;
      handler = (smp) => {
        const fr = { t: smp.t, f: smp.status === 'ok' ? smp.features : null, p: smp.status === 'ok' ? smp.point : null };
        rec.frames.push(fr);
        const win = rec.frames.filter((x) => x.t > smp.t - 2000 && (x.f || x.p));
        let sc = 0;
        if (win.length >= 20 && smp.t - t0 > 1200) {
          const sx = win.map((x) => (x.f ? x.f[0] + x.f[2] : x.p!.x)), sy = win.map((x) => (x.f ? x.f[1] + x.f[3] : x.p!.y));
          const lx: number[] = [], ly: number[] = [];
          for (const x of win) { const d = probe.dot(tg, x.t - 150); lx.push(d.x); ly.push(d.y); }
          const rx = Math.abs(pearson(sx, lx)), ry = Math.abs(pearson(sy, ly));
          sc = tg.shape === 'hline' ? rx : tg.shape === 'vline' ? ry : Math.min(rx, ry);
        }
        const on = sc > 0.7;
        if (on && lastT) followMs += smp.t - lastT;
        lastT = smp.t;
        it.e.classList.toggle('following', on);
      };
      const ok = await new Promise<boolean>((resolve) => {
        const step = () => {
          const t = performance.now();
          const d = probe.dot(tg, t);
          const r = it.e.getBoundingClientRect();
          light.style.transform = `translate(${d.x - r.left}px, ${d.y - r.top}px)${tg.shape === 'vline' || (tg.shape === 'rect' && onVerticalEdge(tg, probe.angle(tg, t))) ? ' rotate(90deg)' : ''}`;
          if (followMs > 1800 && t - t0 >= dur) return resolve(true);
          if (t - t0 > 25000) return resolve(false);
          if (t - t0 > dur + 4000) msg.textContent = 'Свет едет дальше — просто следите за ним глазами';
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      handler = null;
      light.remove();
      it.e.classList.remove('following');
      // итог блока виден крупно на самом блоке: «✓ Готово» или «Дальше»
      it.e.classList.add(ok ? 'picked' : 'skipped');
      msg.textContent = ok ? '✓ Готово' : 'Этот блок пропускаем — дальше';
      const okEl = el('div', ok ? 'trial-ok' : 'trial-ok skip', ok ? '✓ Готово' : 'Дальше');
      it.e.append(okEl);
      await sleep(900);
      okEl.remove();
      it.e.classList.remove('picked', 'skipped');
      it.e.classList.add('done-trial');
      okBlocks[i] = ok;
      missRow = ok ? 0 : missRow + 1;
      if (missRow >= 2) giveUp = true;
    }
  }
  todo = todo.filter((i) => !okBlocks[i]);
  }
  const recognised = okBlocks.filter(Boolean).length;
  sessionData.followOk = recognised;
  // где была голова, пока игрок обводил кнопки: во время игры по нему подсказка «Верните голову»
  const ref = headRefFrom(recs.filter(Boolean).flatMap((r) => r.frames.map((x) => x.f).filter((v): v is number[] => !!v)));
  if (ref && !settings.mouse) storage.set(HEADREF_KEY, JSON.stringify(ref));
  for (const x of items) x.e.classList.remove('dim', 'picked', 'done-trial');
  // карта: кадр ↔ где был свет чуть раньше (глаз догоняет свет примерно через 0,15 с)
  const LAG = 150;
  let fitted = false;
  if (fit && !settings.mouse) {
    const pairs: { f: number[]; x: number; y: number }[] = [];
    recs.forEach((r, i) => {
      if (!r) return;
      for (const fr of r.frames) {
        if (!fr.f || fr.t - r.t0 < 900) continue; // первые доли секунды взгляд ещё ищет свет
        const d = probe.dot(targets[i], fr.t - LAG);
        pairs.push({ f: fr.f, x: d.x, y: d.y });
      }
    });
    try {
      calibrator.mode = 'eyes';
      calibrator.setFromTrace(pairs, 24);
      fitted = true;
    } catch (e) {
      console.warn('[follow] карта не построена', e);
      sessionData.followFit = { pairs: pairs.length, ok: false };
      layer.remove();
      dot.style.display = '';
      return false;
    }
  }
  // точки взгляда по кадрам: заново через новую карту или те, что были (мышь, старая карта)
  const sm = new GazeSmoother(0.35, 0.002);
  const pts = recs.map((r) =>
    (r?.frames ?? []).map((fr) => {
      if (fitted && fr.f) return { t: fr.t, p: sm.push(calibrator.predict(fr.f)!, fr.t) as Point | null };
      return { t: fr.t, p: fr.p };
    }),
  );
  const res: Record<string, { own: number; other: number }> = {};
  const errs: number[] = [];
  for (const i of active) {
    const it = items[i], r = recs[i];
    if (!r) continue; // блок не дошёл до очереди (настройку прервали после двух пропусков)
    // все цели группы «движутся» для подсчёта, светилась только одна — так видно, не спутает ли игра её с другими
    const sel = new PursuitSelector({ periodMs: CIRCLE_MS, windowMs: 3000, minScore: 2, edgeMin: 2 });
    // как в игре: на экране вместе либо четверти, либо плитки, плюс «Пауза» и «Назад»
    const group = it.id.startsWith('tile') ? 'tile' : 'sector';
    sel.setTargets(targets.filter((x) => EDGE_IDS.includes(x.id) || x.id.startsWith(it.edge ? 'sector' : group)));
    const own: number[] = [], other: number[] = [], dist: number[] = [];
    for (const { t, p } of pts[i]) {
      sel.update(t, p);
      if (p && t - r.t0 >= 900) {
        const d = probe.dot(targets[i], t - LAG);
        dist.push(Math.hypot(p.x - d.x, p.y - d.y));
      }
      if (t - r.t0 < 2500 || !sel.scores.size) continue;
      own.push(sel.scores.get(it.id) ?? 0);
      const o = [...sel.scores].filter(([k]) => k !== it.id).sort((a, b) => b[1] - a[1])[0];
      other.push(o[1]);
      (sessionData.followWho ??= {} as Record<string, string>) && ((sessionData.followWho as Record<string, string>)[it.id] = o[0]);
    }
    if (dist.length >= 10) errs.push(percentile(dist, 0.5));
    if (own.length >= 10) res[it.id] = { own: percentile(own, 0.75), other: percentile(other, 0.75) };
  }
  layer.remove();
  dot.style.display = '';
  sessionData.followTrial = res;
  if (fitted) {
    calibrator.setValidationErrors(errs);
    saveCalibration();
    sessionData.followFit = { ok: true, errs: errs.map(Math.round) };
  }
  // настройка засчитана, только если игра узнала слежение почти на всех блоках
  if (recognised < active.length - (quick ? 1 : 2)) {
    saveProf();
    return false;
  }
  profile.edgeTuned = true;
  const sc = (id: string) => res[id]?.own;
  const EDGES = EDGE_IDS;
  const edges = EDGES.map(sc).filter((v): v is number => v !== undefined);
  const tiles = Object.keys(res).filter((k) => !EDGES.includes(k)).map(sc) as number[];
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Math.round(v * 100) / 100));
  // порог — чуть ниже того, что получилось у игрока, но не ниже 0,6: случайные совпадения не проходят
  if (edges.length === 4 && Math.min(...edges) > 0.5) profile.edgeMin = clamp(Math.min(...edges) - 0.15, 0.6, 0.7);
  if (tiles.length >= 4 && percentile(tiles, 0.5) > 0.5) profile.purMin = clamp(percentile(tiles, 0.5) - 0.15, 0.55, 0.72);
  saveProf();
  return true;
}

/**
 * Начало для выбора слежением: короткая проверка лица (на экране настройки), потом обвести
 * глазами настоящие кнопки — по этому строится карта взгляда, — потом выбор цвета и игра.
 */
async function runFollowSetup(full = false) {
  const { dot, note } = calibScreen();
  smoother.reset();
  // карта взгляда — по точкам, как было, когда четверти выбирались хорошо:
  // сохранённая с прошлого раза — проверка по 2 точкам, иначе 9 точек (карта для головы не подходит)
  let mapped = !full && calibrator.ready && calibrator.mode === 'eyes';
  calibrator.mode = 'eyes';
  if (mapped) {
    note.textContent = 'Короткая проверка — посмотрите на 2 точки.';
    await sleep(1500);
    const recs = await recordPoints(QUICK_POINTS, dot, note);
    const errs = pointErrors(recs);
    sessionData.quickCheck = { errs };
    if (errs.length < 2 || percentile(errs, 0.5) > tolerablePx()) mapped = false;
    else {
      calibrator.addTuning(recs, 1.5);
      calibrator.setValidationErrors(errs);
      saveCalibration();
    }
  }
  if (!mapped) {
    note.textContent = 'Смотрите на точку.';
    await sleep(1200);
    const calib = await recordPoints(CALIB_POINTS, dot, note);
    try {
      calibrator.setCalibration(calib);
      calibrator.setValidationErrors(pointErrors(await recordPoints(QUICK_POINTS, dot, note)));
      saveCalibration();
    } catch {
      return restAndRetry('Глаза было плохо видно'); // отдых и повтор той же настройки (только глаза, потом выбор цвета)
    }
  }
  smoother.reset();
  // потом обвести глазами настоящие кнопки: игра подбирает пороги и показывает, что видит слежение
  if (!(mapped && profile.edgeTuned && loadHeadRef() && !settings.mouse && !params.has('synthetic'))) {
    note.textContent = 'Теперь по очереди засветится рамка вокруг кнопок. Просто ведите глазами за светом.';
    await sleep(2500);
    note.textContent = '';
  }
  // карта проверена, пороги подобраны и место головы известно — обвод кнопок не нужен (экономит ~20 с);
  // иначе обвод: короткий из 4 блоков, если пороги уже есть, или полный из 8
  const skipTrace = mapped && !!profile.edgeTuned && !!loadHeadRef() && !settings.mouse && !params.has('synthetic');
  if (skipTrace) sessionData.followTrial = { skipped: true };
  else if (!(await followTrial(dot, note, false, mapped && !!profile.edgeTuned))) return restAndRetry();
  smoother.reset();
  if (!profile.sizeManual) {
    profile.size = chooseTileSize(calibrator.errorP80(), tilesGeometry(innerWidth, innerHeight, profile.side));
    saveProf();
  }
  // новая карта взгляда: пробный выбор тем же способом, что в игре (сохранённая уже проверена по 2 точкам)
  if (!mapped && profile.select === 'pursuit' && !settings.mouse && !(await trialPick())) return trialFailed();
  chooseColor(true);
}

/** Пробный выбор: одна из двух половин, взгляд у неё и слежение за её светом. Не больше 25 с. */
function trialPick(): Promise<boolean> {
  const side: 'left' | 'right' = Math.random() < 0.5 ? 'left' : 'right';
  const go: [string, string] = ['Сюда', 'следите за светом вокруг этой половины'];
  const no: [string, string] = ['—', 'не сюда'];
  return new Promise((resolve) => {
    let fin = false;
    const end = (ok: boolean) => { if (fin) return; fin = true; clearTimeout(timer); handler = null; resolve(ok); };
    const timer = setTimeout(() => end(false), 25000);
    pursuitHalves('<h2>Проверка: выберите половину «Сюда»</h2>', side === 'left' ? go : no, side === 'left' ? no : go, (p) => end(p === side), true);
    document.querySelector('.halves')?.classList.add('trial-pick');
    document.querySelectorAll('.half')[side === 'left' ? 0 : 1]?.classList.add('trial-target');
    sessionData.trialPick = { side };
  });
}

/** Пробный выбор не получился: короткая перенастройка по точкам или игра как есть. */
function trialFailed() {
  sessionData.trialPick = { ...(sessionData.trialPick as object), ok: false };
  pursuitHalves('<h2>Выбор пока не получается</h2><p>Настроим ещё раз по точкам? Это около минуты.</p>', ['Настроить', 'ещё раз по точкам'], ['Играть так', 'попробовать в игре'], (p) => {
    if (p === 'left') runFollowSetup(true);
    else chooseColor(true);
  }, true);
}

/** Слежение не распознаётся: отдых минуту и повтор настройки (помощник может повторить сразу). */
let failedSetups = 0;
function restAndRetry(title = 'Слежение пока не распознаётся') {
  failedSetups++;
  // со второй неудачи — выбор взглядом: играть так или отдых и ещё раз (без мыши из круга не выйти)
  if (failedSetups >= 2 && calibrator.ready && profile.select === 'pursuit') {
    let picked = false;
    pursuitHalves(`<b>${title}</b><br>Можно играть так — выбор подстроится в игре. Или отдохнуть минуту и настроить ещё раз.`, ['Играть так', 'выбор подстроится в игре'], ['Отдых и ещё раз', 'минута отдыха'], (p) => { picked = true; p === 'left' ? chooseColor(true) : void restScreen(title); }, true);
    // слежение так и не сработало — через полторы минуты отдых и повтор сами, без мыши
    const scr = app.firstElementChild;
    setTimeout(() => { if (!picked && scr?.isConnected) void restScreen(title); }, 90000);
    return;
  }
  return restScreen(title);
}
async function restScreen(title: string) {
  handler = null;
  cursorVisible = true;
  app.replaceChildren();
  const s = el('div', 'screen home light');
  s.append(el('h1', '', title));
  const p = el('p', 'big', 'Отдохните минуту: закройте глаза или посмотрите вдаль. Потом попробуем ещё раз.');
  const left = el('p', 'big digits', '60');
  const now = el('button', 'help', 'Повторить сейчас');
  s.append(p, left, now);
  // после двух неудач помощник может начать игру и так: пороги слежения подстраиваются во время игры
  let skip = false;
  if (failedSetups >= 2) {
    const anyway = el('button', 'help', 'Играть всё равно');
    anyway.onclick = () => { skip = true; go = true; };
    s.append(' ', anyway);
  }
  app.append(s);
  let go = false;
  now.onclick = () => { go = true; };
  for (let k = 60; k > 0 && !go; k--) {
    left.textContent = String(k);
    await sleep(1000);
  }
  if (skip) return chooseColor(true);
  runFollowSetup();
}

/** Главная кнопка «Старт» — одна большая цель на весь экран, выбирается взглядом. */
function startScreen() {
  cursorVisible = true;
  app.replaceChildren();
  const wrap = el('div', 'halves start-screen');
  const go = el('button', 'half primary start-btn');
  go.append(el('div', '', 'Старт'), el('small', '', 'Посмотрите сюда'));
  wrap.append(go);
  app.append(wrap);
  const gt = new GazeTargets();
  gt.sel.opts.dwellMs = Math.max(dwellMs(), 1500);
  gt.set(new Map([['start', go]]));
  const next = () => {
    handler = null;
    chooseColor(true);
  };
  go.onclick = next;
  handler = null;
  // взгляд ещё на последней цели настройки — первые 2 секунды выбор не засчитывается
  setTimeout(() => {
    if (handler === null && go.isConnected) handler = (s) => gt.step(s) && next();
  }, 2000);
}

/** Выбор «белые или чёрные», потом новая партия с отсчётом 3, 2, 1. */
/** Две половины экрана со светом по рамке; выбор слежением (или взглядом/мышью). Первые 2 с не засчитываются. */
function pursuitHalves(title: string, left: [string, string], right: [string, string], onPick: (side: 'left' | 'right') => void, near = false) {
  let done = false;
  const once = (side: 'left' | 'right') => { if (done) return; done = true; handler = null; onPick(side); };
  halvesScreen(title, left, right, once);
  let h = handler;
  handler = null;
  if (profile.select === 'pursuit') {
    // как везде в игре: свет медленно идёт по рамке половины, слежение выбирает её
    const halves = [...document.querySelectorAll<HTMLElement>('.half')];
    // near — пробный выбор: как «Подтвердить» в игре, взгляд должен быть у самой половины
    const pur = new PursuitSelector({ periodMs: CIRCLE_MS, windowMs: 3000, minScore: profile.purMin, holdMs: Math.max(profile.purHold, 800), nearPx: near ? nearTolerance() : 0 });
    (window as any).__purH = pur; // для проверок: скорость огоньков на половинах
    const dots = halves.map((e) => {
      const d = el('div', 'pdot');
      e.append(d);
      return d;
    });
    // фазы и стороны подобраны, чтобы движения света двух половин никогда не были похожи
    const r0 = halves.map((e) => e.getBoundingClientRect());
    const f0 = r0.map((r) => framePath(r, 16));
    const period = Math.max(...f0.map((f) => f.periodMs));
    const plan = arrangeFrames(r0.map((r, i) => ({ cx: r.left + r.width / 2, cy: r.top + r.height / 2, hw: f0[i].hw, hh: f0[i].hh })), period);
    const tgs = () =>
      halves.map((e, i) => {
        const r = e.getBoundingClientRect();
        return { id: i ? 'right' : 'left', cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: 0, shape: 'rect' as const, ...framePath(r, 16), periodMs: period, dir: plan[i].dir, phase: plan[i].phase, careful: near, near: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, rect: r };
      });
    const loop = () => {
      if (!halves[0].isConnected) return;
      const t = performance.now();
      tgs().forEach((tg, i) => {
        const d = pur.dot(tg, t);
        dots[i].style.transform = `translate(${d.x - tg.rect.left}px, ${d.y - tg.rect.top}px)${onVerticalEdge(tg, pur.angle(tg, t)) ? ' rotate(90deg)' : ''}`;
      });
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    h = (smp) => {
      pur.setTargets(tgs());
      const fire = pur.update(smp.t, smp.point);
      const b = pur.best;
      halves.forEach((e, i) => e.classList.toggle('following', !!b && b.id === (i ? 'right' : 'left') && b.score > 0.6));
      if (fire) {
        (sessionData.colorPicks ??= [] as unknown[]) && (sessionData.colorPicks as unknown[]).push({ title, fire, sc: Object.fromEntries(pur.scores) });
        halves[fire === 'left' ? 0 : 1].classList.add('picked');
        soundPick();
        handler = null;
        setTimeout(() => once(fire as 'left' | 'right'), 500);
      }
    };
  }
  // взгляд ещё на прошлой цели — первые 2 секунды выбор не засчитывается
  setTimeout(() => {
    if (handler === null && !done && document.querySelector('.halves')) handler = h;
  }, 2000);
}

function chooseColor(fresh = true) {
  // незаконченная партия: сначала «Продолжить» — сохранение не стирается без явного «Новая партия»
  const saved = fresh ? readSave() : '';
  if (saved) {
    let g: Chess | null = new Chess();
    try { g.loadPgn(saved); } catch { g = null; }
    if (g && g.history().length && !g.isGameOver()) {
      const col = profile.playing === 'b' ? 'чёрными' : 'белыми';
      const n = Math.ceil(g.history().length / 2);
      return pursuitHalves('<b>Есть незаконченная партия</b>', ['Продолжить', `вы играете ${col}, ход ${n}`], ['Новая партия', 'выбрать цвет заново'], (side) => {
        if (side === 'left') {
          keepOrReload(saved);
          countdown().then(showGame);
          return;
        }
        pursuitHalves('<b>Начать новую партию?</b>', ['Нет, продолжить', 'вернуться к партии'], ['Да, новая', 'эта партия закончится'], (ans) => {
          if (ans === 'left') {
            keepOrReload(saved);
            countdown().then(showGame);
            return;
          }
          chooseColor(false); // сохранение стирается только после подтверждения цвета
        }, true);
      }, true);
    }
  }
  const start = (c: 'w' | 'b') => {
    profile.color = profile.playing = c;
    saveGame('');
    tilesSession = null; // всегда новая партия за выбранный цвет
    saveProf();
    countdown().then(showGame);
  };
  const nameOf = (c: 'w' | 'b') => (c === 'w' ? 'белыми' : 'чёрными');
  // цвет как в прошлый раз — одним выбором; другой цвет — с подтверждением
  const last = profile.playing;
  const other = last === 'w' ? 'b' : 'w';
  const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  // первая партия — просто «Чем играете?»; дальше — цвет прошлой партии одним выбором
  const played = loadHistory().length > 0;
  const title = played ? `<b>Играете ${nameOf(last)}, как в прошлый раз?</b>` : '<b>Выберите цвет фигур</b>';
  pursuitHalves(title, [played ? `Да, ${nameOf(last)}` : cap(nameOf(last)), 'начать партию'], [played ? 'Другой цвет' : cap(nameOf(other)), `играть ${nameOf(other)}`], (side) => {
    if (side === 'left') return start(last);
    // подтверждение: случайный выбор не начинает партию не тем цветом
    pursuitHalves(`<b>Играть ${nameOf(other)}?</b>`, ['Подтвердить', `играть ${nameOf(other)}`], ['Назад', 'к выбору цвета'], (ans) => {
      if (ans === 'right') return chooseColor(false);
      start(other);
    }, true);
  }, true);
  // The two boardside choices have the same silhouette and different livery.
  // Decoration sits inside the button and does not add a selectable gaze target.
  app.querySelectorAll<HTMLElement>('.halves .half').forEach((half,i)=>{
    const icon=el('span','g-side-piece'); icon.setAttribute('aria-hidden','true');
    icon.innerHTML=pieceArt('k',i===0?last:other); half.prepend(icon);
  });

}

/** «Продолжить»: партия в памяти — та же, что в сохранении (или новее) — остаётся; иначе загружается из сохранения. */
function keepOrReload(saved: string) {
  const mine = tilesSession?.ctl.game.pgn() ?? '';
  const strip = (p: string) => p.replace(/\[[^\]]*\]\s*/g, '').trim();
  if (!tilesSession || !strip(mine).startsWith(strip(saved).replace(/\s*\*$/, '').replace(/\s*(1-0|0-1|1\/2-1\/2)$/, ''))) tilesSession = null;
}

/** Отсчёт перед партией: только крупные цифры 3, 2, 1. */
async function countdown() {
  handler = null;
  cursorVisible = false;
  app.replaceChildren();
  const n = el('div', 'countdown');
  app.append(n);
  for (const k of ['3', '2', '1']) {
    n.textContent = k;
    await sleep(1000);
  }
}

async function recordPoints(points: [number, number][], dot: HTMLElement, note: HTMLElement): Promise<PointRecording[]> {
  const recs: PointRecording[] = [];
  for (const [fx, fy] of points) {
    let rec: PointRecording | null = null;
    // одна точка — не больше двух попыток, без бесконечных повторов
    for (let attempt = 0; attempt < 2 && !rec; attempt++) {
      const x = fx * innerWidth, y = fy * innerHeight;
      dot.classList.remove('shrink');
      dot.style.left = `${x}px`;
      dot.style.top = `${y}px`;
      const what = calibrator.mode === 'head' ? 'наведите нос на точку' : 'смотрите на точку';
      note.textContent = attempt ? `Ещё раз: ${what}` : what[0].toUpperCase() + what.slice(1);
      await sleep(900);
      dot.classList.add('shrink');
      const { features, st } = await collect(1300, 3000, 12);
      calibLog.push({ x: Math.round(x), y: Math.round(y), ...st });
      if (features.length >= 4) rec = { x, y, features };
    }
    if (rec) recs.push(rec);
  }
  return recs;
}

/**
 * Автонастройка, шаг «голова»: точка слева и справа. Кто может — поворачивает голову, кто нет — только смотрит.
 * Возвращает размах поворота (синус угла) или null, если лица почти не было видно.
 */
async function headTest(dot: HTMLElement, note: HTMLElement): Promise<number | null> {
  const med: number[] = [];
  for (const fx of [0.1, 0.9]) {
    dot.classList.remove('shrink');
    dot.style.left = `${fx * innerWidth}px`;
    dot.style.top = `${innerHeight / 2}px`;
    note.textContent = 'Если удобно, поверните голову к точке. Если нет — просто посмотрите на неё.';
    await sleep(1600);
    dot.classList.add('shrink');
    const { features } = await collect(1500, 3000, 10);
    if (features.length < 4) return null;
    med.push(percentile(features.map((f) => f[9]), 0.5));
  }
  return Math.abs(med[0] - med[1]);
}

/** Словесные названия точек, у которых не набралось кадров: «слева вверху», «в центре»… */
function missedPoints(points: [number, number][], recs: PointRecording[]): string[] {
  const name = ([fx, fy]: [number, number]) => {
    const h = fx < 0.4 ? 'слева' : fx > 0.6 ? 'справа' : '';
    const v = fy < 0.4 ? 'вверху' : fy > 0.6 ? 'внизу' : '';
    return h || v ? [h, v].filter(Boolean).join(' ') : 'в центре';
  };
  return points
    .filter(([fx, fy]) => !recs.some((r) => Math.abs(r.x - fx * innerWidth) < 2 && Math.abs(r.y - fy * innerHeight) < 2))
    .map(name);
}

// ---------- сохранённая калибровка и быстрая подстройка ----------
const CALIB_KEY = 'chess-gaze-calibration';
/** где была голова при настройке — по нему подсказка «Верните голову» */
const HEADREF_KEY = 'chess-gaze-headref';
function loadHeadRef(): HeadRef | null {
  try { const r = JSON.parse(storage.get(HEADREF_KEY) ?? 'null'); return r && r.s > 0 ? r : null; } catch { return null; }
}

function saveCalibration() {
  if (!calibrator.ready || settings.mouse) return;
  storage.set(CALIB_KEY, JSON.stringify({ screen: { w: innerWidth, h: innerHeight }, savedAt: new Date().toISOString(), data: calibrator.serialize() }));
}

/** Загрузить прошлую калибровку, если она для того же способа управления и похожего окна. */
function loadCalibration(): boolean {
  try {
    const raw = storage.get(CALIB_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    // при слежении калибровка всегда «только глаза» — иначе сохранённая не подходила и точки шли каждый раз
    if (d.data?.mode !== (profile.select === 'pursuit' ? 'eyes' : inputMode())) return false;
    const sx = innerWidth / d.screen.w, sy = innerHeight / d.screen.h;
    // окно сильно изменилось (другой экран) — старые точки не годятся
    if (Math.abs(sx - 1) > 0.25 || Math.abs(sy - 1) > 0.25) return false;
    return calibrator.restore(d.data, sx, sy);
  } catch {
    return false;
  }
}

const PURSUIT_ADAPT = false;
/** скорость света вдоль краёв экрана, px/с — спокойное слежение */
const EDGE_SPEED = 115;
/** свет по рамке вокруг блока: одна скорость на всех блоках, px/с (не время круга — иначе на большом блоке летит) */
/** скорость огонька по рамке, px/с: быстрее 200 не бывает */
const frameSpeed = () => (profile.light === 'calm' ? 140 : MAX_LIGHT_SPEED);
/** рамка не длиннее этого: на большом блоке («Подтвердить») — вокруг надписи, чтобы в окне слежения были углы */
const CIRCLE_MS = 6000;
/** путь света по рамке блока r (inset — отступ от края) */
function framePath(r: DOMRect, inset: number) {
  // свет идёт по всей рамке блока, у самого края
  return framePathAt(r, inset, frameSpeed());
}
const QUICK_POINTS: [number, number][] = [[0.3, 0.35], [0.7, 0.65]];
const TUNE_POINTS: [number, number][] = [[0.5, 0.5], [0.1, 0.12], [0.9, 0.12], [0.9, 0.88], [0.1, 0.88]];


/** Можно ли ещё замедлить: при слежении — огонёк и время до выбора, иначе — время взгляда. */
function canSlower(): boolean {
  if (profile.select === 'pursuit') return profile.light !== 'calm' || (profile.holdManual ?? profile.purHold) < 1200;
  return profile.speed !== 'slow';
}

/**
 * «Подтвердить» и «Назад» выбираются, только если взгляд у самой кнопки.
 * Допуск — по точности карты этого игрока: точнее карта — уже допуск (от 140 до 350 px).
 */
function nearTolerance(): number {
  const e = calibrator.ready ? calibrator.errorP80() : NaN;
  return Number.isFinite(e) && e > 0 ? Math.round(Math.min(350, Math.max(140, 1.5 * e))) : 200;
}

/** Насколько можно ошибаться, чтобы текущие плитки всё ещё уверенно выбирались. */
function tolerablePx() {
  const b = tileBox(tilesGeometry(innerWidth, innerHeight, profile.side), profile.size);
  return Math.max(0.45 * Math.min(b.w, b.h), calibrator.errorP80() * 1.3);
}

function calibScreen() {
  cursorVisible = false;
  app.replaceChildren();
  const c = el('div', 'calib');
  const dot = el('div', 'calib-dot');
  const note = el('div', 'calib-note', '');
  c.append(dot, note);
  app.append(c);
  dot.style.left = `${innerWidth / 2}px`;
  dot.style.top = `${innerHeight / 2}px`;
  return { dot, note };
}

function pointErrors(recs: PointRecording[]) {
  return recs.map((r) => percentile(calibrator.measureError(r), 0.5)).filter((v) => Number.isFinite(v));
}

/**
 * Запуск с сохранённой калибровкой: 2 точки проверки (около 6 секунд).
 * Подходит — сразу в игру. Игрок сел иначе — подстройка по 5 точкам. Полная калибровка — только если и это не помогло.
 */
async function runQuickCheck() {
  const { dot, note } = calibScreen();
  smoother.reset();
  await sleep(500);
  note.textContent = 'Калибровка с прошлого раза. Короткая проверка — посмотрите на 2 точки.';
  await sleep(1500);
  const recs = await recordPoints(QUICK_POINTS, dot, note);
  const errs = pointErrors(recs);
  if (errs.length < 2) return runCalibration(); // глаз почти не было видно — без полной настройки не обойтись
  const med = percentile(errs, 0.5);
  sessionData.quickCheck = { errs };
  if (med <= tolerablePx()) {
    calibrator.addTuning(recs, 1.5);
    calibrator.setValidationErrors([...errs, ...pointErrors(recs)]);
    saveCalibration();
    note.textContent = 'Всё в порядке — продолжаем.';
    await sleep(1200);
    // один раз: настройка слежения на настоящих местах кнопок («Пауза», «Назад», четверти, плитки)
    if (profile.select === 'pursuit' && !profile.edgeTuned) await followTrial(dot, note);
    return showGame();
  }
  await runTune(dot, note, recs);
}

/**
 * Подстройка по 5 точкам: после сдвига головы, при новом запуске или когда во время игры выросла ошибка.
 * Партия при этом сохраняется. extra — уже записанные точки проверки, они тоже идут в подстройку.
 */
async function runTune(dot?: HTMLElement, note?: HTMLElement, extra: PointRecording[] = []) {
  if (!dot || !note) ({ dot, note } = calibScreen());
  note.textContent = 'Вы сидите немного иначе, чем в прошлый раз. Подстроим по 5 точкам — это меньше минуты.';
  await sleep(2200);
  const recs = await recordPoints(TUNE_POINTS, dot, note);
  if (recs.length < 3) return runCalibration();
  calibrator.addTuning([...recs, ...extra], 2);
  smoother.reset();
  note.textContent = 'Проверка: ещё 2 точки.';
  await sleep(1000);
  const check = await recordPoints(QUICK_POINTS, dot, note);
  const errs = pointErrors(check);
  if (errs.length) calibrator.setValidationErrors(errs);
  calibrator.addTuning(check, 2);
  saveCalibration();
  if (profile.select === 'pursuit') await followTrial(dot, note);
  const p80 = calibrator.errorP80();
  if (!profile.sizeManual) {
    profile.size = chooseTileSize(p80, tilesGeometry(innerWidth, innerHeight, profile.side));
    saveProf();
  }
  sessionData.tune = { errs };
  // если подстройка не помогла даже для самых крупных плиток — предложить полную калибровку, но не заставлять
  const box = tileBox(tilesGeometry(innerWidth, innerHeight, profile.side), 1);
  if (!errs.length || percentile(errs, 0.5) > 0.45 * Math.min(box.w, box.h)) {
    return pursuitHalves(
      '<b>Подстройка не помогла.</b><br>Можно играть так или пройти полную калибровку (около минуты).',
      ['Играть', 'как есть'],
      ['Полная калибровка', 'около минуты'],
      (side) => (side === 'left' ? showGame() : profile.select === 'pursuit' ? runFollowSetup(true) : runCalibration()),
      true,
    );
  }
  note.textContent = `Готово. Плитки: ${SIZE_LABEL[profile.size]}.`;
  await sleep(1200);
  showGame();
}

async function runCalibration() {
  cursorVisible = false;
  app.replaceChildren();
  const c = el('div', 'calib');
  const dot = el('div', 'calib-dot');
  const note = el('div', 'calib-note', 'Смотрите на точку');
  c.append(dot, note);
  app.append(c);
  dot.style.left = `${innerWidth / 2}px`;
  dot.style.top = `${innerHeight / 2}px`;
  await sleep(600);

  calibLog.length = 0;
  if (needHeadTest()) {
    const range = await headTest(dot, note);
    if (range !== null) {
      profile.headMoves = headCanMove(range);
      saveProf();
    }
    sessionData.headTest = { range, headMoves: profile.headMoves };
    dot.classList.remove('shrink');
    dot.style.left = `${innerWidth / 2}px`;
    dot.style.top = `${innerHeight / 2}px`;
    note.textContent =
      inputMode() === 'head'
        ? 'Голова поворачивается — будем управлять головой и глазами.'
        : 'Хорошо, будем выбирать только глазами.';
    await sleep(2200);
  }
  calibrator.mode = inputMode();
  sessionData.input = calibrator.mode;
  const before = stats.total;
  const calib = await recordPoints(CALIB_POINTS, dot, note);
  try {
    calibrator.setCalibration(calib);
  } catch {
    const sum = calibLog.reduce((a, r) => ({ ok: a.ok + r.ok, blink: a.blink + r.blink, noface: a.noface + r.noface }), { ok: 0, blink: 0, noface: 0 });
    const frames = stats.total - before;
    const reason =
      frames === 0
        ? 'Камера перестала присылать кадры.'
        : sum.noface > sum.ok + sum.blink
          ? 'Камера чаще всего не находила лицо.'
          : sum.blink > sum.ok
            ? 'Глаза чаще всего определялись как закрытые.'
            : `Записано точек: ${calib.length} из ${CALIB_POINTS.length}, а нужно не меньше ${MIN_POINTS} со всех сторон экрана.`;
    const missed = missedPoints(CALIB_POINTS, calib);
    (window as any).__calibLog = calibLog;
    console.info('[calibration failed]', { frames, sum, calibLog, fps: fps() });
    showMessage(
      `Калибровка не получилась. ${reason}`,
      showSetup,
      `Кадров: ${frames} · с глазами: ${sum.ok} · «закрытые глаза»: ${sum.blink} · без лица: ${sum.noface} · кадров в секунду: ${fps().toFixed(0)}. ` +
        `Точек записано: ${calib.length} из ${CALIB_POINTS.length}.` +
        (missed.length ? ` Камера не увидела глаза у точек: ${missed.join(', ')}.` : '') +
        ' Проверьте свет и что лицо целиком в кадре, и попробуем ещё раз.',
    );
    return;
  }
  smoother.reset();
  const valid = await recordPoints(VALID_POINTS, dot, note);
  const medians = valid.map((r) => percentile(calibrator.measureError(r), 0.5)).filter((v) => Number.isFinite(v));
  if (medians.length < 2) {
    // без проверки нельзя сказать, насколько точна карта: не выдумываем ошибку, а предлагаем повтор
    const missed = missedPoints(VALID_POINTS, valid);
    showMessage(
      `Проверка не получилась: измерено проверочных точек ${medians.length} из ${VALID_POINTS.length}.`,
      runCalibration,
      `Камера не увидела глаза у точек: ${missed.join(', ')}. Проверьте свет и попробуем ещё раз.`,
    );
    return;
  }
  calibrator.setValidationErrors(medians);
  // ошибка уже измерена на независимых точках — теперь и они идут в карту
  calibrator.addPoints(valid);
  saveCalibration();
  sessionData.calibration = calib;
  sessionData.validation = valid;
  sessionData.validationMedians = medians;
  sessionData.selection = calibrator.selection;
  if (profile.select === 'pursuit') await followTrial(dot, note);
  showResults(medians);
}

function showMessage(text: string, next: () => void, details = '') {
  app.replaceChildren();
  const s = el('div', 'screen');
  s.append(el('p', 'big', text));
  if (details) s.append(el('p', '', details));
  const b = el('button', 'help', 'Ещё раз');
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    next();
  };
  b.onclick = go;
  s.append(b);
  app.append(s);
  // без подробностей — сами возвращаемся; с подробностями даём время прочитать
  setTimeout(go, details ? 30000 : 6000);
}

// ---------- данные сессии для разбора ----------
const sessionData: Record<string, unknown> = {
  version: 2,
  userAgent: navigator.userAgent,
  errors: errorLog,
};
// как считает распознавание (видеокарта или процессор) и сколько мс на кадр
if (tracker instanceof Tracker) sessionData.detector = tracker.perf;
(window as any).__session = sessionData;
try {
  sessionData.pursuit = JSON.parse(storage.get('chess-gaze-pursuit-log') ?? 'null') ?? undefined;
} catch {
  /* испорченная запись */
}

/** Кнопка для помощника: сохраняет записи калибровки и проверки в файл, чтобы разобрать их отдельно. */
/** Кнопка «Скопировать данные для Claude»: без логина и сервера — данные копируются,
 *  игрок вставляет их в чат с Claude. Если буфер обмена недоступен, текст показывается для ручного копирования. */
function sendButton(): HTMLElement {
  const box = el('span');
  const b = el('button', 'help send', 'Скопировать данные для Claude');
  box.append(b);
  b.onclick = async (e) => {
    e.stopPropagation();
    const L = gameLayout();
    const text = await reportText({
      screen: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
      camera: tracker ? { w: tracker.video.videoWidth, h: tracker.video.videoHeight } : null,
      cell: L.cell,
      calibration: (sessionData.calibration as PointRecording[]) ?? [],
      validation: (sessionData.validation as PointRecording[]) ?? [],
      validationMedians: (sessionData.validationMedians as number[]) ?? [],
      selection: sessionData.selection ?? null,
      accuracy: sessionData.accuracy ?? null,
      calibLog: calibLog,
      pursuit: sessionData.pursuit ?? null,
      userAgent: navigator.userAgent,
    });
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = 'Скопировано — вставьте в чат с Claude (Cmd+V или Ctrl+V)';
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.readOnly = true;
      area.className = 'report-text';
      area.onclick = (ev) => ev.stopPropagation();
      box.append(area);
      area.focus();
      area.select();
      b.textContent = 'Скопируйте выделенный текст (Cmd+C) и вставьте в чат с Claude';
    }
  };
  return box;
}

function downloadButton(): HTMLElement {
  const b = el('button', 'help', 'Скачать данные калибровки');
  b.onclick = (e) => {
    e.stopPropagation();
    sessionData.screen = { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, layout: gameLayout() };
    sessionData.camera = tracker ? { w: tracker.video.videoWidth, h: tracker.video.videoHeight } : null;
    sessionData.savedAt = new Date().toISOString();
    const blob = new Blob([JSON.stringify(sessionData)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chess-gaze-calibration-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return b;
}

// ---------- экран выбора из двух половин ----------
function halvesScreen(summaryHtml: string, left: [string, string], right: [string, string], onPick: (side: 'left' | 'right') => void) {
  cursorVisible = true;
  app.replaceChildren();
  const wrap = el('div', 'halves');
  const a = el('button', 'half primary');
  a.append(el('div', '', left[0]), el('small', '', left[1]));
  const b = el('button', 'half');
  b.append(el('div', '', right[0]), el('small', '', right[1]));
  wrap.append(a, b);
  const sum = el('div', 'summary');
  sum.innerHTML = summaryHtml;
  app.append(wrap, sum);
  // кнопки данных для помощника — маленькие, в подписи сверху (не на пути света);
  // на узком экране их нет совсем: там они закрывали «Продолжить». Пробный выбор — без них
  if (!settings.mouse && !/Проверка/.test(summaryHtml)) {
    const row = el('div', 'helper-tools');
    row.append(sendButton(), ' ', downloadButton());
    sum.append(row);
  }
  const gt = new GazeTargets();
  gt.sel.opts.dwellMs = Math.max(dwellMs(), 1500);
  gt.sel.opts.snapPx = 60;
  gt.set(new Map([['left', a], ['right', b]]));
  // один выбор: двойной щелчок или взгляд сразу после щелчка не запускают действие дважды
  let picked = false;
  const pick = (side: 'left' | 'right') => {
    if (picked) return;
    picked = true;
    handler = null;
    onPick(side);
  };
  a.onclick = () => pick('left');
  b.onclick = () => pick('right');
  handler = (s) => {
    const f = gt.step(s);
    if (f) pick(f.id as 'left' | 'right');
  };
}

/**
 * Режим листания: когда ошибки не хватает даже для увеличенной четверти, фигуры и ходы
 * выбираются по очереди тремя широкими зонами «◀ / Выбрать / ▶». Нужен только взгляд влево-вправо.
 * Идея взята из режима «влево / вправо» прежнего проекта.
 */
function useScan(): boolean {
  if (settings.zoom === 'scan') return true;
  if (settings.zoom !== 'auto') return false;
  // клетка в увеличенной четверти — S/4; если ошибка больше её, увеличение не спасёт
  return calibrator.errorP80() > gameLayout().S / 4;
}

function modeText() {
  const p80 = calibrator.errorP80();
  const cell = gameLayout().cell;
  if (useScan()) return 'Выбор листанием: смотрите влево и вправо, чтобы перебрать фигуры, и в середину, чтобы выбрать.';
  return p80 < cell * 0.9 ? 'Прямой выбор клеток.' : 'Выбор в два шага: сначала четверть доски, потом клетка.';
}

function tilesModeText() {
  const how = inputMode() === 'head' ? 'голова + глаза' : 'только глаза';
  const own = profile.sizeManual ? ' (выбрано вами)' : '';
  return `Управление: ${how}. Плитки: ${SIZE_LABEL[profile.size]}${own}. Всё можно поменять на паузе.`;
}

function showResults(medians: number[]) {
  const med = calibrator.errorMedian();
  const p80 = calibrator.errorP80();
  // автонастройка: самые мелкие плитки, в которые взгляд ещё уверенно попадает
  // вердикт — только по измеренной ошибке, а размер плиток (его мог выбрать игрок сам) показывается отдельно
  const fit = chooseTileSize(p80, tilesGeometry(innerWidth, innerHeight, profile.side));
  if (settings.ui === 'tiles' && !profile.sizeManual) {
    profile.size = fit;
    saveProf();
  }
  const cells = errorInCells(med);
  const verdict = !medians.length
    ? 'Точность не измерена.'
    : settings.ui === 'tiles'
    ? fit === 6
      ? 'Хорошая точность.'
      : fit === 4
        ? 'Средняя точность — подойдут крупные плитки.'
        : 'Камера видит взгляд неточно — подойдут плитки по одной. Можно откалибровать ещё раз при лучшем свете.'
    : cells < 0.5 ? 'Отличная точность.' : cells < 1.2 ? 'Хорошая точность.' : cells < 2.5 ? 'Средняя точность, игра поможет увеличением.' : 'Точность низкая, лучше откалибровать ещё раз.';
  const html =
    `<b>${verdict}</b><br>Ошибка: медиана ${Math.round(med)} px (${cells.toFixed(2)} клетки), 80% — ${Math.round(p80)} px.` +
    `<br>${settings.ui === 'tiles' ? tilesModeText() : modeText()}<br><small>Проверено точек: ${medians.length} из ${VALID_POINTS.length}` +
    (calibrator.selection && Number.isFinite(calibrator.selection.lopoMedian)
      ? ` · оценка карты: ${Math.round(calibrator.selection.lopoMedian)} px (полная модель дала бы ${Math.round(calibrator.selection.lopoFull)} px)`
      : '') +
    `</small>`;
  console.info('[calibration]', { medians, med, p80, cell: gameLayout().cell });
  (window as any).__calibration = { medians, med, p80, cell: gameLayout().cell };
  const testing = settings.test === 'accuracy';
  pursuitHalves(
    html,
    testing ? ['Проверить точность', 'Посмотрите сюда'] : ['Играть', 'начать партию'],
    ['Калибровать ещё раз', 'около минуты'],
    (side) => (side === 'left' ? (testing ? runAccuracyTest() : showGame()) : runCalibration()),
    true,
  );
}

// ---------- доска ----------


function buildBoard(S: number, flip = false) {
  const board = el('div', 'board');
  board.setAttribute('role','group'); board.setAttribute('aria-label','Шахматная доска');
  board.style.width = board.style.height = `${S}px`;
  const squares = new Map<string, HTMLElement>();
  // flip — игрок за чёрных: их фигуры внизу
  for (let ri = 0; ri < 8; ri++) {
    for (let fi = 0; fi < 8; fi++) {
      const r = flip ? ri : 7 - ri, f = flip ? 7 - fi : fi;
      const name = FILES[f] + (r + 1);
      const sq = el('div', `sq ${(r + f) % 2 ? 'l' : 'd'}`);
      sq.id = `sq-${name}`;
      sq.dataset.sq = name;
      const bottom = flip ? r === 7 : r === 0, left = flip ? f === 7 : f === 0;
      if (bottom || left) sq.append(el('span', 'coord', bottom ? FILES[f] + (left ? String(r + 1) : '') : String(r + 1)));
      squares.set(name, sq);
      board.append(sq);
    }
  }
  return { board, squares };
}

function setPiece(sq: HTMLElement, piece: { type: string; color: string } | undefined, size: number) {
  const current = piece ? piece.color + piece.type : '';
  if (sq.dataset.man === current && sq.dataset.unit === String(size)) return;
  sq.dataset.man = current; sq.dataset.unit=String(size);
  const title=piece ? (piece.color==='w' ? 'белые' : 'чёрные') + ', ' + NAME[piece.type] : 'пусто';
  sq.setAttribute('aria-label', sq.dataset.sq + ', ' + title);
  let p = sq.querySelector<HTMLElement>('.piece');
  if (!piece) {
    p?.remove();
    return;
  }
  if (!p) {
    p = el('span', 'piece');
    sq.append(p);
  }
  p.className = `piece ${piece.color}`;
  p.innerHTML = pieceArt(piece.type as PieceSymbol, piece.color as Color);
  p.style.fontSize = `${Math.round(size * 0.78)}px`;
}

// Animate outside the measured squares so gaze hit areas and coordinate transforms stay fixed.
function glidePieces(viewport: HTMLElement, squares: Map<string,HTMLElement>, m: {from:string;to:string}, ply:number, ms:number) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const vr=viewport.getBoundingClientRect();
  const glide=(from:string,to:string)=>{
    const origin=squares.get(from), target=squares.get(to), man=target?.querySelector<HTMLElement>('.piece');
    if (!origin || !target || !man?.animate) return false;
    const a=origin.getBoundingClientRect(), b=target.getBoundingClientRect(), ghost=man.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost'); ghost.setAttribute('aria-hidden','true');
    Object.assign(ghost.style,{visibility:'',left:`${a.left-vr.left}px`,top:`${a.top-vr.top}px`,width:`${a.width}px`,height:`${a.height}px`});
    viewport.append(ghost); man.style.visibility='hidden'; man.dataset.anim=String(ply);
    const anim=ghost.animate([{transform:'translate(0,0)'},{transform:`translate(${b.left-a.left}px,${b.top-a.top}px)`}],{duration:ms,easing:'cubic-bezier(.3,0,.2,1)',fill:'forwards'});
    const done=()=>{ghost.remove(); if (man.dataset.anim===String(ply)) man.style.visibility='';};
    anim.finished.then(done,done); setTimeout(done,ms+400);
    return true;
  };
  if (!glide(m.from,m.to)) return false;
  if (squares.get(m.to)?.dataset.man?.endsWith('k') && m.from[0]==='e' && ['g','c'].includes(m.to[0]) && m.from[1]===m.to[1]) {
    const short=m.to[0]==='g'; glide((short?'h':'a')+m.to[1],(short?'f':'d')+m.to[1]);
  }
  return true;
}

// ---------- экран: игра ----------
const BTN_LABEL: Record<string, string> = {
  confirm: 'Подтвердить', change: 'Изменить', cancel: 'Отменить выбор', back: 'Назад ко всей доске',
  pause: 'Пауза', resume: 'Продолжить', new: 'Новая игра',
  'promo-q': 'Ферзь ♛︎', 'promo-r': 'Ладья ♜︎', 'promo-b': 'Слон ♝︎', 'promo-n': 'Конь ♞︎',
};
const BTN_CLASS: Record<string, string> = { confirm: 'primary', resume: 'primary', new: 'primary', pause: 'small', back: 'small', cancel: 'small' };

let bot: Worker | null = null;
/** ожидающие ответа запросы к потоку бота: если поток сломался, они завершаются сразу, а не по таймеру */
const botWaiting = new Set<(v: null, broken: boolean) => void>();
function getBot() {
  bot ??= new Worker(new URL('./game/bot.worker.ts', import.meta.url), { type: 'module' });
  return bot;
}

/**
 * Запрос к боту в отдельном потоке. Если поток не загрузился, упал или молчит дольше limitMs,
 * ответ — null (игра покажет «Повторить»), а поток создаётся заново при следующем запросе.
 */
function botRequest<T>(msg: Record<string, unknown>, pick: (d: any) => T, limitMs = 25000): Promise<T | null> {
  let w: Worker;
  try {
    w = getBot();
  } catch {
    bot = null;
    return Promise.resolve(null);
  }
  const id = Math.random();
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: T | null, broken = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      w.removeEventListener('message', on);
      w.removeEventListener('error', onErr);
      botWaiting.delete(fail);
      if (broken && bot === w) {
        w.terminate();
        bot = null;
        for (const f of [...botWaiting]) f(null, false); // остальные запросы к сломанному потоку — сразу «нет ответа»
      }
      resolve(v);
    };
    const fail = (v: null, broken: boolean) => finish(v, broken);
    botWaiting.add(fail);
    const on = (e: MessageEvent) => e.data?.id === id && finish(pick(e.data) ?? null);
    const onErr = () => finish(null, true);
    const timer = setTimeout(() => finish(null, true), limitMs);
    w.addEventListener('message', on);
    w.addEventListener('error', onErr);
    w.postMessage({ id, ...msg });
  });
}

function askBotMove(fen: string, timeMs?: number, pgn?: string): Promise<{ from: string; to: string; promotion?: string } | null> {
  // вся партия — чтобы бот знал о повторении позиции и не сводил выигранную партию вничью
  return botRequest({ fen, level: timeMs ? 2 : botLevel(), timeMs, pgn }, (d) => d.move);
}

function askTopMoves(fen: string, n = 3): Promise<{ from: string; to: string; promotion?: string }[] | null> {
  return botRequest({ kind: 'top', fen, n }, (d) => d.top, 8000);
}

function askAnalysis(fen: string, played: { from: string; to: string; promotion?: string }): Promise<Analysis | null> {
  return botRequest({ kind: 'analyse', fen, played }, (d) => d.analysis);
}

// ---------- экран: игра плитками ----------
interface TilesSession {
  ctl: GameController;
  flow: TileFlow;
  botLine: string;
  confirmLine: string;
  /** фокус клавиатуры, который надо вернуть после перестройки экрана */
  focusId?: string | null;
  /** итог законченной партии уже записан в историю */
  overRecorded?: boolean;
  botArrow: { from: string; to: string } | null;
  coachLine: string;
  wasOver: boolean;
  botBusy: boolean;
  /** ответ бота не пришёл: показывается плитка «Повторить» */
  botFailed: boolean;
  /** после какого хода (номер полухода) уже показано плавное движение фигуры */
  animPly: number;
  /** номер текущего экрана: старые обработчики после перерисовки не трогают новый экран */
  gen: number;
  /** когда доедет фигура последнего хода (ответ бота ждёт её) */
  animEnd?: number;
  render: (force?: boolean) => void;
}
let tilesSession: TilesSession | null = null;
let animAt = 0;
// время игры без перерыва и отметка, когда последний раз предлагали отдых, живут между перерисовками экрана
const play = {
  activeMs: 0,
  lastOffer: -Infinity,
  /** оценки ходов партии: номер полухода и оценка */
  grades: [] as { ply: number; g: Grade }[],
  /** номер партии: ответ разбора от прошлой партии не попадает в новую */
  gameNo: 0,
  /** разбор, который ещё считается: итог партии записывается после него */
  coachPending: null as Promise<void> | null,
};
const countGrades = (k: Grade) => play.grades.filter((x) => x.g === k).length;

/** Размер плиток → крупный режим (доска по четвертям). При смене режима выбор хода начинается заново. */
function syncBig(flow: TileFlow, ctl: GameController) {
  // следить за точкой можно не больше чем за 4 целями — тогда всегда крупные плитки
  const pursuit = profile.select === 'pursuit';
  flow.perPage = pursuit && profile.size === 6 ? 4 : profile.size;
  const big = profile.size !== 6 || pursuit;
  // команды — обычные плитки со светом по рамке (свет вдоль краёв экрана живым взглядом не срабатывал)
  flow.edges = false;
  flow.twoPer = pursuit;
  flow.gate = pursuit;
  if (flow.big === big) return;
  flow.big = big;
  if (ctl.phase === 'piece') flow.restart();
}

function showTilesGame() {
  // партия и шаг выбора переживают перерисовку экрана (смена размера окна, перекалибровку):
  // пауза не снимается сама, выбранная фигура не теряется
  if (!tilesSession) {
    const c = new GameController({ needsZoom: () => false, save: saveGame }, readSave() || undefined, profile.playing);
    tilesSession = {
      ctl: c,
      flow: new TileFlow(c),
      botLine: '',
      confirmLine: '',
      botArrow: c.lastMove && c.game.turn() === c.player ? c.lastMove : null,
      coachLine: '',
      wasOver: c.phase === 'over',
      botBusy: false,
      botFailed: false,
      animPly: c.game.history().length,
      gen: 0,
      render: () => {},
    };
  }
  const T = tilesSession;
  const gen = ++T.gen;
  const { ctl, flow } = T;
  syncBig(flow, ctl);
  (window as any).__game = ctl;
  (window as any).__flow = flow;
  cursorVisible = true;
  app.replaceChildren();
  // крупный режим: пока выбирают четверть, доска большая; когда выбирают плитками — доска меньше, плитки крупнее
  // одна раскладка на все шаги после четвертей: маленькая доска всегда вверху слева, «Назад» — всегда большой блок
  // под ней, варианты справа. Доска не прыгает между шагами, «Назад» всегда на одном месте.
  // Пока бот думает — большая доска, как на следующем шаге: экран перестраивается один раз, при подтверждении
  const bigBoardNow = () => flow.big && (flow.pickingSector || ctl.phase === 'bot');
  const halvingNow = () => flow.big && !bigBoardNow() && innerWidth > innerHeight && flow.tiles().options.some((t) => t.id === 'back');
  const bigBoard = bigBoardNow();
  const halving = halvingNow();
  const layoutKey = `${flow.big}|${bigBoard}|${ctl.player}|${halving}`;
  const flip = ctl.player === 'b';
  // при слежении команды — свет вдоль краёв экрана: «Ещё» сверху, «Пауза» слева, «Подтвердить» справа, «Назад» снизу
  const EDGE = 0; // полос вдоль краёв экрана больше нет
  const G = tilesGeometry(innerWidth - 2 * EDGE, innerHeight - 2 * EDGE, profile.side, bigBoard ? 0.55 : halving ? 0.34 : 0.44);
  G.boardY += EDGE;
  G.sideY += EDGE;
  G.boardX += EDGE;
  G.sideX += EDGE;
  // при делении пополам «Назад» — большой блок под доской, справа только 2 плитки выбора
  const BACK_H = Math.min(200, Math.floor(innerHeight * 0.28));
  if (halving) {
    G.S = Math.floor(Math.min(G.S, innerHeight - 48 - BACK_H) / 8) * 8;
    G.boardY = 16;
  }
  const S = G.S;
  const backZone = el('div', 'back-zone');
  backZone.hidden = !halving;
  Object.assign(backZone.style, { left: `${G.boardX}px`, top: `${G.boardY + S + 16}px`, width: `${S}px`, height: `${innerHeight - G.boardY - S - 32}px` });
  const root = el('div', 'game');
  const viewport = el('div', 'viewport');
  Object.assign(viewport.style, { left: `${G.boardX}px`, top: `${G.boardY}px`, width: `${S}px`, height: `${S}px` });
  const { board, squares } = buildBoard(S, flip);
  const svgNS = 'http://www.w3.org/2000/svg';
  const arrow = document.createElementNS(svgNS, 'svg');
  arrow.setAttribute('class', 'arrow');
  arrow.setAttribute('viewBox', '0 0 8 8');
  const thinking = el('div', 'thinking-badge', 'Думаете — плитки ждут');
  viewport.append(board, arrow, thinking);
  const side = el('div', 'tiles-side');
  Object.assign(side.style, { left: `${G.sideX}px`, top: `${G.sideY}px`, width: `${G.sideW}px`, height: `${G.sideH}px` });
  const status = el('div', 'tiles-status');
  const grid = el('div', 'tiles-grid');
  const navRow = el('div', 'tiles-nav');
  side.append(status, grid, navRow);
  // голова ушла от места настройки: выбор на паузе, крупно — куда вернуться; в углу — маленькая рамка с лицом
  const headRef = profile.select === 'pursuit' ? loadHeadRef() : null;
  const headWarn = el('div', 'head-warn');
  headWarn.hidden = true;
  const headMini = el('div', 'head-mini');
  const headDot = el('div', 'head-dot');
  headMini.append(el('div', 'head-box'), headDot);
  headMini.hidden = !headRef;
  let headBadSince: number | null = null;
  let headOkSince: number | null = null;
  let headBad = false;
  const banner = el('div', 'banner', '');
  banner.hidden = true;
  const EDGE_TEXT: Record<string, string> = {
    more: 'Ещё варианты — следите за светом вдоль верхнего края',
    pause: 'Пауза — свет вдоль левого края',
    confirm: 'Подтвердить ход — свет вдоль правого края',
    back: 'Назад — следите за светом вдоль нижнего края',
  };
  const EDGE_DONE: Record<string, string> = { more: '✓ Ещё', pause: '✓ Пауза', back: '✓ Назад', confirm: '✓ Подтверждено' };
  const edgeEl = (id: string, cls: string) => {
    const e = el('div', `edge ${cls}`);
    e.id = `edge-${id}`;
    e.append(el('div', 'edge-label', EDGE_TEXT[id]));
    e.hidden = true;
    return e;
  };
  const edgeTop = edgeEl('more', 'edge-top');
  const edgeLeft = edgeEl('pause', 'edge-left');
  const edgeBottom = edgeEl('back', 'edge-bottom');
  const edgeRight = edgeEl('confirm', 'edge-right');
  // после выбора командой с края — крупное «✓ …» на секунду, чтобы было видно: сработало
  const flash = el('div', 'edge-flash');
  flash.hidden = true;
  let flashTimer = 0;
  const showFlash = (id: string) => {
    if (!EDGE_DONE[id]) return;
    flash.textContent = EDGE_DONE[id];
    flash.hidden = false;
    clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => (flash.hidden = true), 1200);
  };
  root.append(viewport, side, backZone, banner, headWarn, headMini, edgeTop, edgeLeft, edgeRight, edgeBottom, flash);
  app.append(root);

  const gt = new GazeTargets();
  gt.sel.opts.snapPx = 40;
  gt.sel.opts.switchMs = 250;
  // спокойный темп: после каждого шага пауза, повторный выбор только после перевода взгляда,
  // при потере глаз всё сбрасывается и после возвращения нужна секунда
  gt.sel.opts.refractoryMs = 1500;
  gt.sel.opts.rearm = true;
  gt.sel.opts.settleMs = 1000;
  const pursuitOn = profile.select === 'pursuit';
  // в режиме «следить за точкой» удержание взгляда ничего не выбирает (только «думаю» и потеря глаз)
  const setDwell = () => (gt.sel.opts.dwellMs = pursuitOn ? 1e9 : dwellMs());
  setDwell();
  // спокойный темп: полоска света обходит рамку плитки за 4 с
  // одна спокойная скорость: свет по рамке блока 200 px/с, у краёв экрана свет идёт ~115 px/с во всю ширину
  const pur = new PursuitSelector({ periodMs: CIRCLE_MS, windowMs: 3000, minScore: profile.purMin, holdMs: profile.holdManual ?? profile.purHold, edgeMin: profile.edgeMin, edgeFlat: profile.edgeFlat, nearPx: nearTolerance() });
  // подстройка строгости: ошибочный выбор (сразу «Назад») — строже; долго не выходит выбрать — мягче
  let lastPick: { id: string; t: number } | null = null;
  let struggleSince = performance.now();
  let struggleMax = 0;
  function strictness(d: 1 | -1, why: string) {
    profile.purMin = Math.min(0.72, Math.max(0.55, Math.round((profile.purMin + d * 0.03) * 100) / 100));
    profile.purHold = Math.min(900, Math.max(400, profile.purHold + d * (d > 0 ? 100 : 50)));
    pur.opts.minScore = profile.purMin;
    pur.opts.holdMs = profile.holdManual ?? profile.purHold; // время, выбранное игроком, не меняется само
    saveProf();
    const log = ((sessionData.pursuit as unknown[]) ??= []);
    log.push({ t: Math.round(performance.now()), adjust: why, min: profile.purMin, hold: profile.purHold });
  }
  /** цели со светящейся полоской на рамке: элемент, полоска, фаза и направление */
  let purEls: { id: string; el: HTMLElement; dot: HTMLElement; phase: number; dir: number; edge: boolean; periodMs?: number }[] = [];
  let lastPurLog = 0;
  let lastLogSave = 0;
  let purPending = false;
  let lastIdsKey = '';
  (window as any).__pur = pur;
  /** признаки глаз за последние 2 с — для подстройки калибровки по уверенному слежению */
  let featBuf: { t: number; f: number[] }[] = [];
  // «Подтвердить» — самое долгое удержание: ход делается только по твёрдому решению
  gt.scales.set('confirm', 1.5);
  // «думаю»: пока взгляд на доске, плитки ничего не выбирают
  // (в крупном режиме при выборе четверти сама доска — цель, тогда «думать» на ней нельзя)
  const vr = viewport.getBoundingClientRect();
  gt.sel.setIdle(flow.big && flow.pickingSector ? [] : [{ x: vr.left + 20, y: vr.top + 20, w: vr.width - 40, h: vr.height - 40 }]);
  let tileById = new Map<string, Tile>();
  let pending: { id: string; x: number; y: number; features: number[][] }[] = [];
  let lastFocus: string | null = null;
  /** клетки вариантов, показанных по взгляду на доску, — отмечаются на доске */
  let nearSquares = new Set<string>();
  /** с какого момента игрок смотрит на доску и куда (в клетках) — для показа вариантов рядом */
  let thinkSince: number | null = null;
  let thinkPt: { x: number; y: number } | null = null;
  /** что сделали чёрные — словами и стрелкой, пока игрок не начал выбирать */

  function labels() {
    flow.labels = {
      speed: profile.select === 'pursuit' ? (profile.light === 'calm' ? 'спокойно' : 'обычно') : settings.dwellMs ? `${settings.dwellMs} мс` : speed().label,
      hold: profile.holdManual ? `${(profile.holdManual / 1000).toFixed(1).replace('.', ',')} с` : 'само подстраивается',
      level: LEVEL_LABEL[botLevel()],
      hints: HINTS_LABEL[profile.hints],
      size: SIZE_LABEL[profile.size],
      threats: profile.threats ? 'показывать' : 'не показывать',
      blink: profile.blink ? 'выбирает' : 'выключено',
      side: profile.side === 'right' ? 'справа' : 'слева',
      select: profile.select === 'pursuit' ? 'следить за точкой' : 'держать взгляд',
      color: (profile.color === 'w' ? 'белых' : 'чёрных') + (profile.color !== ctl.player ? ' (со следующей партии)' : ''),
      sound: profile.sound === 'on' ? 'щелчки включены' : 'выключен',
    };
    // звёздочка-совет — только если игрок сам выбрал «★ совет» в подсказках; иначе думает сам
    flow.showStar = profile.hints === 'star';
  }
  labels();

  const sqCenter = (sq: string) => {
    const x = FILES.indexOf(sq[0]) + 0.5, y = 8 - Number(sq[1]) + 0.5;
    return flip ? [8 - x, 8 - y] : [x, y];
  };
  /** Стрелка хода: от края исходной клетки к краю конечной, с треугольным концом — фигуру не закрывает. */
  function drawArrow(a: { from: string; to: string } | undefined, cls = '') {
    arrow.replaceChildren();
    if (!a) return;
    const [ax, ay] = sqCenter(a.from), [bx, by] = sqCenter(a.to);
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    const x1 = ax + ux * 0.28, y1 = ay + uy * 0.28; // начало — у края исходной клетки
    const tipX = bx - ux * 0.18, tipY = by - uy * 0.18; // остриё не доходит до центра конечной
    const baseX = tipX - ux * 0.36, baseY = tipY - uy * 0.36;
    const px = -uy * 0.22, py = ux * 0.22;
    const mk = (tag: string, attrs: Record<string, string | number>, c: string) => {
      const e = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      e.setAttribute('class', `${c} ${cls}`);
      return e;
    };
    const line = { x1, y1, x2: baseX, y2: baseY };
    const tri = { points: `${tipX},${tipY} ${baseX + px},${baseY + py} ${baseX - px},${baseY - py}` };
    arrow.append(mk('line', line, 'arrow-case'), mk('line', line, 'arrow-line'), mk('polygon', tri, 'arrow-head'));
  }

  const threats = () => (profile.threats && ctl.phase === 'piece' ? threatsTo(ctl.game, ctl.player) : []);
  const opp = ctl.player === 'w' ? 'Чёрные' : 'Белые';

  /** Подсветка на доске: что выбрано, на что смотрит игрок, что под боем. */
  function highlight(focus: Tile | null) {
    const g = ctl.game;
    const kingSq = g.inCheck() ? g.findPiece({ type: 'k', color: g.turn() })[0] : null;
    const show = new Set(focus?.squares ?? []);
    const chosen = new Set<string>([flow.from ?? '', ctl.selected ?? '', ctl.dest ?? ''].filter(Boolean));
    const danger = new Set(threats().map((t) => t.square));
    // деление пополам: клетки первой группы синие, второй — оранжевые
    const grp = flow.groups.map((x) => new Set(x.squares));
    for (const [name, sq] of squares) {
      setPiece(sq, g.get(name as any), S / 8);
      sq.classList.toggle('grp0', !!grp[0]?.has(name));
      sq.classList.toggle('grp1', !!grp[1]?.has(name));
      sq.classList.toggle('sel', chosen.has(name));
      sq.classList.toggle('peek', show.has(name));
      sq.classList.toggle('last', !!ctl.lastMove && (ctl.lastMove.from === name || ctl.lastMove.to === name));
      sq.classList.toggle('check', name === kingSq);
      sq.classList.toggle('threat', danger.has(name));
      sq.classList.toggle('near', nearSquares.has(name));
    }
    animateLastMove();
    const confirmArrow = ctl.phase === 'confirm' && ctl.selected && ctl.dest ? { from: ctl.selected, to: ctl.dest } : undefined;
    const untouched = ctl.phase === 'piece' && flow.step === 'type' && !flow.from;
    if (focus?.arrow) drawArrow(focus.arrow);
    else if (confirmArrow) drawArrow(confirmArrow);
    else drawArrow(untouched && T.botArrow ? T.botArrow : undefined, 'bot');
  }

  /** Сделанный ход (свой или соперника): фигура плавно, медленно едет с клетки на клетку. */
  let animatedHere = false;
  function animateLastMove() {
    const ply = ctl.game.history().length;
    // экран мог перестроиться сразу после хода (доска стала больше) — тогда ход показывается заново на новом экране
    const fresh = ply === T.animPly && performance.now() - animAt < 600 && !animatedHere;
    if (ply === T.animPly && !fresh) return;
    T.animPly = ply;
    if (!fresh) animAt = performance.now();
    animatedHere = true;
    const m = ctl.lastMove;
    if (!m) return;
    const duration=profile.light==='calm'?550:350;
    if (glidePieces(viewport,squares,m,ply,duration)) T.animEnd=performance.now()+duration;

  }


  function tileEl(t: Tile, cls: string) {
    // настоящая кнопка: помощник или игрок с переключателем выбирает её клавишами Tab и Enter/пробел
    const e = el('button', `tile ${cls} ${t.primary ? 'primary' : ''} ${t.wide ? 'wide' : ''} ${t.group !== undefined ? `${t.id.startsWith('grp:') ? 'grp' : 'mark'} grp${t.group}` : ''}`);
    e.type = 'button';
    e.id = `tile-${t.id.replace(':', '-')}`;
    if (t.glyph) { const icon=el('div','tile-glyph'); icon.innerHTML=pieceArt(t.glyph as PieceSymbol,ctl.player); e.append(icon); }
    e.append(el('div', 'tile-label', t.label));
    if (t.sub) e.append(el('div', 'tile-sub', t.sub));
    // слежение: полоска набора и слово «Выбираю…» — не только цвет рамки
    if (pursuitOn) e.append(el('div', 'tile-progress'), el('div', 'tile-choosing', 'Выбираю…'));
    if (t.star) {
      e.classList.add('star');
      e.append(el('div', 'tile-star', '★ совет'));
    }
    e.onclick = () => onActivate(t.id, null);
    return e;
  }

  function stepTexts(): { step: string; help: string } {
    const pieceName = (sq: string | null) => (sq ? `${NAME[ctl.game.get(sq as any)?.type ?? 'p']} ${sq}` : '');
    const sec = (dwellMs() / 1000).toFixed(1).replace('.', ',');
    let help = `Смотрите на плитку ${sec} с, пока не заполнится кольцо. На доску можно смотреть сколько угодно — там ничего не выбирается.`;
    if (profile.blink) help += ' Или моргните медленно, на секунду, чтобы выбрать выделенную плитку.';
    let step = '';
    const ph = ctl.phase;
    if (ph === 'piece' && flow.showingLikely) {
      step = 'Выберите четверть доски с фигурой — или сразу лучший ход справа.';
      help = 'Справа — ходы, которые советует игра: выбрали — останется только подтвердить.' + (ctl.game.history().length >= 2 ? ' «Вернуть ход» — отменить свой ход и ответ чёрных.' : '');
    } else if (ph === 'piece' && flow.big && flow.pickingSector) {
      const halfZones = (flow.sectors()[0]?.q ?? 0) >= 10;
      step = flow.step === 'move' ? `В какую часть доски пойдёт ${pieceName(flow.from).toLowerCase()}?` : halfZones ? 'Где фигура: в левой или в правой половине доски?' : profile.select === 'pursuit' ? 'В какой четверти доски фигура?' : 'Посмотрите на четверть доски, где фигура.';
      help = `Держите взгляд на четверти ${sec} с, пока не заполнится кольцо. Потом покажутся крупные плитки${flow.step === 'move' ? ' с клетками' : ' с фигурами'}.`;
      if (flow.step === 'move') help += ' «Назад» — выбрать другую фигуру.';
    } else if (ph === 'piece') {
      if (flow.step === 'type' && flow.lookAt) {
        step = 'Фигуры рядом с местом, куда вы смотрели. Выберите одну справа.';
        help = '«Все фигуры» — полный список. Посмотрите на другую часть доски — покажутся фигуры там. ' + help;
      } else if (flow.step === 'type') {
        step = 'Какой фигурой ходить?';
        help = 'Или задержите взгляд на части доски — справа появятся ваши фигуры рядом с этим местом. ' + help;
      }
      else if (flow.step === 'piece') {
        const fem = flow.type === 'p' || flow.type === 'r';
        step = flow.type ? `${fem ? 'Какая' : 'Какой'} ${NAME[flow.type].toLowerCase()}? ${fem ? 'Она' : 'Он'} подсветится на доске.` : 'Какой ход?';
      }
      else step = `Куда пойдёт ${pieceName(flow.from).toLowerCase()}?`;
      if (flow.groups.length === 2) step = flow.step === 'move' ? `Куда пойдёт ${pieceName(flow.from).toLowerCase()}: синие или оранжевые клетки?` : 'Какая фигура: синие или оранжевые?';
      if (flow.suggest && flow.showStar && flow.step === 'type') help = 'Плитка со звёздочкой — совет. Можно выбрать любую другую. ' + help;
    } else if (ph === 'promo') step = 'Во что превратить пешку?';
    else if (ph === 'confirm') {
      const from = ctl.selected!, to = ctl.dest!;
      const who = NAME[ctl.game.get(from as any)?.type ?? 'p'];
      step = profile.select === 'pursuit' ? 'Сделать этот ход?' : `Ход: ${pieceName(from).toLowerCase()} → ${to}?`;
      T.confirmLine = `${who} с ${from} на ${to}${ctl.promotion ? `, станет: ${NAME[ctl.promotion].toLowerCase()}` : ''}`;
      help = profile.select === 'pursuit' ? 'Стрелка на доске показывает ход. Следите за светом вокруг «Подтвердить». Передумали — «Назад».' : 'Посмотрите на зелёную «Подтвердить» и держите взгляд чуть дольше обычного. «Назад» — выбрать другую клетку.';
    } else if (ph === 'bot') {
      step = T.botFailed ? `${opp} не ответили — сбой программы.` : `${opp} думают…`;
      help = T.botFailed ? `Ваш ход сохранён. Посмотрите на «Повторить», и ${opp.toLowerCase()} походят.` : 'Подождите несколько секунд.';
    } else if (ph === 'paused') {
      if (flow.menu === 'break') {
        const r = flow.breakOffer?.reason;
        step =
          r === 'tired'
            ? 'Похоже, глаза устали. Отдохнём?'
            : r === 'errors'
              ? 'Камера стала хуже видеть взгляд.'
              : `Вы играете ${profile.breakMin} минут. Время отдохнуть.`;
        help =
          r === 'errors'
            ? 'Можно сделать плитки крупнее или подстроить взгляд по 5 точкам. Это не ваша ошибка: так бывает, если сменился свет или посадка.'
            : 'Закройте глаза на 20 секунд или посмотрите вдаль — через 20 секунд прозвучит сигнал. Партия подождёт.';
      } else if (flow.menu === 'confirm-new') {
        step = 'Начать новую партию?';
        help = 'Текущая партия закончится. «Нет» — вернуться в паузу.';
      } else {
        step = 'Пауза. Настройки';
        help = 'Каждая плитка меняет настройку по кругу. «Продолжить» — вернуться к партии.';
      }
    } else if (ph === 'over') {
      const h = summary(loadHistory());
      step = ctl.message;
      const review = play.grades.length
        ? ` За партию: хороших ходов ${countGrades('good')}, неточностей ${countGrades('inaccurate')}, ошибок ${countGrades('mistake')}.`
        : '';
      void h; // партии, победы и ничьи — крупными цифрами под подсказкой
      help = review.trim();
      if (flow.offerLevelUp) help += ' Три победы подряд — можно попробовать бота сильнее.';
    } else step = ctl.message;
    if (profile.select === 'pursuit' && (ph === 'piece' || ph === 'confirm' || ph === 'paused' || ph === 'over' || ph === 'promo' || ph === 'bot')) {
      // выбор слежением: одна понятная фраза вместо «держите взгляд»
      const before = help;
      const what = ph === 'confirm' ? `Чтобы сделать ход — следите за светом вокруг «Подтвердить»${profile.blink ? ' или закройте глаза на секунду' : ''}.` : '';
      // длинное объяснение — только в первых ходах, потом коротко
      const firstMoves = ctl.game.history().length < 6;
      help = ph === 'confirm' ? T.confirmLine : firstMoves ? `Следите глазами за огоньком, который медленно идёт по рамке вокруг нужного блока, — она станет светло-зелёной, а при выборе тёмно-зелёной. ${what}` : `Следите за огоньком вокруг нужного блока. ${what}`;
      if (ph === 'bot' && !T.botFailed) help = 'Подождите несколько секунд.';
      if (ph === 'piece' && flow.showingLikely) help = before + ' ' + help.split('. ')[0] + '.';
      // итог партии остаётся на экране: сводка и короткая подсказка про свет
      if (ph === 'over') help = `${before} Следите за огоньком вокруг нужного блока.`.trim();
    }
    if (flow.awaitGo) {
      step = 'Ваш ход. Думайте сколько нужно.';
      help = 'Пока вы смотрите на доску, ничего не выбирается. Готовы — следите за светом вокруг «Ходить».';
    }
    if (ph === 'piece' && ctl.game.inCheck()) step = `Шах! ${step}`;
    return { step, help };
  }

  /** Цели для «следить за точкой» и положение точек в момент t. */
  function purTargets() {
    return purEls.map((p) => {
      const r = p.el.getBoundingClientRect();
      // путь — по рамке плитки, чуть внутри края
      if (p.edge) {
        // туда-обратно во всю ширину края, медленно (EDGE_SPEED); «Пауза» и «Назад» — в противоположные стороны
        if (p.id === 'pause' || p.id === 'confirm') return { id: p.id, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: 0, shape: 'vline' as const, hw: 0, hh: r.height / 2 - 70, dir: 1, phase: p.phase, strict: true, periodMs: (4 * (r.height / 2 - 70) * 1000) / EDGE_SPEED, rect: r, p };
        return { id: p.id, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: 0, shape: 'hline' as const, hw: r.width / 2 - 150, hh: 0, dir: 1, phase: p.phase, strict: true, periodMs: (4 * (r.width / 2 - 150) * 1000) / EDGE_SPEED, rect: r, p };
      }
      // маленький медленный круг в центре цели: одинаковый размер и скорость во всех плитках
      return { id: p.id, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: 0, shape: 'rect' as const, ...framePath(r, p.el.classList.contains('sector') ? 16 : 9), ...(p.periodMs ? { periodMs: p.periodMs } : {}), dir: p.dir, phase: p.phase, careful: CAREFUL_IDS.has(p.id), near: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, rect: r, p };
    });
  }
  (window as any).__purTg = () => purTargets().map((tg) => { const d = pur.dot(tg, performance.now()); const b = tg.p.dot.getBoundingClientRect(); return [tg.id, Math.round(d.x), Math.round(d.y), Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2), tg.p.dot.isConnected]; });
  function placeDots(t: number) {
    for (const tg of purTargets()) {
      const d = pur.dot(tg, t);
      const vert = tg.shape === 'vline' || (tg.shape === 'rect' && onVerticalEdge(tg, pur.angle(tg, t)));
      tg.p.dot.style.transform = `translate(${d.x - tg.rect.left}px, ${d.y - tg.rect.top}px)${vert ? ' rotate(90deg)' : ''}`;
    }
  }
  if (pursuitOn) {
    const loop = () => {
      if (gen !== T.gen || !root.isConnected) return;
      placeDots(performance.now());
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  function render(force = true) {
    if (gen !== T.gen) return; // поздний ответ бота или разбора — этот экран уже закрыт
    labels();
    syncBig(flow, ctl);
    // если игрок выбирает с клавиатуры, фокус после перерисовки остаётся на плитках
    const kbd = (document.activeElement instanceof HTMLElement && (document.activeElement.classList.contains('tile') || document.activeElement.classList.contains('sector')) ? document.activeElement.id : null) ?? T.focusId ?? null;
    T.focusId = null;
    // доска должна стать больше или меньше — перестраиваем экран (партия и шаг сохраняются)
    flow.tiles();
    if (`${flow.big}|${bigBoardNow()}|${ctl.player}|${halvingNow()}` !== layoutKey) {
      handler = null;
      T.focusId = kbd; // вернуть фокус на новом экране
      return showTilesGame();
    }
    const { options, nav } = flow.tiles();
    grid.replaceChildren();
    navRow.replaceChildren();
    tileById = new Map();
    const map = new Map<string, HTMLElement>();
    backZone.replaceChildren();
    for (const t of options) {
      const e = tileEl(t, 'opt');
      if (halving && t.id === 'back') backZone.append(e);
      else grid.append(e);
      map.set(t.id, e);
      tileById.set(t.id, t);
    }
    for (const t of nav) {
      const e = tileEl(t, 'nav');
      navRow.append(e);
      map.set(t.id, e);
      tileById.set(t.id, t);
    }
    // крупный режим: четверти доски — большие цели прямо на доске
    viewport.querySelectorAll('.sector').forEach((e) => e.remove());
    if (flow.big && !flow.awaitGo) {
      const moving = flow.step === 'move';
      for (const { q, squares: sqs } of flow.sectors()) {
        const n = sqs.length;
        const plural = (k: number, one: string, few: string, many: string) => (k % 10 === 1 && k % 100 !== 11 ? one : k % 10 >= 2 && k % 10 <= 4 && (k % 100 < 12 || k % 100 > 14) ? few : many);
        // все свои фигуры в четверти; если ходить могут не все — сколько могут
        const own = moving ? n : (q >= 10 ? [q - 10, q - 8].flatMap(squaresOfQuadrant) : squaresOfQuadrant(q)).filter((x) => { const pc = ctl.game.get(x as any); return pc && pc.color === ctl.game.turn(); }).length;
        const word = moving ? plural(n, 'ход', 'хода', 'ходов') : plural(own, 'фигура', 'фигуры', 'фигур') + (own > n ? `, ходят ${n}` : '');
        // настоящая кнопка: переключатель с клавишами Tab и Enter тоже выбирает четверть
        const e = el('button', 'sector');
        (e as HTMLButtonElement).type = 'button';
        e.id = `sector-${q}`;
        e.dataset.q = String(q);
        // q 10 и 11 — половины доски (когда четвертей с фигурами больше двух): сначала половина, потом четверть
        const half = q >= 10;
        const col = flip ? 1 - (q % 2) : q % 2, low = !half && (flip ? q < 2 : q >= 2);
        e.setAttribute('aria-label', `${half ? '' : low ? 'Снизу ' : 'Сверху '}${col ? 'справа' : 'слева'}: ${moving ? n : own} ${word}`);
        Object.assign(e.style, { left: `${col * 50}%`, top: `${low ? 50 : 0}%`, ...(half ? { height: '100%' } : {}) });
        if (half) e.classList.add('half-zone');
        e.append(el('div', 'sector-label', `${moving ? n : own} ${word}`));
        e.onclick = () => onActivate(`sector:${q}`, null);
        viewport.append(e);
        const id = `sector:${q}`;
        map.set(id, e);
        tileById.set(id, { id, label: '', squares: sqs });
      }
    }
    // всё, что меняет размер плиток (число колонок, подсказка сверху, ряд кнопок), — до замера рамок:
    // иначе период считался по старым размерам и свет на выросшем блоке ехал быстрее 200 px/с
    grid.dataset.n = String(grid.children.length);
    grid.dataset.size = String(profile.size);
    navRow.hidden = nav.length === 0;
    const { step, help } = stepTexts();
    status.replaceChildren(el('div', 'gaze-match-kicker', 'Шахматная академия · Партия взглядом'));
    // что сделал соперник и что под боем — до первого выбора игрока
    if (ctl.phase === 'piece' && flow.step === 'type') {
      if (T.botLine) status.append(el('div', 'tiles-news', T.botLine));
      if (T.coachLine) status.append(el('div', 'tiles-coach', T.coachLine));
      const tt = threatText(threats());
      if (tt) status.append(el('div', 'tiles-threat', tt));
    }
    status.append(el('div', 'tiles-step', step), el('small', '', help));
    if (ctl.phase === 'over') {
      const h = summary(loadHistory());
      const box = el('div', 'over-stats');
      for (const [v, t] of [[h.games, 'партий'], [h.wins, 'побед'], [h.draws, 'ничьих']] as const) {
        const c = el('div');
        c.append(el('b', '', String(v)), el('span', '', t));
        box.append(c);
      }
      status.append(box);
    }
    status.classList.toggle('confirming', pursuitOn && ctl.phase === 'confirm');
    if (headRef) status.append(headMini); // рамка с лицом — в углу подсказки, не над плитками
    // полоски света: у каждой цели своя фаза
    // тот же набор целей (например, пришёл только разбор хода) — слежение не начинается заново
    const idsKey = [...map.keys()].join('|');
    if (force || idsKey !== lastIdsKey) pur.reset();
    lastIdsKey = idsKey;
    purEls = [];
    for (const e of [edgeTop, edgeLeft, edgeRight, edgeBottom]) e.querySelector('.pdot')?.remove();
    flow.edges = false;
    if (pursuitOn) {
      const ids = [...map.keys()];
      const ph = phases(ids.length);
      ids.forEach((id, i) => {
        const e = map.get(id)!;
        const dot = el('div', 'pdot'); // мягкая полоска света, идёт по рамке вокруг блока
        if (pur.frozen) e.classList.add('frozen'); // без вспышки «ярко → тускло» на новом экране
        e.append(dot);
        // соседние цели — в разные стороны, так их движения не похожи друг на друга
        purEls.push({ id, el: e, dot, phase: ph[i], dir: i % 2 ? -1 : 1, edge: false });
      });
      // один период на всех: свет обходит каждую рамку целиком за одно время,
      // фазы и стороны подобраны так, чтобы движения блоков не были похожи и свет не ехал рядом
      const frames = purEls.map((p) => { const r = p.el.getBoundingClientRect(); return { r, f: framePath(r, p.el.classList.contains('sector') ? 16 : 9) }; });
      // не быстрее выбранной скорости ни на одном блоке (на маленьких свет просто медленнее)
      const period = sharedPeriod(frames.map((x) => x.f.periodMs));
      const plan = arrangeFrames(frames.map(({ r, f }) => ({ cx: r.left + r.width / 2, cy: r.top + r.height / 2, hw: f.hw, hh: f.hh })), period);
      purEls.forEach((p, i) => { p.phase = plan[i].phase; p.dir = plan[i].dir; p.periodMs = period; });
      // «Ещё» вверху, «Пауза» слева, «Назад» внизу: свет ходит туда-обратно, у верха и низа — в противофазе
      const et = flow.edgeTargets();
      edgeTop.hidden = !et.more;
      edgeLeft.hidden = !et.pause;
      edgeBottom.hidden = !et.back;
      edgeRight.hidden = !et.confirm;
      for (const [on, id, e, phase] of [[et.more, 'more', edgeTop, 0], [et.pause, 'pause', edgeLeft, Math.PI / 2], [et.back, 'back', edgeBottom, Math.PI], [et.confirm, 'confirm', edgeRight, (3 * Math.PI) / 2]] as const) {
        if (!on) continue;
        const dot = el('div', 'pdot');
        e.append(dot);
        map.set(id, e);
        tileById.set(id, { id, label: '', squares: [] });
        purEls.push({ id, el: e, dot, phase, dir: 1, edge: true });
      }
      placeDots(performance.now());
    }
    thinkSince = null; // новый экран: взгляд на доску считается заново
    nearSquares = new Set(flow.lookAt ? options.map((t) => t.arrow?.to ?? t.squares[0]).filter(Boolean) : []);
    if (kbd) (document.getElementById(kbd) ?? viewport.querySelector<HTMLElement>('.sector') ?? side.querySelector<HTMLElement>('.tile'))?.focus();
    gt.set(map, force);
    lastFocus = null;
    highlight(null);
    helperMenu();
    if (ctl.phase === 'bot' && !T.botBusy && !T.botFailed) askBot();
    checkOver();
  }

  /**
   * Меню помощника на паузе: редкие настройки — мышью или клавиатурой, не взглядом.
   * Так у игрока на экране не больше 3 целей, а помощник может поменять всё.
   */
  function helperMenu() {
    root.querySelector('.helper-menu-btn')?.remove();
    root.querySelector('.helper-menu')?.remove();
    if (!pursuitOn || ctl.phase !== 'paused' || flow.menu !== 'main') return;
    const btn = el('button', 'help helper-menu-btn', 'Помощнику: другие настройки');
    btn.tabIndex = 0;
    btn.setAttribute('aria-expanded','false');
    btn.setAttribute('aria-controls','gaze-helper-options');
    btn.onclick = () => {
      const open = root.querySelector('.helper-menu');
      if (open) { open.remove(); btn.setAttribute('aria-expanded','false'); return; }
      btn.setAttribute('aria-expanded','true');
      const m = el('div', 'helper-menu'); m.id='gaze-helper-options';
      m.append(el('h3', '', 'Настройки для помощника'));
      const L = flow.labels;
      const items: [string, string][] = [
        ['color', `Играть за: ${L.color}`],
        ['hold', `Время до выбора: ${L.hold}`],
        ['size', `Плитки: ${L.size}`],
        ['side', `Плитки: ${L.side}`],
        ['threats', `Угрозы: ${L.threats}`],
        ['blink', `Моргание: ${L.blink}`],
        ['tune', 'Подстроить взгляд (около минуты)'],
        ['recal', 'Полная настройка заново'],
      ];
      for (const [id, text] of items) {
        const b = el('button', 'help', text);
        b.onclick = () => { m.remove(); onActivate(id, null); };
        m.append(b);
      }
      m.append(sendButton(), downloadButton());
      const home=el('a', 'helper-to-academy', 'Вернуться в Академию'); home.href='./academy/';
      m.append(home);
      m.onkeydown=e=>{ if(e.key==='Escape'){ e.preventDefault(); m.remove(); btn.setAttribute('aria-expanded','false'); btn.focus(); } };
      root.append(m);
      m.querySelector('button')?.focus();
    };
    root.append(btn);
  }

  /** Партия закончилась: запись в историю и предложение бота сильнее. */
  function checkOver() {
    const over = ctl.phase === 'over';
    if (over && !T.wasOver) {
      T.wasOver = true;
      const g = ctl.game;
      const result = g.isCheckmate() ? (g.turn() !== ctl.player ? 'win' : 'loss') : 'draw';
      const nAtOver = g.history().length;
      T.overRecorded = false;
      const record = () => {
        // ход успели вернуть или начали новую партию — итог не записываем
        if (ctl.phase !== 'over' || ctl.game.history().length !== nAtOver || T.overRecorded) return;
        T.overRecorded = true;
        addGame({
          date: new Date().toISOString(),
          result,
          moves: Math.ceil(g.history().length / 2),
          level: botLevel(),
          good: countGrades('good'),
          inaccurate: countGrades('inaccurate'),
          mistakes: countGrades('mistake'),
        });
        flow.offerLevelUp = botLevel() < 3 && winStreak(loadHistory(), botLevel()) >= 3;
        T.render();
      };
      // последний ход ещё разбирается (например, матующий) — записываем итог, когда разбор готов
      if (play.coachPending) play.coachPending.then(record);
      else record();
      return;
    }
    if (!over) T.wasOver = false;
  }

  /** Новая партия за выбранный в профиле цвет. */
  function startNew() {
    ctl.player = profile.playing = profile.color;
    saveProf();
    ctl.activate('btn:new');
    flow.menu = 'main';
    flow.restart();
  }

  function newGameReset() {
    T.botLine = T.coachLine = '';
    T.botArrow = null;
    play.grades = [];
    play.gameNo++;
    flow.offerLevelUp = false;
    T.wasOver = false;
  }

  function onActivate(id: string, fire: DwellFire | null) {
    if (id === 'confirm') soundConfirm();
    else soundPick();
    if (fire && fire.features.length) pending.push({ id, x: fire.center.x, y: fire.center.y, features: fire.features });
    if (id === 'back') pending = pending.slice(0, -2); // «Назад» и ошибочный выбор перед ним не учим
    // партия, прерванная посреди игры, тоже попадает в историю
    if (id === 'new-yes' && ctl.game.history().length) addGame({ date: new Date().toISOString(), result: 'stopped', moves: Math.ceil(ctl.game.history().length / 2), level: botLevel() });
    if (id === 'undo' && ctl.phase === 'over' && T.overRecorded) { removeLastGame(); T.overRecorded = false; }
    const before = ctl.phase === 'confirm' ? { fen: ctl.game.fen(), from: ctl.selected!, to: ctl.dest!, promotion: ctl.promotion ?? undefined } : null;
    // новая партия: сначала выбор «Белыми / Чёрными»
    if (id === 'new-yes' || (id === 'new' && ctl.phase === 'over')) {
      newGameReset();
      saveGame('');
      handler = null;
      return chooseColor(true);
    }
    // новая партия — за выбранный цвет
    if (id === 'new-yes' || id === 'level-up' || (id === 'new' && ctl.phase !== 'paused')) ctl.player = profile.playing = profile.color;
    saveProf();
    const { action } = flow.activate(id);
    if (id === 'confirm' && before) {
      for (const p of pending) calibrator.addConfirmed(p.x, p.y, p.features);
      saveCalibration(); // тихая подстройка по ходам сохраняется до следующего раза
      pending = [];
      T.botLine = '';
      T.botArrow = null;
      T.coachLine = '';
      if (profile.hints === 'coach') coachMove(before);
    }
    switch (action) {
      case 'speed':
        if (profile.select === 'pursuit') {
          profile.light = profile.light === 'calm' ? 'normal' : 'calm';
          saveProf();
          break;
        }
        nextSpeed();
        setDwell();
        break;
      case 'hold': {
        const order = [undefined, 500, 800, 1200];
        profile.holdManual = order[(order.indexOf(profile.holdManual) + 1) % order.length];
        if (profile.holdManual === undefined) delete profile.holdManual;
        pur.opts.holdMs = profile.holdManual ?? profile.purHold;
        saveProf();
        break;
      }
      case 'slower': {
        if (profile.select === 'pursuit') {
          // при слежении «медленнее» — спокойный огонёк и дольше держать взгляд до выбора
          profile.light = 'calm';
          const cur = profile.holdManual ?? profile.purHold;
          profile.holdManual = cur < 800 ? 800 : 1200;
          pur.opts.holdMs = profile.holdManual;
          saveProf();
          if (flow.breakOffer) flow.breakOffer.slower = canSlower();
          break;
        }
        const i = SPEEDS.indexOf(speed());
        if (i > 0) profile.speed = SPEEDS[i - 1].id;
        saveProf();
        setDwell();
        if (flow.breakOffer) flow.breakOffer.slower = profile.speed !== 'slow';
        break;
      }
      case 'bigger': {
        const b = biggerSize(profile.size);
        if (b) profile.size = b;
        profile.sizeManual = true;
        saveProf();
        if (flow.breakOffer) flow.breakOffer.bigger = biggerSize(profile.size) !== null;
        break;
      }
      case 'level':
        profile.level = ((botLevel() % 3) + 1) as 1 | 2 | 3;
        settings.level = profile.level;
        saveProf();
        break;
      case 'level-up':
        profile.level = Math.min(3, botLevel() + 1) as 1 | 2 | 3;
        settings.level = profile.level;
        saveProf();
        newGameReset();
        break;
      case 'hints':
        profile.hints = profile.hints === 'off' ? 'star' : profile.hints === 'star' ? 'coach' : 'off';
        saveProf();
        break;
      case 'size':
        profile.size = profile.size === 6 ? 4 : profile.size === 4 ? 1 : 6;
        profile.sizeManual = true;
        saveProf();
        break;
      case 'threats':
        profile.threats = !profile.threats;
        saveProf();
        break;
      case 'blink':
        profile.blink = !profile.blink;
        saveProf();
        break;
      case 'side':
        profile.side = profile.side === 'right' ? 'left' : 'right';
        saveProf();
        handler = null;
        return showTilesGame();
      case 'color':
        profile.color = profile.color === 'w' ? 'b' : 'w';
        saveProf();
        // партия ещё не началась — сразу новая за выбранный цвет
        if (ctl.game.history().length === 0 || (ctl.player === 'b' && ctl.game.history().length <= 1)) {
          startNew();
          newGameReset();
        }
        break;
      case 'select':
        profile.select = profile.select === 'pursuit' ? 'dwell' : 'pursuit';
        saveProf();
        handler = null;
        return showTilesGame();
      case 'recal':
        handler = null;
        return profile.select === 'pursuit' ? runFollowSetup(true) : runCalibration();
      case 'tune':
        handler = null;
        return runTune();
      case 'retry-bot':
        T.botFailed = flow.botFailed = false;
        break;
      case 'sound':
        profile.sound = profile.sound === 'on' ? 'off' : 'on';
        setSound(profile.sound === 'on');
        saveProf();
        if (profile.sound === 'on') soundPick();
        break;
      case 'new':
        newGameReset();
        break;
      case 'undo':
        play.grades = play.grades.filter((x) => x.ply <= ctl.game.history().length);
        T.botLine = T.coachLine = '';
        T.botArrow = null;
        flow.offerLevelUp = false;
        T.wasOver = false;
        break;
      case 'resume':
        play.lastOffer = performance.now();
        if (flow.breakOffer === null) play.activeMs = 0;
        break;
    }
    render();
    if (action === 'new' || action === 'undo' || action === 'level-up' || action === 'resume' || action === 'color') askSuggestion();
  }

  /** Режим «обучение»: короткая оценка хода игрока, показывается вместе с ответом чёрных. */
  function coachMove(b: { fen: string; from: string; to: string; promotion?: string }) {
    const san = new Chess(b.fen).move({ from: b.from, to: b.to, promotion: b.promotion }).san;
    const ply = ctl.game.history().length; // полуход игрока (уже сделан)
    const gameNo = play.gameNo;
    const job = (async () => {
      const a = await askAnalysis(b.fen, b);
      // партия сменилась или ход вернули — оценка уже не про этот ход
      if (!a || gameNo !== play.gameNo || ctl.game.history().length < ply) return;
      const g = grade(a.lossCp);
      play.grades = play.grades.filter((x) => x.ply !== ply);
      play.grades.push({ ply, g });
      T.coachLine = `Ваш ход ${sanRu(san)} — ${coachText(g, a.bestSan, san, a.bestCaptured)}`;
      if ((ctl.phase === 'piece' && flow.step === 'type') || ctl.phase === 'over') T.render(false);
    })();
    play.coachPending = job;
    job.finally(() => {
      if (play.coachPending === job) play.coachPending = null;
    });
  }

  async function askBot() {
    T.botBusy = true;
    const t0 = performance.now();
    const gameNo = play.gameNo;
    const fen = ctl.game.fen();
    const move = await askBotMove(fen, undefined, ctl.game.pgn());
    // не раньше 0,7 с и не раньше, чем доедет своя фигура: ответ не обрывает свой ход на полпути
    const wait = Math.max(700 - (performance.now() - t0), (T.animEnd ?? 0) - performance.now() + 150);
    if (wait > 0) await sleep(wait);
    T.botBusy = false;
    // ответ опоздал: другая партия или позиция уже другая — он не про неё
    if (tilesSession !== T) return; // экран уже другой: старая партия не просит ходов
    if (gameNo !== play.gameNo || ctl.game.fen() !== fen) return T.render();
    if (ctl.phase !== 'bot') return T.render();
    if (!move) {
      // бот не ответил: ход игрока уже сохранён, предлагаем повторить
      T.botFailed = flow.botFailed = true;
      return T.render();
    }
    ctl.applyBotMove(move);
    soundOpponent();
    const last = ctl.game.history({ verbose: true }).at(-1)!;
    T.botLine = describeMove(ctl.game, last);
    T.botArrow = { from: last.from, to: last.to };
    flow.restart();
    if ((ctl.phase as string) === 'piece') maybeBreak();
    // ход соперника показывается сразу (фигура едет), лучшие ходы считаются тихо — только для порядка фигур
    T.render();
    loadLikely().then((ok) => ok && flow.showLikelyTiles && ctl.phase === 'piece' && T.render(false));
  }

  /** Вероятные ходы (крупный режим) и совет со звёздочкой: бот быстро считает 3 лучших хода. */
  async function loadLikely(): Promise<boolean> {
    if (ctl.phase !== 'piece') return false;
    const fen = ctl.game.fen();
    flow.suggest = null;
    flow.likely = [];
    const top = await askTopMoves(fen, 8); // первые — плитками, остальные — порядок фигур и полей
    if (!top || !top.length || ctl.game.fen() !== fen) return false;
    flow.likely = top;
    if (profile.hints !== 'off') flow.suggest = { from: top[0].from, to: top[0].to };
    return true;
  }
  async function askSuggestion() {
    // порядок фигур меняется тихо; перерисовка — только если ходы показаны плитками
    if ((await loadLikely()) && flow.showLikelyTiles && ctl.phase === 'piece') T.render(false);
  }

  // ---------- забота об игроке: перерывы и усталость ----------
  const aborts: number[] = [];
  function maybeBreak() {
    const now = performance.now();
    if (settings.mouse && !params.has('breaks')) return;
    if (now - play.lastOffer < 5 * 60000) return;
    const recentAborts = aborts.filter((t) => now - t < 3 * 60000).length;
    const box = tileBox(G, profile.size);
    const errBad = calibrator.errorP80() > 0.5 * Math.min(box.w, box.h) && biggerSize(profile.size) !== null;
    let reason: 'time' | 'tired' | 'errors' | null = null;
    if (play.activeMs >= profile.breakMin * 60000) reason = 'time';
    else if (recentAborts >= 6) reason = 'tired';
    else if (errBad) reason = 'errors';
    if (!reason) return;
    play.lastOffer = now;
    if (reason === 'time') play.activeMs = 0;
    aborts.length = 0;
    flow.openBreak({ reason, slower: canSlower(), bigger: biggerSize(profile.size) !== null });
    // через 20 секунд — мягкий сигнал: можно открыть глаза (игрок с закрытыми глазами не видит часы)
    const gameNo = play.gameNo, offer = play.lastOffer;
    setTimeout(() => { if (gameNo === play.gameNo && offer === play.lastOffer && ctl.phase === 'paused' && flow.menu === 'break') soundBreakDone(); }, 20000);
  }

  render();
  // новый экран: огоньки стоят около секунды, как после выбора на том же экране, — глаза успевают найти цель
  if (pursuitOn) pur.freeze(performance.now());
  askSuggestion();
  let lastState = '';
  let lastT: number | null = null;
  let focusSince = 0;
  let peak = 0;
  let blinkStart: number | null = null;
  let blinkFocus: string | null = null;
  let blinkNear = false;
  // ---------- взгляд на доску выбирает, какие варианты показать справа ----------
  function watchBoard(s: GazeSample, st: string) {
    if (flow.big || st !== 'thinking' || !s.point || ctl.phase !== 'piece' || (flow.step !== 'type' && flow.step !== 'move')) {
      thinkSince = null;
      thinkPt = null;
      return;
    }
    const r = viewport.getBoundingClientRect();
    let p = { x: ((s.point.x - r.left) / r.width) * 8, y: ((s.point.y - r.top) / r.height) * 8 };
    if (flip) p = { x: 8 - p.x, y: 8 - p.y };
    if (thinkSince === null || !thinkPt) {
      thinkSince = s.t;
      thinkPt = p;
      return;
    }
    // медленное сглаживание: место, куда игрок смотрит, а не дрожание точки
    thinkPt = { x: thinkPt.x + (p.x - thinkPt.x) * 0.08, y: thinkPt.y + (p.y - thinkPt.y) * 0.08 };
    if (s.t - thinkSince < 1000) return;
    if (flow.step === 'move' && flow.from && ctl.legalDests(flow.from).length <= NEAR) return; // ходов и так мало
    // варианты «замирают»: меняются, только если взгляд ушёл в другую часть доски (дальше полутора клеток)
    if (flow.lookAt && Math.hypot(thinkPt.x - flow.lookAt.x, thinkPt.y - flow.lookAt.y) < 1.5) return;
    const before = flow.tiles().options.map((t) => t.id).join('|');
    flow.lookAt = { ...thinkPt };
    flow.page = 0;
    if (flow.tiles().options.map((t) => t.id).join('|') !== before) render();
  }
  handler = (s) => {
    if (lastT !== null && ctl.phase !== 'paused' && ctl.phase !== 'over') play.activeMs += Math.min(500, s.t - lastT);
    lastT = s.t;
    const focusBefore = gt.sel.focused;
    const heldBefore = s.t - focusSince;
    let fire = gt.step(s);
    const st = gt.sel.state;
    let purFire: string | null = null;
    if (pursuitOn) {
      fire = null;
      if (s.features) featBuf.push({ t: s.t, f: s.features });
      if (headRef && s.features) {
        const o = headOffset(s.features, headRef);
        // рамка в углу: точка — где лицо относительно места настройки (зеркально, как в зеркале)
        headDot.style.transform = `translate(${Math.max(-1, Math.min(1, -o.dx / 0.24)) * 26}px, ${Math.max(-1, Math.min(1, o.dy / 0.24)) * 18}px)`;
        headMini.classList.toggle('bad', !o.ok);
        // вернуть подсказку можно только после 0,5 с на месте: на границе она не мигает
        if (o.ok) { headOkSince ??= s.t; if (s.t - headOkSince >= 500 || !headBad) headBadSince = null; }
        else { headOkSince = null; headBadSince ??= s.t; }
        // голова долго не возвращается (сдвинули кресло или камеру) — новое место становится опорным
        if (!o.ok && headBadSince !== null && s.t - headBadSince > 8000) {
          const fr = featBuf.filter((b) => b.t > s.t - 1500).map((b) => b.f);
          const nr = headRefFrom(fr.length >= 20 ? fr : [...fr, ...Array(20).fill(s.features)]);
          if (nr) { Object.assign(headRef, nr); storage.set(HEADREF_KEY, JSON.stringify(nr)); }
          headBadSince = null;
        }
        const bad = headBadSince !== null && s.t - headBadSince > 800;
        if (bad && o.hint) {
          headWarn.replaceChildren(el('div', 'head-arrow', o.hint === 'ближе' || o.hint === 'дальше' ? '↕' : o.hint), el('div', '', headHintText(o.hint)), el('small', '', 'Пока выбор на паузе'));
        }
        if (bad !== headBad) { headBad = bad; headWarn.hidden = !bad; }
      }
      while (featBuf.length && featBuf[0].t < s.t - 2000) featBuf.shift();
      const tgs = purTargets();
      pur.setTargets(tgs);
      // короткие потери глаз (моргание, взгляд вниз) не сбрасывают слежение — это делает сам pur.update после 1,5 с
      purFire = pur.update(s.t, headBad ? null : s.point); // голова ушла — выбор на паузе
      for (const p of purEls) {
        const pr = purFire === p.id ? 1 : pur.progress(p.id, s.t);
        p.el.classList.toggle('dwelling', pr > 0.03);
        p.el.style.setProperty('--p', pr.toFixed(3));
        p.el.classList.toggle('focus', pur.focused === p.id || purFire === p.id);
        // светло-зелёный — игра видит, что вы следите за этой плиткой; тёмно-зелёный — выбрано
        const b = pur.best;
        p.el.classList.toggle('following', !purFire && !pur.frozen && pur.focused === p.id); // зелёный — только когда игра уже засчитывает: дальше всегда выбор
        if (purFire === p.id) p.el.classList.add('picked');
        p.el.classList.toggle('frozen', pur.frozen);
      }
      // «Пауза»/«Назад»: игра видит слежение — зелёный и отсчёт «1, 2, 3», потом выполняется
      for (const p of purEls) {
        if (!p.edge) continue;
        const lab = p.el.querySelector('.edge-label')!;
        const pr = pur.progress(p.id, s.t);
        const counting = pur.focused === p.id && pr < 1 && !purFire;
        p.el.classList.toggle('counting', counting);
        const txt = purFire === p.id ? EDGE_DONE[p.id] : counting ? `Не отводите взгляд… ${Math.min(3, Math.floor(pr * 3) + 1)}` : EDGE_TEXT[p.id];
        if (lab.textContent !== txt) lab.textContent = txt;
      }
      // игра видит слежение за одной целью — остальные полоски почти гаснут
      const bb = pur.best;
      root.classList.toggle('tracking', !pur.frozen && !!bb && bb.score > 0.55);
      // подстройка калибровки по слежению выключена: точки слежения лежат только на плитках справа
      // и перевешивали всю карту взгляда — после нескольких ходов калибровка ломалась
      const tg = purFire && pur.lastPick && pur.lastPick.score > 0.9 ? tgs.find((x) => x.id === purFire) : null;
      if (tg && calibrator.ready && PURSUIT_ADAPT) {
        const pairs = featBuf.filter((b) => b.t > s.t - pur.opts.windowMs).map((b) => ({ ...pur.dotAt(tg, b.t - 60), f: b.f }));
        calibrator.addPursuit(pairs);
        saveCalibration();
      }
      if (purFire) featBuf = [];
      // оценки целей — в данные для Claude, чтобы подобрать пороги по записям
      if (purFire || s.t - lastPurLog > 1000) {
        const sc = Object.fromEntries([...pur.scores].map(([k, v]) => [k, Math.round(v * 100) / 100]));
        if (purFire || Object.values(sc).some((v) => v > 0.4)) {
          const log = ((sessionData.pursuit as unknown[]) ??= []);
          log.push({ t: Math.round(s.t), pick: purFire, sc });
          if (log.length > 400) log.shift();
          // в хранилище — не чаще раза в 10 с (и при выборе): журнал не должен вытеснять партию
          if (purFire || s.t - lastLogSave > 10000) { lastLogSave = s.t; if (!storage.set('chess-gaze-pursuit-log', JSON.stringify(log))) { try { localStorage.removeItem('chess-gaze-pursuit-log'); } catch { /* нет доступа */ } } }
        }
        lastPurLog = s.t;
      }
    }
    watchBoard(s, st);
    if (st !== lastState) {
      lastState = st;
      side.classList.toggle('resting', st === 'resting');
      side.classList.toggle('lost', st === 'lost' || st === 'settling');
      side.classList.toggle('thinking', st === 'thinking');
      viewport.classList.toggle('thinking', st === 'thinking');
      const resting = ctl.phase === 'paused' && flow.menu === 'break';
      // при слежении короткая потеря (моргание) ничего не сбрасывает — предупреждение только после 1,5 с без глаз
      banner.hidden = (st !== 'lost' && st !== 'settling') || (pursuitOn && s.t - lastPointT < 1500);
      banner.textContent =
        st === 'lost'
          ? resting
            ? 'Отдыхайте — партия ждёт. Откройте глаза, когда будете готовы.'
            : 'Глаз не видно — ничего не выбирается. Посмотрите на экран, чтобы продолжить.'
          : 'Глаза снова видно. Продолжаем через секунду…';
      banner.classList.toggle('calm', st === 'settling' || resting);
    }
    if (pursuitOn && !(ctl.phase === 'paused' && flow.menu === 'break')) {
      const show = st === 'lost' && s.t - lastPointT >= 1500;
      if (banner.hidden === show) banner.hidden = !show;
      // моргание включено: честно сказать, подтвердится ли ход, когда глаза откроются
      if (show && profile.blink && ctl.phase === 'confirm' && blinkStart !== null) {
        const dur = s.t - blinkStart;
        banner.textContent = blinkNear && dur <= 2500 ? 'Глаза закрыты. Откройте их сейчас — и ход будет подтверждён.' : 'Глаз не видно — ход не подтверждается. Откройте глаза.';
      }
    }
    const f = pursuitOn ? pur.focused : gt.sel.focused;
    if (f !== lastFocus) {
      // удержание набралось больше чем наполовину и сорвалось — признак усталости
      // (удачный выбор — не срыв: после него подсветка тоже сбрасывается)
      if (lastFocus && peak > 0.5 && !purFire && !fire) aborts.push(s.t);
      lastFocus = f;
      focusSince = s.t;
      peak = 0;
      highlight(f ? tileById.get(f) ?? null : null);
    }
    if (f) peak = Math.max(peak, pursuitOn ? pur.progress(f, s.t) : gt.sel.progress(f));
    if (pursuitOn) {
      const active = st !== 'lost' && st !== 'settling' && (ctl.phase === 'piece' || ctl.phase === 'confirm');
      if (purFire) {
        // ошибкой считаем только очень быстрое «Назад» (до 2,5 с): игрок сразу понял, что выбрано не то.
        // Обдуманное «Назад» — это «передумал», за него выбор строже не становится
        if ((purFire === 'back' || purFire === 'undo') && lastPick && !NAV_IDS.has(lastPick.id) && s.t - lastPick.t < 2500) strictness(1, 'ложный выбор');
        lastPick = { id: purFire, t: s.t };
        struggleSince = s.t;
        struggleMax = 0;
      } else if (!active) {
        struggleSince = s.t;
        struggleMax = 0;
      } else {
        struggleMax = Math.max(struggleMax, ...pur.scores.values(), 0);
        // 20 с слежения почти дотягивают до порога, а выбора нет — делаем мягче
        if (s.t - struggleSince > 20000) {
          if (struggleMax > 0.55 && struggleMax < pur.opts.minScore) strictness(-1, 'долго не выбирается');
          struggleSince = s.t;
          struggleMax = 0;
        }
      }
    }
    if (purFire) {
      peak = 0;
      // выбранная плитка на мгновение тёмно-зелёная, потом следующий шаг
      const id = purFire;
      if (purPending) return;
      purPending = true;
      if (purEls.some((p) => p.edge && p.id === id)) showFlash(id);
      setTimeout(() => {
        purPending = false;
        if (gen === T.gen && root.isConnected && tileById.has(id)) onActivate(id, null);
      }, 450);
      return;
    }
    // выбор медленным морганием: плитка должна быть выделена хотя бы полсекунды до моргания
    // при слежении за точкой: закрыть глаза на секунду в шаге «Сделать ход?» — подтвердить
    if (profile.blink && pursuitOn && ctl.phase === 'confirm' && !headBad && !purPending) {
      // моргание засчитывается, только если перед ним взгляд был у «Подтвердить»
      if (s.status === 'blink') { if (blinkStart === null) { blinkStart = s.t; blinkNear = pur.nearOk('confirm', s.t); } }
      else if (blinkStart !== null) {
        const dur = s.t - blinkStart;
        blinkStart = null;
        if (s.status === 'ok' && blinkNear && dur >= 800 && dur <= 2500) {
          onActivate('confirm', null);
          return;
        }
      }
    }
    if (profile.blink && !pursuitOn && !fire) {
      if (s.status === 'blink') {
        if (blinkStart === null) {
          blinkStart = s.t;
          blinkFocus = focusBefore && heldBefore >= 500 ? focusBefore : null;
        }
      } else if (blinkStart !== null) {
        const dur = s.t - blinkStart;
        const id = blinkFocus;
        blinkStart = null;
        blinkFocus = null;
        if (s.status === 'ok' && dur >= 450 && dur <= 1600 && id && tileById.has(id)) {
          peak = 0;
          onActivate(id, null);
          return;
        }
      }
    }
    if (fire) {
      peak = 0;
      onActivate(fire.id, fire);
    }
  };
  T.render = render;
  // смена размера окна перестраивает экран, но партия, шаг и пауза сохраняются;
  // если уже открыт другой экран (калибровка), ничего не делаем
  // прежняя подписка снимается: при каждой смене экрана — одна, а не всё больше
  if (tilesResize) removeEventListener('resize', tilesResize);
  tilesResize = () => { tilesResize = null; if (gen === T.gen && root.isConnected) showTilesGame(); };
  addEventListener('resize', tilesResize, { once: true });
}
let tilesResize: (() => void) | null = null;
let boardResize: (() => void) | null = null;

function showGame() {
  if (settings.ui === 'tiles') return showTilesGame();
  cursorVisible = true;
  app.replaceChildren();
  const root = el('div', 'game');
  const viewport = el('div', 'viewport');
  let L = gameLayout();
  let { board, squares } = buildBoard(L.S);
  const quadsEl = el('div', 'quads');
  const quads = [0, 1, 2, 3].map((q) => {
    const d = el('div', 'quad');
    d.id = `quad-${q}`;
    quadsEl.append(d);
    return d;
  });
  const scanEl = el('div', 'scan');
  const scanZones = new Map<string, HTMLElement>();
  for (const [id, label] of [['prev', '◀'], ['pick', 'Выбрать'], ['next', '▶']]) {
    const z = el('div', `scan-zone scan-${id}`, label);
    z.id = `scan-${id}`;
    z.onclick = () => onActivate(`scan:${id}`, null);
    scanEl.append(z);
    scanZones.set(id, z);
  }
  let scanIndex = 0;
  let scanKey = '';
  viewport.append(board, quadsEl, scanEl);
  const panel = el('div', 'panel');
  const status = el('div', 'status');
  const buttons = el('div', 'buttons');
  const record=el('section','gaze-match-record');
  panel.append(status, buttons, record);
  const banner = el('div', 'banner', 'Не вижу глаз — посмотрите на экран');
  banner.hidden = true;
  root.append(viewport, panel, banner);
  app.append(root);

  const needsZoom = (cands: string[]) => {
    if (useScan()) return false;
    if (settings.zoom === 'always') return cands.length > 1;
    if (settings.zoom === 'never' || cands.length < 2) return false;
    const pts = cands.map((s) => [FILES.indexOf(s[0]), Number(s[1])]);
    let dmin = Infinity;
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) dmin = Math.min(dmin, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
    return dmin * gameLayout().cell < 2.2 * calibrator.errorP80();
  };
  const ctl = new GameController(
    { needsZoom, save: saveGame },
    readSave() || undefined,
  );
  (window as any).__game = ctl;
  const gt = new GazeTargets();
  gt.scales.set('btn:confirm', 1.5);
  const btnEls = new Map<string, HTMLElement>();
  /** признаки подтверждённых взглядов до подтверждения хода */
  let pending: { kind: string; x: number; y: number; features: number[][] }[] = [];
  let botBusy = false;
  let shownPly=ctl.game.history().length;

  function place() {
    L = gameLayout();
    Object.assign(viewport.style, { left: `${L.boardX}px`, top: `${L.boardY}px`, width: `${L.S}px`, height: `${L.S}px` });
    board.style.width = board.style.height = `${L.S}px`;
    Object.assign(panel.style, { left: `${L.panelX}px`, top: `${L.panelY}px`, width: `${L.panelW}px`, height: `${L.panelH}px` });
  }

  function render() {
    const g = ctl.game;
    const mode = ctl.zoomMode();
    const zoomed = mode === 'zoomed' && ctl.zoom !== null;
    const scale = zoomed ? 2 : 1;
    if (zoomed) {
      const qx = ctl.zoom! % 2, qy = Math.floor(ctl.zoom! / 2);
      board.style.transform = `translate(${-qx * L.S}px, ${-qy * L.S}px) scale(2)`;
    } else board.style.transform = '';

    // листание: кандидаты слева направо, текущий подсвечен
    const scanning = useScan() && (ctl.phase === 'piece' || ctl.phase === 'dest');
    const cands = scanning
      ? ctl.candidateSquares().sort((a, b) => FILES.indexOf(a[0]) - FILES.indexOf(b[0]) || Number(b[1]) - Number(a[1]))
      : [];
    const key = `${ctl.phase}:${ctl.selected}:${cands.join(',')}`;
    if (key !== scanKey) {
      scanKey = key;
      scanIndex = 0;
    }
    if (cands.length) scanIndex = ((scanIndex % cands.length) + cands.length) % cands.length;
    const scanSq = cands[scanIndex] ?? null;
    let targets = ctl.targets();
    if (scanning) targets = ['scan:prev', 'scan:pick', 'scan:next', ...targets.filter((t) => t.startsWith('btn:'))];
    const tset = new Set(targets);
    const dests = ctl.phase === 'dest' && ctl.selected ? new Set(ctl.legalDests(ctl.selected)) : new Set<string>();
    const kingSq = g.inCheck() ? g.findPiece({ type: 'k', color: g.turn() })[0] : null;
    for (const [name, sq] of squares) {
      const piece = g.get(name as any);
      setPiece(sq, piece, L.cell);
      sq.classList.toggle('sel', name === ctl.selected || (ctl.phase === 'confirm' || ctl.phase === 'promo') && name === ctl.dest);
      sq.classList.toggle('dest', dests.has(name));
      sq.classList.toggle('cap', dests.has(name) && !!piece);
      sq.classList.toggle('target', tset.has(`sq:${name}`));
      sq.classList.toggle('last', !!ctl.lastMove && (ctl.lastMove.from === name || ctl.lastMove.to === name));
      sq.classList.toggle('check', name === kingSq);
      sq.classList.toggle('scan-cur', name === scanSq);
    }
    const ply=ctl.game.history().length;
    if (ply>shownPly && ctl.lastMove && !zoomed) glidePieces(viewport,squares,ctl.lastMove,ply,350);
    shownPly=ply;
    scanEl.hidden = !scanning;
    void scale;
    quadsEl.hidden = mode !== 'pick-quadrant';
    quads.forEach((q, i) => {
      q.className = `quad ${tset.has(`quad:${i}`) ? 'on' : 'off'}`;
    });

    // кнопки панели
    const btnIds = targets.filter((t) => t.startsWith('btn:')).map((t) => t.slice(4));
    buttons.replaceChildren();
    btnEls.clear();
    for (const b of btnIds) {
      const e = el('button', `gbtn ${BTN_CLASS[b] ?? ''}`, BTN_LABEL[b] ?? b); e.type='button';
      e.id = `btn-${b}`;
      e.onclick = () => onActivate(`btn:${b}`, null);
      buttons.append(e);
      btnEls.set(b, e);
    }
    const hint = scanning
      ? `Листание: ◀ и ▶ перебирают ${ctl.phase === 'piece' ? 'фигуры' : 'ходы'}, «Выбрать» — ${scanSq}.`
      : mode === 'pick-quadrant' ? 'Посмотрите на четверть доски с нужной клеткой.' : zoomed ? 'Увеличено. Посмотрите на клетку.' : '';
    status.innerHTML = '';
    status.append(ctl.message);
    if (hint) status.append(el('small', '', hint));
    status.append(el('small', '', `Точность ≈ ${errorInCells(calibrator.errorP80()).toFixed(1)} клетки · уровень бота ${botLevel()}`));

    updateBoardRecord(record,g);

    // цели для взгляда
    const map = new Map<string, HTMLElement>();
    for (const t of targets) {
      const [k, v] = t.split(':');
      if (k === 'sq') map.set(t, squares.get(v)!);
      else if (k === 'quad') map.set(t, quads[Number(v)]);
      else if (k === 'scan') map.set(t, scanZones.get(v)!);
      else map.set(t, btnEls.get(v)!);
    }
    const cellNow = L.cell * scale;
    gt.sel.opts.snapPx = Math.min(cellNow * 3, Math.max(cellNow * 0.5, calibrator.errorP80() * 1.3));
    gt.set(map, true);

    if (ctl.phase === 'bot' && !botBusy) askBot();
  }

  function onActivate(id: string, fire: DwellFire | null) {
    if (id.startsWith('scan:')) {
      const v = id.slice(5);
      if (fire && fire.features.length) pending.push({ kind: id, x: fire.center.x, y: fire.center.y, features: fire.features });
      if (v === 'prev') scanIndex--;
      else if (v === 'next') scanIndex++;
      else {
        const cands = ctl.candidateSquares().sort((a, b) => FILES.indexOf(a[0]) - FILES.indexOf(b[0]) || Number(b[1]) - Number(a[1]));
        const sq = cands[((scanIndex % cands.length) + cands.length) % cands.length];
        if (sq) return onActivate(`sq:${sq}`, null);
      }
      render();
      return;
    }
    if (fire && fire.features.length && (id.startsWith('sq:') || id.startsWith('btn:'))) {
      pending.push({ kind: id, x: fire.center.x, y: fire.center.y, features: fire.features });
    }
    if (id === 'btn:change') pending = pending.filter((p) => !p.kind.startsWith('sq:') || p.kind === `sq:${ctl.selected}`);
    if (id === 'btn:cancel' || id === 'btn:back') pending = pending.filter((p) => p.kind !== id);
    if (id === 'btn:cancel') pending = [];
    const { moved } = ctl.activate(id);
    if (id === 'btn:confirm') {
      for (const p of pending) calibrator.addConfirmed(p.x, p.y, p.features);
      pending = [];
    }
    if (id === 'btn:new') pending = [];
    render();
    void moved;
  }

  async function askBot() {
    botBusy = true;
    const t0 = performance.now();
    const w = getBot();
    const id = Math.random();
    const move = await new Promise<any>((resolve) => {
      const on = (e: MessageEvent) => {
        if (e.data.id !== id) return;
        w.removeEventListener('message', on);
        resolve(e.data.move);
      };
      w.addEventListener('message', on);
      w.postMessage({ id, fen: ctl.game.fen(), level: botLevel() });
    });
    const wait = 700 - (performance.now() - t0);
    if (wait > 0) await sleep(wait);
    botBusy = false;
    if (move && ctl.phase === 'bot') ctl.applyBotMove(move);
    render();
  }

  // мышь/касание — для помощника и отладки
  board.addEventListener('click', (e) => {
    const sq = (e.target as HTMLElement).closest<HTMLElement>('.sq');
    if (sq && ctl.targets().includes(`sq:${sq.dataset.sq}`)) onActivate(`sq:${sq.dataset.sq}`, null);
  });
  quads.forEach((q, i) => (q.onclick = () => ctl.targets().includes(`quad:${i}`) && onActivate(`quad:${i}`, null)));

  if (boardResize) removeEventListener('resize', boardResize);
  boardResize = () => { if (!root.isConnected) { removeEventListener('resize', boardResize!); boardResize = null; return; } place(); render(); };
  addEventListener('resize', boardResize);
  place();
  render();

  handler = (s) => {
    banner.hidden = s.t - lastPointT < 1500;
    const fire = gt.step(s);
    if (fire) onActivate(fire.id, fire);
  };
}

// ---------- экран: проверка точности ----------
const TEST_SQUARES = ['b1', 'g1', 'd4', 'e5', 'b7', 'g7', 'a8', 'h1'];

async function runAccuracyTest() {
  cursorVisible = true;
  app.replaceChildren();
  const L = gameLayout();
  const root = el('div', 'game');
  const viewport = el('div', 'viewport');
  Object.assign(viewport.style, { left: `${L.boardX}px`, top: `${L.boardY}px`, width: `${L.S}px`, height: `${L.S}px` });
  const { board, squares } = buildBoard(L.S);
  viewport.append(board);
  const panel = el('div', 'panel');
  Object.assign(panel.style, { left: `${L.panelX}px`, top: `${L.panelY}px`, width: `${L.panelW}px`, height: `${L.panelH}px` });
  const status = el('div', 'status', 'Проверка точности. Смотрите на подсвеченную клетку.');
  panel.append(status);
  root.append(viewport, panel);
  app.append(root);

  const rows: { square: string; hit: number; medCells: number; frames: number; withPoint: number }[] = [];
  for (const name of TEST_SQUARES) {
    const sq = squares.get(name)!;
    sq.classList.add('sel');
    status.textContent = `Смотрите на клетку ${name}`;
    await sleep(1200);
    const r = sq.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const pts = await new Promise<(Point | null)[]>((resolve) => {
      const out: (Point | null)[] = [];
      const end = performance.now() + 2000;
      const mine = (s: GazeSample) => {
        out.push(s.point);
        if (s.t >= end) {
          handler = null;
          resolve(out);
        }
      };
      handler = mine;
      setTimeout(() => {
        if (handler === mine) {
          handler = null;
          resolve(out);
        }
      }, 3500);
    });
    sq.classList.remove('sel');
    const valid = pts.filter((p): p is Point => !!p);
    const nearest = (p: Point) => {
      const f = Math.floor((p.x - L.boardX) / L.cell), rr = 7 - Math.floor((p.y - L.boardY) / L.cell);
      return f >= 0 && f < 8 && rr >= 0 && rr < 8 ? FILES[f] + (rr + 1) : null;
    };
    const hits = valid.filter((p) => nearest(p) === name).length;
    const errs = valid.map((p) => Math.hypot(p.x - cx, p.y - cy) / L.cell);
    rows.push({
      square: name,
      hit: valid.length ? hits / valid.length : 0,
      medCells: percentile(errs, 0.5),
      frames: pts.length,
      withPoint: valid.length,
      target: [Math.round(cx), Math.round(cy)],
      pred: valid.length ? [Math.round(percentile(valid.map((p) => p.x), 0.5)), Math.round(percentile(valid.map((p) => p.y), 0.5))] : null,
    } as any);
  }
  (window as any).__accuracy = rows;
  sessionData.accuracy = rows;
  console.info('[accuracy]', rows);
  const table =
    '<table class="acc"><tr><th>Клетка</th><th>Попадания</th><th>Ошибка, клеток</th><th>Кадры с точкой</th></tr>' +
    rows
      .map(
        (r) =>
          `<tr><td>${r.square}</td><td>${Math.round(r.hit * 100)}%</td><td>${Number.isFinite(r.medCells) ? r.medCells.toFixed(2) : '—'}</td><td>${r.withPoint} / ${r.frames}</td></tr>`,
      )
      .join('') +
    '</table>';
  halvesScreen(`<b>Результат проверки</b>${table}`, ['Играть', 'Посмотрите сюда'], ['Калибровать ещё раз', 'Посмотрите сюда'], (side) =>
    side === 'left' ? showGame() : settings.mouse ? runAccuracyTest() : runCalibration(),
  );
}

// ---------- старт ----------
// белый фон везде: свет экрана освещает лицо при плохом освещении
document.body.classList.add('light');
if (settings.mouse) {
  if (settings.test === 'accuracy') runAccuracyTest();
  else if (settings.test === 'follow') {
    // проверка: настройка слежения мышью вместо глаз
    const { dot, note } = calibScreen();
    followTrial(dot, note).then(() => {
      (window as any).__followDone = true;
      if (params.has('color')) startScreen();
      else showGame();
    });
  } else showGame();
} else showHome();
