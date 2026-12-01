// Точка входа: экраны настройки, калибровки, результатов, игры и проверки точности.

import { Calibrator, type PointRecording } from './gaze/calibrator';
import { DwellSelector, type DwellFire } from './gaze/dwell';
import { GazeSmoother, type Point } from './gaze/filter';
import type { FrameStatus } from './gaze/features';
import { percentile } from './gaze/regression';
import { Tracker } from './gaze/tracker';
import { SyntheticTracker } from './gaze/synthetic';
import { FILES, GameController } from './game/controller';
import { issueUrl } from './report';
import { NAME, TileFlow, type Tile } from './game/tiles';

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
  set(k: string, v: string) {
    try { localStorage.setItem(k, v); } catch { /* приватный режим */ }
  },
};

// ---------- поток взгляда ----------
interface GazeSample {
  t: number;
  point: Point | null;
  features: number[] | null;
  status: FrameStatus;
}

const calibrator = new Calibrator();
// скорость выбора: сколько держать взгляд на плитке
const SPEEDS = [
  { id: 'slow', label: 'медленно', ms: 2500 },
  { id: 'mid', label: 'средне', ms: 2000 },
  { id: 'fast', label: 'быстро', ms: 1300 },
];
const SPEED_KEY = 'chess-gaze-speed';
function speed() {
  let id = 'mid';
  try { id = localStorage.getItem(SPEED_KEY) ?? 'mid'; } catch { /* по умолчанию */ }
  return SPEEDS.find((s) => s.id === id) ?? SPEEDS[1];
}
function nextSpeed() {
  const i = (SPEEDS.indexOf(speed()) + 1) % SPEEDS.length;
  try { localStorage.setItem(SPEED_KEY, SPEEDS[i].id); } catch { /* без сохранения */ }
  return SPEEDS[i];
}
const dwellMs = () => settings.dwellMs || speed().ms;
const INPUT_KEY = 'chess-gaze-input';
function inputMode(): 'eyes' | 'head' {
  if (settings.input) return settings.input;
  try {
    // по умолчанию голова + глаза: поворот головы камера видит намного точнее
    return localStorage.getItem(INPUT_KEY) === 'eyes' ? 'eyes' : 'head';
  } catch {
    return 'head';
  }
}
function setInputMode(m: 'eyes' | 'head') {
  settings.input = m;
  try { localStorage.setItem(INPUT_KEY, m); } catch { /* без сохранения */ }
}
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
  if (settings.cursor && cursorVisible && s.point) {
    cursor.hidden = false;
    cursor.style.left = `${s.point.x}px`;
    cursor.style.top = `${s.point.y}px`;
    cursor.classList.remove('lost');
  } else if (!s.point) cursor.classList.add('lost');
  if (!cursorVisible) cursor.hidden = true;
  handler?.(s);
}

const tracker = settings.mouse ? null : params.has('synthetic') ? (new SyntheticTracker() as unknown as Tracker) : new Tracker();
if (tracker) {
  tracker.onFrame((f) => {
    let point: Point | null = null;
    if (f.features && calibrator.ready) {
      const p = calibrator.predict(f.features)!;
      point = smoother.push(p, f.t);
    }
    dispatch({ t: f.t, point, features: f.features, status: f.status });
  });
  document.addEventListener('visibilitychange', async () => {
    // скрытая вкладка — камера выключается; при возвращении включается снова
    if (document.hidden) tracker.stop();
    else if (!tracker.active && cameraWanted) {
      try { await tracker.startCamera(); } catch { /* покажется при следующем кадре */ }
    }
  });
}
let cameraWanted = false;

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
      return { id, rect: { x: r.left, y: r.top, w: r.width, h: r.height } };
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
  const vw = innerWidth, vh = innerHeight;
  const panelW = Math.round(Math.max(240, Math.min(420, vw * 0.28)));
  const S = Math.floor(Math.min(vh - 32, vw - panelW - 56) / 8) * 8;
  const total = S + 24 + panelW;
  const left = Math.max(16, Math.round((vw - total) / 2));
  return { S, cell: S / 8, boardX: left, boardY: Math.round((vh - S) / 2), panelX: left + S + 24, panelW, vh };
}

