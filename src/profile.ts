// Профиль игрока: всё, что игра подобрала или игрок выбрал, хранится в браузере
// и действует в следующий раз. Помощник может поменять любую настройку на паузе.

export type InputPref = 'auto' | 'eyes' | 'head';
/** размер плиток: 6 на экране (2×3), 4 (2×2) или по одной с листанием */
export type TileSize = 6 | 4 | 1;
export type Hints = 'off' | 'star' | 'coach';
export type Side = 'right' | 'left';
/** как выбирать плитку: следить за движущейся точкой или держать взгляд */
export type SelectMode = 'pursuit' | 'dwell';

export interface Profile {
  input: InputPref;
  /** что намерила автонастройка: двигается ли голова */
  headMoves: boolean | null;
  size: TileSize;
  /** выбрал ли размер игрок сам (тогда автонастройка его не меняет) */
  sizeManual: boolean;
  speed: 'slow' | 'mid' | 'fast';
  level: 1 | 2 | 3;
  hints: Hints;
  threats: boolean;
  blink: boolean;
  side: Side;
  breakMin: number;
  select: SelectMode;
  /** строгость выбора слежением (подстраивается сама): порог совпадения и время удержания */
  purMin: number;
  purHold: number;
  /** «Пауза»/«Назад» у краёв: порог совпадения и допуск по вертикали (из калибровки) */
  edgeMin: number;
  edgeFlat: number;
  /** шаг «свет вдоль края» уже пройден */
  edgeTuned?: boolean;
  /** скорость огонька по рамке: спокойно 140 px/с или обычно 200 px/с (быстрее не бывает) */
  light?: 'calm' | 'normal';
  /** время до выбора, заданное игроком (мс); не задано — подстраивается само */
  holdManual?: number;
  /** за кого играть в следующей партии и за кого идёт текущая */
  color: 'w' | 'b';
  playing: 'w' | 'b';
  /** звук: тихий щелчок при выборе, тон при ходе и ответе соперника */
  sound: 'on' | 'off';
}

export const DEFAULT_PROFILE: Profile = {
  input: 'auto',
  headMoves: null,
  size: 6,
  sizeManual: false,
  speed: 'mid',
  level: 2,
  hints: 'star',
  threats: true,
  blink: false,
  side: 'right',
  breakMin: 15,
  select: 'pursuit',
  purMin: 0.68,
  purHold: 500,
  edgeMin: 0.65,
  edgeFlat: 0.7,
  color: 'w',
  playing: 'w',
  sound: 'on',
};

const KEY = 'chess-gaze-profile';

function readStore(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function writeStore(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* приватный режим: без сохранения */
  }
}

export function loadProfile(): Profile {
  const p: Profile = { ...DEFAULT_PROFILE };
  try {
    Object.assign(p, JSON.parse(readStore(KEY) ?? '{}'));
  } catch {
    /* испорченная запись — по умолчанию */
  }
  // перенос старых отдельных настроек
  const oldSpeed = readStore('chess-gaze-speed');
  if (oldSpeed && !readStore(KEY)) p.speed = oldSpeed as Profile['speed'];
  if (![6, 4, 1].includes(p.size)) p.size = 6;
  if (![1, 2, 3].includes(p.level)) p.level = 2;
  // всегда слежение за светом: со старым сохранённым «удержанием взгляда» доска не делилась на четверти
  p.select = 'pursuit';
  if (p.color !== 'b') p.color = 'w';
  if (p.playing !== 'b') p.playing = 'w';
  if (!(p.purMin >= 0.55 && p.purMin <= 0.72)) p.purMin = 0.68; // живой взгляд с веб-камеры редко даёт больше
  if (!(p.purHold >= 400 && p.purHold <= 900)) p.purHold = 500;
  if (p.light !== 'calm') p.light = 'normal';
  if (p.sound !== 'off') p.sound = 'on';
  // испорченные значения из старых версий — по умолчанию
  if (!['off', 'star', 'coach'].includes(p.hints)) p.hints = DEFAULT_PROFILE.hints;
  if (p.side !== 'left') p.side = 'right';
  if (!['auto', 'eyes', 'head'].includes(p.input)) p.input = 'auto';
  if (!['slow', 'mid', 'fast'].includes(p.speed)) p.speed = 'mid';
  if (!(p.breakMin >= 5 && p.breakMin <= 120)) p.breakMin = 15;
  for (const k of ['threats', 'blink', 'sizeManual'] as const) if (typeof p[k] !== 'boolean') p[k] = DEFAULT_PROFILE[k];
  if (p.headMoves !== true && p.headMoves !== false) p.headMoves = null;
  if (p.holdManual !== undefined && ![500, 800, 1200].includes(p.holdManual)) delete p.holdManual;
  if (!(p.edgeMin >= 0.6 && p.edgeMin <= 0.7)) p.edgeMin = 0.65; // живой взгляд у краёв экрана редко даёт больше
  if (!(p.edgeFlat >= 0.7 && p.edgeFlat <= 0.8)) p.edgeFlat = 0.7;
  return p;
}

export function saveProfile(p: Profile) {
  writeStore(KEY, JSON.stringify(p));
}

export const SPEEDS = [
  { id: 'slow', label: 'медленно', ms: 2500 },
  { id: 'mid', label: 'средне', ms: 2000 },
  { id: 'fast', label: 'быстро', ms: 1300 },
] as const;

export const LEVEL_LABEL: Record<number, string> = { 1: 'новичок', 2: 'любитель', 3: 'сильный' };
export const HINTS_LABEL: Record<Hints, string> = { off: 'нет', star: '★ совет', coach: 'обучение' };
export const SIZE_LABEL: Record<TileSize, string> = { 6: '6 на экране', 4: '4 крупные, доска по четвертям', 1: '2 самые крупные, доска по четвертям' };

// ---------- история партий ----------
export interface GameRecord {
  date: string;
  result: 'win' | 'loss' | 'draw' | 'stopped';
  moves: number;
  level: number;
  good?: number;
  inaccurate?: number;
  mistakes?: number;
}

const HISTORY_KEY = 'chess-gaze-history';

export function loadHistory(): GameRecord[] {
  try {
    const h = JSON.parse(readStore(HISTORY_KEY) ?? '[]');
    return Array.isArray(h) ? h : [];
  } catch {
    return [];
  }
}

export function addGame(r: GameRecord) {
  const h = loadHistory();
  h.push(r);
  while (h.length > 200) h.shift();
  writeStore(HISTORY_KEY, JSON.stringify(h));
}

/** Сколько побед подряд на этом уровне (с конца истории, прерванные партии не считаются). */
export function winStreak(h: GameRecord[], level: number): number {
  let n = 0;
  for (let i = h.length - 1; i >= 0; i--) {
    const g = h[i];
    if (g.result === 'stopped') continue;
    if (g.result === 'win' && g.level === level) n++;
    else break;
  }
  return n;
}

export function summary(h: GameRecord[]) {
  const done = h.filter((g) => g.result !== 'stopped');
  return {
    games: done.length,
    wins: done.filter((g) => g.result === 'win').length,
    draws: done.filter((g) => g.result === 'draw').length,
    best: done.filter((g) => g.result === 'win').reduce((m, g) => Math.max(m, g.level), 0),
  };
}

/** Убрать последнюю запись (партию продолжили после «Вернуть ход»). */
export function removeLastGame() {
  const h = loadHistory();
  h.pop();
  writeStore(HISTORY_KEY, JSON.stringify(h));
}
