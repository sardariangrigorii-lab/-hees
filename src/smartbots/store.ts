import { validateFen } from 'chess.js';
import { LEVELS } from './levels';
import { PERSONAS } from './personas';
// Профиль, история, сохранённая партия и задания тренера (localStorage, всё в браузере).
import { START_RATING, type Rating } from './rating';
import type { StyleStats } from './mirror';
import type { Speed } from './bot';

export type ColorChoice = 'w' | 'b' | 'random';
export type TimeControl = 'none' | '10+5' | '5+3' | '3+2';
export type HelpMode = 'solo' | 'friendly';
export type Source = 'free' | 'assignment' | 'training';

export interface Moment {
  ply: number;
  fen: string;
  played: string;
  playedSan: string;
  best: string;
  bestSan: string;
  loss: number;
  text: string;
  motif: string;
}

export interface GameRecord {
  id: string;
  date: string;
  levelId: number;
  personaId: string;
  color: 'w' | 'b';
  time: TimeControl;
  help: HelpMode;
  /** Очки игрока: 1, 0.5, 0. */
  score: 0 | 0.5 | 1;
  resultText: string;
  rated: boolean;
  helpUsed: boolean;
  source: Source;
  assignmentId?: string;
  startFen: string | null;
  moves: string[];
  moments: Moment[];
  ratingBefore: number;
  ratingAfter: number;
  avgLoss: number | null;
}

export interface Profile {
  rating: Rating;
  ratedGames: number;
  history: GameRecord[];
  style: StyleStats;
  settings: { speed: Speed; softHand: boolean; ledMode: boolean };
  lastFree?: { levelId: number; personaId: string; color: ColorChoice; time: TimeControl; help: HelpMode };
  /** Сколько раз подряд персонаж выиграл у игрока и когда последний раз. */
  lossStreak: Record<string, { n: number; day: string }>;
  personaLastPlayed: Record<string, string>;
}

export interface Assignment {
  id: string;
  title: string;
  coach: string;
  comment?: string;
  type: 'series' | 'position';
  games: number;
  /** Сколько очков нужно набрать (0 — просто сыграть). */
  needPoints: number;
  level?: number;
  /** Относительно рейтинга ученика (если level не задан). */
  relative?: number;
  persona?: string; // id или 'any'
  color?: ColorChoice;
  time?: TimeControl;
  help?: boolean;
  fen?: string;
  deadline?: string;
}

export interface AssignmentProgress {
  id: string;
  levelId: number;
  personaOrder: string[];
  played: { gameId: string; score: 0 | 0.5 | 1 }[];
  status: 'active' | 'done' | 'failed';
  assignment: Assignment;
}

export interface SavedGame {
  id: string;
  levelId: number;
  personaId: string;
  color: 'w' | 'b';
  time: TimeControl;
  help: HelpMode;
  source: Source;
  assignmentId?: string;
  startFen: string | null;
  moves: string[];
  seed: number;
  clocks?: { w: number; b: number } | null;
  helpUsed: boolean;
  losses: (number | null)[];
  moments: Moment[];
  lastMoveSan?: string;
}

const KEY = 'smartbots-profile-v1';
const GAME_KEY = 'smartbots-game-v1';
const TASK_KEY = 'smartbots-tasks-v1';

function read<T>(k: string): T | null {
  try {
    const s = localStorage.getItem(k);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}
function write(k: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* приватный режим — играем без сохранения */
  }
}

export function newProfile(): Profile {
  return {
    rating: { ...START_RATING },
    ratedGames: 0,
    history: [],
    style: { moves: 0, counts: {} },
    settings: { speed: 'normal', softHand: false, ledMode: false },
    lossStreak: {},
    personaLastPlayed: {},
  };
}

export const loadProfile = (): Profile => ({ ...newProfile(), ...(read<Profile>(KEY) ?? {}) });
export const saveProfile = (p: Profile) => write(KEY, { ...p, history: p.history.slice(0, 100) });
export const loadGame = () => read<SavedGame>(GAME_KEY);
export const saveGame = (g: SavedGame | null) => write(GAME_KEY, g);
export const loadTasks = (): Record<string, AssignmentProgress> => read(TASK_KEY) ?? {};
export const saveTasks = (t: Record<string, AssignmentProgress>) => write(TASK_KEY, t);

export function encodeAssignment(a: Assignment): string {
  const json = JSON.stringify(a);
  return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeAssignment(s: string): Assignment | null {
  try {
    const b = s.replace(/-/g, '+').replace(/_/g, '/');
    const a = JSON.parse(decodeURIComponent(escape(atob(b)))) as Assignment;
    if (!a || typeof a.id !== 'string' || !a.id || typeof a.title !== 'string' || typeof a.coach !== 'string') return null;
    if (!['series','position'].includes(a.type) || !Number.isInteger(a.games) || a.games < 1 || a.games > 20) return null;
    if (!Number.isFinite(a.needPoints) || a.needPoints < 0 || a.needPoints > a.games) return null;
    if (a.level !== undefined && !LEVELS.some(l => l.id === a.level)) return null;
    if (a.persona !== undefined && a.persona !== 'any' && !PERSONAS.some(p => p.id === a.persona)) return null;
    if (a.relative !== undefined && !Number.isFinite(a.relative)) return null;
    if (a.color !== undefined && !['w','b','random'].includes(a.color)) return null;
    if (a.time !== undefined && !['none','10+5','5+3','3+2'].includes(a.time)) return null;
    if (a.help !== undefined && typeof a.help !== 'boolean') return null;
    if ([a.comment,a.deadline].some(v => v !== undefined && typeof v !== 'string')) return null;
    if (a.type === 'position' && (typeof a.fen !== 'string' || !validateFen(a.fen).ok)) return null;
    return a;
  } catch {
    return null;
  }
}

export const today = () => new Date().toISOString().slice(0, 10);