function errorInCells(px: number) {
  return px / gameLayout().cell;
}

// ---------- экран: подготовка камеры ----------
async function showSetup() {
  cursorVisible = false;
  handler = null;
  app.replaceChildren();
  const s = el('div', 'screen');
  const h = el('h1', '', 'Шахматы взглядом');
  const p = el('p', 'big', 'Загружаем распознавание лица…');
  const hint = el('p', '', 'Сядьте прямо, лицо примерно в 50–70 см от экрана, свет спереди. Во время игры старайтесь не двигать головой.');
  const prev = el('div', 'preview');
  const row = el('div');
  const go = el('button', 'help', 'Начать калибровку');
  const fs = el('button', 'help', 'На весь экран');
  const modeBtn = el('button', 'help');
  const showMode = () => {
    modeBtn.textContent = inputMode() === 'head' ? 'Управление: голова + глаза (нажмите, чтобы сменить)' : 'Управление: только глаза (нажмите, чтобы сменить)';
    hint.textContent =
      inputMode() === 'head'
        ? 'Сядьте прямо, 50–70 см от экрана. Наводите на цель кончик носа, как указкой, — небольшими поворотами головы.'
        : 'Сядьте прямо, лицо примерно в 50–70 см от экрана, свет спереди. Во время игры старайтесь не двигать головой.';
  };
  modeBtn.onclick = () => {
    setInputMode(inputMode() === 'head' ? 'eyes' : 'head');
    showMode();
  };
  const speedBtn = el('button', 'help', `Скорость выбора: ${speed().label}`);
  speedBtn.onclick = () => (speedBtn.textContent = `Скорость выбора: ${nextSpeed().label}`);
  row.append(go, ' ', fs, ' ', modeBtn, ' ', speedBtn);
  s.append(h, p, prev, hint, row);
  app.append(s);
  fs.onclick = () => document.documentElement.requestFullscreen?.().catch(() => {});

  showMode();
  try {
    if (!tracker) throw new Error('нет трекера');
    if (!tracker.active) {
      await tracker.init(ASSET_BASE);
      p.textContent = 'Разрешите доступ к камере.';
      cameraWanted = true;
      await tracker.startCamera();
    }
  } catch (e) {
    p.textContent = 'Не удалось включить камеру. Проверьте разрешение для этого сайта в настройках браузера и обновите страницу.';
    console.error(e);
    return;
  }
  showCamera(prev);
  const diag = el('p', '');
  s.insertBefore(diag, hint);

  let okSince: number | null = null;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    handler = null;
    hideCamera();
    runCalibration();
  };
  go.onclick = start;
  handler = (f) => {
    diag.textContent = `Кадров в секунду: ${fps().toFixed(0)} · камера ${tracker.video.videoWidth}×${tracker.video.videoHeight}`;
    if (f.status === 'ok') {
      okSince ??= f.t;
      const left = Math.ceil((3000 - (f.t - okSince)) / 1000);
      prev.classList.add('ok');
      p.textContent = left > 0 ? `Глаза видно. Калибровка начнётся через ${left}…` : 'Начинаем.';
      if (f.t - okSince >= 3000) start();
    } else {
      okSince = null;
      prev.classList.remove('ok');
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
  [0.5, 0.5], [0.06, 0.08], [0.5, 0.08], [0.94, 0.08], [0.94, 0.5],
  [0.94, 0.92], [0.5, 0.92], [0.06, 0.92], [0.06, 0.5],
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
      const what = inputMode() === 'head' ? 'наведите нос на точку' : 'смотрите на точку';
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
            : 'Хороших кадров слишком мало.';
    (window as any).__calibLog = calibLog;
    console.info('[calibration failed]', { frames, sum, calibLog, fps: fps() });
    showMessage(
      `Калибровка не получилась. ${reason}`,
      showSetup,
      `Кадров: ${frames} · с глазами: ${sum.ok} · «закрытые глаза»: ${sum.blink} · без лица: ${sum.noface} · кадров в секунду: ${fps().toFixed(0)}. ` +
        `Точек записано: ${calib.length} из ${CALIB_POINTS.length}. Сфотографируйте этот экран и пришлите, пожалуйста.`,
    );
    return;
  }
  smoother.reset();
  const valid = await recordPoints(VALID_POINTS, dot, note);
  const medians = valid.map((r) => percentile(calibrator.measureError(r), 0.5)).filter((v) => Number.isFinite(v));
  calibrator.setValidationErrors(medians.length ? medians : [200]);
  // ошибка уже измерена на независимых точках — теперь и они идут в карту
  calibrator.addPoints(valid);
  sessionData.calibration = calib;
  sessionData.validation = valid;
  sessionData.validationMedians = medians;
  sessionData.selection = calibrator.selection;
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
};
(window as any).__session = sessionData;

