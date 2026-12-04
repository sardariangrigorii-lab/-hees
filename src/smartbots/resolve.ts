// resolveOpponent (ТЗ 13.5): задание тренера → реванш → ручной выбор → рекомендация.
import { LEVELS, nearestLevel } from './levels';
import { PERSONAS } from './personas';
import type { AssignmentProgress, ColorChoice, HelpMode, Profile, Source, TimeControl } from './store';

export interface Opponent {
  levelId: number;
  personaId: string;
  color: ColorChoice;
  time: TimeControl;
  help: HelpMode;
  /** Поля, которые задал тренер: ученик их не меняет. */
  locks: ('level' | 'persona' | 'color' | 'time' | 'help')[];
  source: Source;
  assignmentId?: string;
  startFen?: string | null;
}

export interface ResolveCtx {
  profile: Profile;
  task?: AssignmentProgress;
  rematch?: Opponent;
  manual?: Partial<Opponent>;
  today: string;
}

/** Фиксируем уровень и порядок персонажей в начале задания, чтобы серия была сравнимой. */
export function startAssignment(task: AssignmentProgress['assignment'], profile: Profile): AssignmentProgress {
  const levelId = task.level ?? nearestLevel(profile.rating.r + (task.relative ?? 0)).id;
  const personaOrder = !task.persona || task.persona === 'any'
    ? PERSONAS.filter((p) => p.id !== 'mirror').map((p) => p.id)
    : [task.persona];
  return { id: task.id, levelId, personaOrder, played: [], status: 'active', assignment: task };
}

export function recommendPersona(profile: Profile, day: string): string {
  const candidates = PERSONAS.filter((p) => p.id !== 'mirror' || profile.style.moves >= 30);
  const blocked = (id: string) => (profile.lossStreak[id]?.n ?? 0) >= 3 && profile.lossStreak[id]?.day === day;
  const ok = candidates.filter((p) => !blocked(p.id));
  const list = ok.length ? ok : candidates;
  // давно не игранный (или ни разу) — первым
  return list
    .map((p) => ({ id: p.id, last: profile.personaLastPlayed[p.id] ?? '' }))
    .sort((a, b) => (a.last < b.last ? -1 : a.last > b.last ? 1 : 0))[0].id;
}

export function resolveOpponent(ctx: ResolveCtx): Opponent {
  const { profile, task } = ctx;
  if (task && task.status === 'active') {
    const a = task.assignment;
    const n = task.played.length;
    const locks: Opponent['locks'] = ['level'];
    if (a.persona && a.persona !== 'any') locks.push('persona');
    if (a.color) locks.push('color');
    if (a.time) locks.push('time');
    if (a.help !== undefined) locks.push('help');
    return {
      levelId: task.levelId,
      personaId: task.personaOrder[n % task.personaOrder.length],
      color: a.color ?? (n % 2 === 0 ? 'w' : 'b'),
      time: a.time ?? 'none',
      help: a.help ? 'friendly' : 'solo',
      locks,
      source: 'assignment',
      assignmentId: a.id,
      startFen: a.type === 'position' ? a.fen ?? null : null,
    };
  }
  if (ctx.rematch) return { ...ctx.rematch };
  const last = profile.lastFree;
  const rec = nearestLevel(profile.rating.r);
  const base: Opponent = {
    levelId: rec.id,
    personaId: recommendPersona(profile, ctx.today),
    color: last ? (profile.history[0]?.color === 'w' ? 'b' : 'w') : 'w',
    time: last?.time ?? 'none',
    help: last?.help ?? 'friendly',
    locks: [],
    source: 'free',
  };
  if (ctx.manual) {
    const m = { ...base, ...ctx.manual };
    if (!LEVELS.some((l) => l.id === m.levelId)) m.levelId = base.levelId;
    return m;
  }
  return base;
}

export function taskProgressText(t: AssignmentProgress): string {
  const pts = t.played.reduce((s, g) => s + g.score, 0);
  const a = t.assignment;
  const games = `${t.played.length} из ${a.games} партий`;
  return a.needPoints > 0 ? `${games}, очков ${pts} из ${a.needPoints} нужных` : games;
}

/** Пересчитать статус задания после партии. */
export function applyTaskResult(t: AssignmentProgress, gameId: string, score: 0 | 0.5 | 1): AssignmentProgress {
  const played = [...t.played, { gameId, score }];
  const pts = played.reduce((s, g) => s + g.score, 0);
  const a = t.assignment;
  let status: AssignmentProgress['status'] = 'active';
  if (a.needPoints > 0 && pts >= a.needPoints) status = 'done';
  else if (played.length >= a.games) status = a.needPoints > 0 ? 'failed' : 'done';
  return { ...t, played, status };
}