/** Кнопка для помощника: сохраняет записи калибровки и проверки в файл, чтобы разобрать их отдельно. */
/** Кнопка «Отправить данные»: открывает на GitHub готовую заявку с данными, остаётся нажать Submit. */
function sendButton(): HTMLElement {
  const b = el('button', 'help send', 'Отправить данные Claude');
  b.onclick = async (e) => {
    e.stopPropagation();
    // окно открываем сразу по нажатию, иначе браузер его заблокирует
    const w = window.open('about:blank', '_blank');
    try {
      const L = gameLayout();
      const url = await issueUrl({
        screen: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
        camera: tracker ? { w: tracker.video.videoWidth, h: tracker.video.videoHeight } : null,
        cell: L.cell,
        calibration: (sessionData.calibration as PointRecording[]) ?? [],
        validation: (sessionData.validation as PointRecording[]) ?? [],
        validationMedians: (sessionData.validationMedians as number[]) ?? [],
        selection: sessionData.selection ?? null,
        accuracy: sessionData.accuracy ?? null,
        calibLog: calibLog,
        userAgent: navigator.userAgent,
      });
      if (w) w.location.href = url;
      else location.href = url;
      b.textContent = 'Открыто на GitHub — нажмите там Submit';
    } catch (err) {
      w?.close();
      b.textContent = 'Не получилось, скачайте файл';
      console.error(err);
    }
  };
  return b;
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
  const a = el('div', 'half primary');
  a.append(el('div', '', left[0]), el('small', '', left[1]));
  const b = el('div', 'half');
  b.append(el('div', '', right[0]), el('small', '', right[1]));
  wrap.append(a, b);
  const sum = el('div', 'summary');
  sum.innerHTML = summaryHtml;
  if (!settings.mouse) {
    const row = el('div');
    row.style.marginTop = '8px';
    row.append(sendButton(), ' ', downloadButton());
    sum.append(row);
  }
  app.append(wrap, sum);
  const gt = new GazeTargets();
  gt.sel.opts.dwellMs = Math.max(dwellMs(), 1500);
  gt.sel.opts.snapPx = 60;
  gt.set(new Map([['left', a], ['right', b]]));
  a.onclick = () => onPick('left');
  b.onclick = () => onPick('right');
  handler = (s) => {
    const f = gt.step(s);
    if (f) {
      handler = null;
      onPick(f.id as 'left' | 'right');
    }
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

function showResults(medians: number[]) {
  const med = calibrator.errorMedian();
  const p80 = calibrator.errorP80();
  const cells = errorInCells(med);
  const verdict =
    cells < 0.5 ? 'Отличная точность.' : cells < 1.2 ? 'Хорошая точность.' : cells < 2.5 ? 'Средняя точность, игра поможет увеличением.' : 'Точность низкая, лучше откалибровать ещё раз.';
  const html =
    `<b>${verdict}</b><br>Ошибка: медиана ${Math.round(med)} px (${cells.toFixed(2)} клетки), 80% — ${Math.round(p80)} px.` +
    `<br>${modeText()}<br><small>Проверено точек: ${medians.length} из ${VALID_POINTS.length}` +
    (calibrator.selection && Number.isFinite(calibrator.selection.lopoMedian)
      ? ` · оценка карты: ${Math.round(calibrator.selection.lopoMedian)} px (полная модель дала бы ${Math.round(calibrator.selection.lopoFull)} px)`
      : '') +
    `</small>`;
  console.info('[calibration]', { medians, med, p80, cell: gameLayout().cell });
  (window as any).__calibration = { medians, med, p80, cell: gameLayout().cell };
  const testing = settings.test === 'accuracy';
  halvesScreen(
    html,
    testing ? ['Проверить точность', 'Посмотрите сюда'] : ['Играть', 'Посмотрите сюда'],
    ['Калибровать ещё раз', 'Посмотрите сюда'],
    (side) => (side === 'left' ? (testing ? runAccuracyTest() : showGame()) : runCalibration()),
  );
}

// ---------- доска ----------
const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

function buildBoard(S: number) {
  const board = el('div', 'board');
  board.style.width = board.style.height = `${S}px`;
  const squares = new Map<string, HTMLElement>();
  for (let r = 7; r >= 0; r--) {
    for (let f = 0; f < 8; f++) {
      const name = FILES[f] + (r + 1);
      const sq = el('div', `sq ${(r + f) % 2 ? 'l' : 'd'}`);
      sq.id = `sq-${name}`;
      sq.dataset.sq = name;
      if (r === 0 || f === 0) sq.append(el('span', 'coord', r === 0 ? FILES[f] + (f === 0 ? '1' : '') : String(r + 1)));
      squares.set(name, sq);
      board.append(sq);
    }
  }
  return { board, squares };
}

function setPiece(sq: HTMLElement, piece: { type: string; color: string } | undefined, size: number) {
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
  p.textContent = GLYPH[piece.type] + '︎';
  p.style.fontSize = `${Math.round(size * 0.78)}px`;
}

// ---------- экран: игра ----------
const BTN_LABEL: Record<string, string> = {
  confirm: 'Подтвердить', change: 'Изменить', cancel: 'Отменить выбор', back: 'Назад ко всей доске',
  pause: 'Пауза', resume: 'Продолжить', new: 'Новая игра',
  'promo-q': 'Ферзь ♛︎', 'promo-r': 'Ладья ♜︎', 'promo-b': 'Слон ♝︎', 'promo-n': 'Конь ♞︎',
};
const BTN_CLASS: Record<string, string> = { confirm: 'primary', resume: 'primary', new: 'primary', pause: 'small', back: 'small', cancel: 'small' };

let bot: Worker | null = null;
function getBot() {
  bot ??= new Worker(new URL('./game/bot.worker.ts', import.meta.url), { type: 'module' });
  return bot;
}

function askBotMove(fen: string, timeMs?: number): Promise<{ from: string; to: string; promotion?: string } | null> {
  const w = getBot();
  const id = Math.random();
  return new Promise((resolve) => {
    const on = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', on);
      resolve(e.data.move);
    };
    w.addEventListener('message', on);
    w.postMessage({ id, fen, level: timeMs ? 2 : settings.level, timeMs });
  });
}

// ---------- экран: игра плитками ----------
function showTilesGame() {
  cursorVisible = true;
  app.replaceChildren();
  const vw = innerWidth, vh = innerHeight;
  const pad = 16;
  const S = Math.floor(Math.min(vh - 2 * pad, vw * 0.44) / 8) * 8;
  const root = el('div', 'game');
  const viewport = el('div', 'viewport');
  Object.assign(viewport.style, { left: `${pad}px`, top: `${Math.round((vh - S) / 2)}px`, width: `${S}px`, height: `${S}px` });
  const { board, squares } = buildBoard(S);
  const svgNS = 'http://www.w3.org/2000/svg';
  const arrow = document.createElementNS(svgNS, 'svg');
  arrow.setAttribute('class', 'arrow');
  arrow.setAttribute('viewBox', '0 0 8 8');
  viewport.append(board, arrow);
  const side = el('div', 'tiles-side');
  Object.assign(side.style, { left: `${pad + S + 24}px`, top: `${pad}px`, width: `${vw - S - 24 - 2 * pad}px`, height: `${vh - 2 * pad}px` });
  const status = el('div', 'tiles-status');
  const grid = el('div', 'tiles-grid');
  const navRow = el('div', 'tiles-nav');
  side.append(status, grid, navRow);
  const banner = el('div', 'banner', 'Не вижу глаз — посмотрите на экран');
  banner.hidden = true;
  root.append(viewport, side, banner);
  app.append(root);

  const ctl = new GameController({ needsZoom: () => false, save: (pgn) => storage.set(SAVE_KEY, pgn) }, storage.get(SAVE_KEY) ?? undefined);
  const flow = new TileFlow(ctl);
  flow.speedLabel = settings.dwellMs ? `${settings.dwellMs} мс` : speed().label;
  (window as any).__game = ctl;
  (window as any).__flow = flow;
  const gt = new GazeTargets();
  gt.sel.opts.snapPx = 40;
  gt.sel.opts.switchMs = 250;
  // спокойный темп: после каждого шага пауза, повторный выбор только после перевода взгляда,
  // при потере глаз всё сбрасывается и после возвращения нужна секунда
  gt.sel.opts.refractoryMs = 1500;
  gt.sel.opts.rearm = true;
  gt.sel.opts.settleMs = 1000;
  gt.sel.opts.dwellMs = dwellMs();
  let tileById = new Map<string, Tile>();
  let pending: { id: string; x: number; y: number; features: number[][] }[] = [];
  let botBusy = false;
  let lastFocus: string | null = null;

  const sqCenter = (sq: string) => [FILES.indexOf(sq[0]) + 0.5, 8 - Number(sq[1]) + 0.5];
  function drawArrow(a?: { from: string; to: string }) {
    arrow.replaceChildren();
    if (!a) return;
    const [x1, y1] = sqCenter(a.from), [x2, y2] = sqCenter(a.to);
    const line = document.createElementNS(svgNS, 'line');
    Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => line.setAttribute(k, String(v)));
    line.setAttribute('class', 'arrow-line');
    const head = document.createElementNS(svgNS, 'circle');
    head.setAttribute('cx', String(x2));
    head.setAttribute('cy', String(y2));
    head.setAttribute('r', '0.22');
    head.setAttribute('class', 'arrow-head');
    arrow.append(line, head);
  }

  /** Подсветка на доске: что выбрано и на что сейчас смотрит игрок. */
  function highlight(focus: Tile | null) {
    const g = ctl.game;
    const kingSq = g.inCheck() ? g.findPiece({ type: 'k', color: g.turn() })[0] : null;
    const show = new Set(focus?.squares ?? []);
    const chosen = new Set<string>([flow.from ?? '', ctl.selected ?? '', ctl.dest ?? ''].filter(Boolean));
    for (const [name, sq] of squares) {
      setPiece(sq, g.get(name as any), S / 8);
      sq.classList.toggle('sel', chosen.has(name));
      sq.classList.toggle('peek', show.has(name));
      sq.classList.toggle('last', !!ctl.lastMove && (ctl.lastMove.from === name || ctl.lastMove.to === name));
      sq.classList.toggle('check', name === kingSq);
    }
    const confirmArrow = ctl.phase === 'confirm' && ctl.selected && ctl.dest ? { from: ctl.selected, to: ctl.dest } : undefined;
    drawArrow(focus?.arrow ?? confirmArrow);
  }

  const GL: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  function tileEl(t: Tile, cls: string) {
    const e = el('div', `tile ${cls} ${t.primary ? 'primary' : ''}`);
    e.id = `tile-${t.id.replace(':', '-')}`;
    if (t.glyph) e.append(el('div', 'tile-glyph', GL[t.glyph] + '\uFE0E'));
    e.append(el('div', 'tile-label', t.label));
    if (t.sub) e.append(el('div', 'tile-sub', t.sub));
    if (t.star) {
      e.classList.add('star');
      e.append(el('div', 'tile-star', '★ совет'));
    }
    e.onclick = () => onActivate(t.id, null);
    return e;
  }

  function render(force = true) {
    const { options, nav } = flow.tiles();
    grid.replaceChildren();
    navRow.replaceChildren();
    tileById = new Map();
    const map = new Map<string, HTMLElement>();
    for (const t of options) {
      const e = tileEl(t, 'opt');
      grid.append(e);
      map.set(t.id, e);
      tileById.set(t.id, t);
    }
    for (const t of nav) {
      const e = tileEl(t, 'nav');
      navRow.append(e);
      map.set(t.id, e);
      tileById.set(t.id, t);
    }
    grid.dataset.n = String(options.length);
    navRow.hidden = nav.length === 0;
    // одна понятная инструкция на каждом шаге
    const pieceName = (sq: string | null) => (sq ? `${NAME[ctl.game.get(sq as any)?.type ?? 'p']} ${sq}` : '');
    let stepText = '';
    let help = `Смотрите на плитку справа ${(dwellMs() / 1000).toFixed(1).replace('.', ',')} с, пока не заполнится кольцо. Доска только показывает.`;
    if (ctl.phase === 'piece') {
      if (flow.step === 'type') stepText = 'Шаг 1. Какой фигурой ходить?';
      else if (flow.step === 'piece') stepText = `Шаг 2. Какой ${flow.type ? NAME[flow.type].toLowerCase() : ''}? Он подсветится на доске.`;
      else stepText = `Шаг 3. Куда пойдёт ${pieceName(flow.from)}?`;
      if (flow.suggest && flow.step === 'type') help = 'Плитка со звёздочкой — совет, какой ход хороший. Можно выбрать любой другой.';
    } else if (ctl.phase === 'promo') stepText = 'Во что превратить пешку?';
    else if (ctl.phase === 'confirm') {
      stepText = `Шаг 4. Сделать ход ${ctl.selected}–${ctl.dest}?`;
      help = 'Посмотрите на зелёную «Подтвердить». «Назад» — выбрать другую клетку.';
    } else if (ctl.phase === 'bot') {
      stepText = 'Чёрные думают…';
      help = 'Подождите несколько секунд.';
    } else stepText = ctl.message;
    const last = ctl.game.history({ verbose: true }).at(-1);
    const lastText = last && last.color === 'b' && ctl.phase !== 'bot' ? `Чёрные: ${NAME[last.piece].toLowerCase()} на ${last.to}${last.captured ? ' со взятием' : ''}. ` : '';
    status.replaceChildren(el('div', 'tiles-step', lastText + stepText));
    status.append(el('small', '', help));
    gt.set(map, force);
    lastFocus = null;
    highlight(null);
    if (ctl.phase === 'bot' && !botBusy) askBot();
  }

  function onActivate(id: string, fire: DwellFire | null) {
    if (fire && fire.features.length) pending.push({ id, x: fire.center.x, y: fire.center.y, features: fire.features });
    if (id === 'back') pending = pending.slice(0, -2); // «Назад» и ошибочный выбор перед ним не учим
    if (id === 'new') pending = [];
    if (id === 'speed') {
      const sp = nextSpeed();
      gt.sel.opts.dwellMs = dwellMs();
      flow.speedLabel = sp.label;
      render();
      return;
    }
    const { moved } = flow.activate(id);
    if (id === 'confirm') {
      for (const p of pending) calibrator.addConfirmed(p.x, p.y, p.features);
      pending = [];
    }
    void moved;
    render();
  }

  async function askBot() {
    botBusy = true;
    const t0 = performance.now();
    const move = await askBotMove(ctl.game.fen());
    const wait = 700 - (performance.now() - t0);
    if (wait > 0) await sleep(wait);
    botBusy = false;
    if (move && ctl.phase === 'bot') ctl.applyBotMove(move);
    flow.restart();
    render();
    askSuggestion();
  }

  /** Совет для белых: бот быстро ищет хороший ход, плитки к нему отмечаются звёздочкой. */
  async function askSuggestion() {
    if (ctl.phase !== 'piece') return;
    const fen = ctl.game.fen();
    flow.suggest = null;
    const m = await askBotMove(fen, 1200);
    if (m && ctl.game.fen() === fen) {
      flow.suggest = { from: m.from, to: m.to };
      render(false); // те же плитки — не сбиваем уже набранное удержание
    }
  }

  render();
  askSuggestion();
  let lastState = '';
  handler = (s) => {
    const fire = gt.step(s);
    const st = gt.sel.state;
    if (st !== lastState) {
      lastState = st;
      side.classList.toggle('resting', st === 'resting');
      side.classList.toggle('lost', st === 'lost' || st === 'settling');
      banner.hidden = st !== 'lost' && st !== 'settling';
      banner.textContent =
        st === 'lost' ? 'Глаз не видно — ничего не выбирается. Посмотрите на экран, чтобы продолжить.' : 'Глаза снова видно. Продолжаем через секунду…';
      banner.classList.toggle('calm', st === 'settling');
    }
    const f = gt.sel.focused;
    if (f !== lastFocus) {
      lastFocus = f;
      highlight(f ? tileById.get(f) ?? null : null);
    }
    if (fire) onActivate(fire.id, fire);
  };
  addEventListener('resize', () => showTilesGame(), { once: true });
}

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
  panel.append(status, buttons);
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
    { needsZoom, save: (pgn) => storage.set(SAVE_KEY, pgn) },
    storage.get(SAVE_KEY) ?? undefined,
  );
  (window as any).__game = ctl;
  const gt = new GazeTargets();
  const btnEls = new Map<string, HTMLElement>();
  /** признаки подтверждённых взглядов до подтверждения хода */
  let pending: { kind: string; x: number; y: number; features: number[][] }[] = [];
  let botBusy = false;

  function place() {
    L = gameLayout();
    Object.assign(viewport.style, { left: `${L.boardX}px`, top: `${L.boardY}px`, width: `${L.S}px`, height: `${L.S}px` });
    board.style.width = board.style.height = `${L.S}px`;
    Object.assign(panel.style, { left: `${L.panelX}px`, top: `${L.boardY}px`, width: `${L.panelW}px`, height: `${L.S}px` });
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
      const e = el('div', `gbtn ${BTN_CLASS[b] ?? ''}`, BTN_LABEL[b] ?? b);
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
    status.append(el('small', '', `Точность ≈ ${errorInCells(calibrator.errorP80()).toFixed(1)} клетки · уровень бота ${settings.level}`));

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
      w.postMessage({ id, fen: ctl.game.fen(), level: settings.level });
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

  addEventListener('resize', () => {
    place();
    render();
  });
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
  Object.assign(panel.style, { left: `${L.panelX}px`, top: `${L.boardY}px`, width: `${L.panelW}px`, height: `${L.S}px` });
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
if (settings.mouse) {
  if (settings.test === 'accuracy') runAccuracyTest();
  else showGame();
} else showSetup();
