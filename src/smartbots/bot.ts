// Выбор хода бота (ТЗ 10.4): книга → «модель человека» → характер → предохранитель → пауза.
import { Chess, type Move } from 'chess.js';
import type { Engine, PvLine } from './engine';
import { isEndgame, moveFacts, type MoveFacts } from './features';
import { humanParams, levelById, type Level } from './levels';
import { pickLine, type Feature, type Persona } from './personas';
import { gaussian, mulberry32, weightedPick } from './rng';

export type Speed = 'fast' | 'normal' | 'alive';

export interface BotConfig {
  levelId: number;
  persona: Persona;
  seed: number;
  playerElo: number;
  speed: Speed;
  /** «Мягкая рука» (ТЗ 7.3): по умолчанию выключена. */
  softHand: boolean;
  /** Для Зеркала: веса и книга из партий игрока. */
  weightsOverride?: Partial<Record<Feature, number>>;
  bookOverride?: string[];
}

export interface GameState {
  fen: string;
  /** Ходы в UCI от стартовой позиции партии. */
  history: string[];
  /** true — партия идёт от обычной начальной расстановки (можно пользоваться книгой). */
  fromStart: boolean;
  botClockMs?: number | null;
  botClockInitialMs?: number | null;
}

export interface Candidate {
  uci: string;
  san: string;
  cp: number;
  loss: number;
  p: number;
  facts?: MoveFacts;
}

export interface BotMove {
  uci: string;
  san: string;
  thinkMs: number;
  line: string | null;
  resign: boolean;
  offerDraw: boolean;
  /** Оценка позиции после хода с точки зрения бота (сп). */
  evalCp: number;
  source: 'book' | 'human' | 'human+sf' | 'sf' | 'random';
  effectiveElo: number;
  candidates: Candidate[];
}

export const toUci = (m: Pick<Move, 'from' | 'to' | 'promotion'>) => `${m.from}${m.to}${m.promotion ?? ''}`;

function softmax(scores: number[]): number[] {
  const mx = Math.max(...scores);
  const e = scores.map((s) => Math.exp(s - mx));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / sum);
}

/** Оставить ходы, покрывающие topP вероятности (не меньше одного). */
export function applyTopP(ps: number[], topP: number): number[] {
  if (topP >= 1) return ps;
  const idx = ps.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0]);
  const keep = new Set<number>();
  let acc = 0;
  for (const [p, i] of idx) {
    keep.add(i);
    acc += p;
    if (acc >= topP) break;
  }
  const out = ps.map((p, i) => (keep.has(i) ? p : 0));
  const s = out.reduce((a, b) => a + b, 0);
  return out.map((p) => p / s);
}

export class SmartBot {
  readonly level: Level;
  private rnd: () => number;
  private softAdj = 0;
  private botMoves = 0;
  private lowEvalStreak = 0;
  private tilt = 0;
  private lastLineAt = -10;
  private lastDrawOfferPly = -100;
  private prevEval: number | null = null;

  constructor(private engine: Engine, readonly cfg: BotConfig) {
    this.level = levelById(cfg.levelId);
    this.rnd = mulberry32(cfg.seed);
  }

  get softHandActive(): boolean {
    return this.cfg.softHand && this.softAdj !== 0;
  }

  /** Средняя фактическая сила бота за партию (для рейтинга, ТЗ 7.3). */
  effectiveElo(): number {
    return this.level.targetElo + this.softAdj;
  }

  private bookMove(state: GameState): string | null {
    if (!state.fromStart || state.history.length >= 12) return null;
    const book = this.cfg.bookOverride ?? this.cfg.persona.book;
    const prefix = state.history.join(' ');
    const next: string[] = [];
    for (const line of book) {
      const mv = line.split(' ');
      if (mv.length <= state.history.length) continue;
      if (mv.slice(0, state.history.length).join(' ') === prefix) next.push(mv[state.history.length]);
    }
    if (!next.length) return null;
    return next[Math.floor(this.rnd() * next.length)];
  }

  private thinkMs(opts: { fast: boolean; entropy: number; attack: boolean; state: GameState }): number {
    const [lo, hi] = this.level.thinkSec;
    let sec: number;
    if (opts.fast) sec = 0.8 + this.rnd() * 0.7;
    else {
      const base = (lo + hi) / 2;
      sec = base * (0.5 + opts.entropy);
      sec *= Math.exp(0.35 * gaussian(this.rnd));
      if (this.rnd() < 0.05) sec *= 2;
      sec = Math.max(lo * 0.6, Math.min(hi * 1.3, sec));
    }
    const p = this.cfg.persona;
    sec *= opts.attack && p.attackThinkMul ? p.attackThinkMul : p.thinkMul;
    sec *= { fast: 0.3, normal: 1, alive: 1.5 }[this.cfg.speed];
    if (state_hasClock(opts.state)) sec = Math.min(sec, (opts.state.botClockMs as number) / 1000 / 20);
    return Math.round(Math.max(0.4, sec) * 1000);
  }

  private updateSoftHand(evalCp: number, ply: number) {
    if (!this.cfg.softHand || this.level.targetElo > 2000) return;
    if (ply < 30 || this.botMoves % 3 !== 0) return;
    if (evalCp > 500) this.softAdj = Math.max(-200, this.softAdj - 50);
    else if (evalCp < -400) this.softAdj = Math.min(100, this.softAdj + 50);
  }

  private line(ev: Parameters<typeof pickLine>[1], force = false): string | null {
    if (!force && this.botMoves - this.lastLineAt < 3) return null;
    const l = pickLine(this.cfg.persona, ev, this.rnd);
    if (l) this.lastLineAt = this.botMoves;
    return l;
  }

  startLine(): string | null {
    return pickLine(this.cfg.persona, 'start', this.rnd);
  }

  endLine(result: 'botWins' | 'botLoses' | 'draw'): string | null {
    return pickLine(this.cfg.persona, result, this.rnd);
  }

  playerBlunderLine(): string | null {
    return this.line('playerBlunder');
  }

  /** Принимает ли бот ничью (ТЗ, таблица персонажей). */
  acceptsDraw(evalForBot: number, ply: number): boolean {
    const pol = this.cfg.persona.drawPolicy;
    if (pol === 'never') return false;
    if (evalForBot < -150) return true;
    if (pol === 'offer') return ply >= 40 && Math.abs(evalForBot) <= 50;
    return ply >= 80 && Math.abs(evalForBot) <= 30;
  }

  async getMove(state: GameState): Promise<BotMove> {
    const chess = new Chess(state.fen);
    const legal = chess.moves({ verbose: true });
    if (!legal.length) throw new Error('Нет ходов');
    const ply = state.history.length;
    const lastTo = state.history.length ? state.history[state.history.length - 1].slice(2, 4) : undefined;
    const byUci = new Map(legal.map((m) => [toUci(m), m]));
    this.botMoves++;

    const finish = (uci: string, cp: number, source: BotMove['source'], thinkMs: number, candidates: Candidate[], facts?: MoveFacts): BotMove => {
      const m = byUci.get(uci) ?? legal[0];
      this.updateSoftHand(cp, ply);
      // эмоции: резкое ухудшение → «расстроился» на 3 хода (Тигра, Турбо)
      if (this.prevEval !== null && cp - this.prevEval < -200 && ['tigra', 'turbo'].includes(this.cfg.persona.id)) this.tilt = 3;
      else if (this.tilt > 0) this.tilt--;
      this.prevEval = cp;
      const canResign = this.cfg.persona.resignPolicy === 'standard' && this.level.id >= 9;
      this.lowEvalStreak = cp < -700 ? this.lowEvalStreak + 1 : 0;
      const resign = canResign && this.lowEvalStreak >= 3;
      let offerDraw = false;
      if (this.cfg.persona.drawPolicy === 'offer' && ply >= 60 && Math.abs(cp) <= 50 && ply - this.lastDrawOfferPly >= 20) {
        offerDraw = true;
        this.lastDrawOfferPly = ply;
      }
      let line: string | null = null;
      if (resign) line = this.line('resign', true);
      else if (facts?.features.sacrifice) line = this.line('sacrifice');
      else if (/[+#]/.test(m.san) && this.rnd() < 0.35) line = this.line('check');
      return { uci: toUci(m), san: m.san, thinkMs, line, resign, offerDraw, evalCp: cp, source, effectiveElo: this.effectiveElo(), candidates };
    };

    // 1. Дебютная книга
    const book = this.bookMove(state);
    if (book && byUci.has(book)) {
      return finish(book, 0, 'book', this.thinkMs({ fast: true, entropy: 0, attack: false, state }), []);
    }
    // Единственный ход — быстро
    if (legal.length === 1) {
      const a = await this.engine.analyse(state.fen, { depth: 6, multiPv: 1 });
      return finish(toUci(legal[0]), a.lines[0]?.cp ?? 0, 'human', this.thinkMs({ fast: true, entropy: 0, attack: false, state }), []);
    }

    // 2. Уровни 17–20: Stockfish
    if (this.level.brain === 'sf-elo' || this.level.brain === 'sf-max') {
      const a = await this.engine.analyse(state.fen, this.level.brain === 'sf-max'
        ? { movetime: 1000, multiPv: 1 }
        : { movetime: 500, multiPv: 1, limitElo: this.level.targetElo });
      const uci = byUci.has(a.bestmove) ? a.bestmove : toUci(legal[0]);
      const attack = /[+#]/.test(byUci.get(uci)?.san ?? '');
      return finish(uci, a.lines[0]?.cp ?? 0, 'sf', this.thinkMs({ fast: false, entropy: 0.5, attack, state }), []);
    }

    // 3. «Модель человека» нужной силы
    let elo = this.effectiveElo();
    if (state_hasClock(state) && (state.botClockMs as number) < 0.1 * (state.botClockInitialMs as number)) elo -= 150;
    const hp = humanParams(elo);
    const a = await this.engine.analyse(state.fen, { depth: hp.depth, multiPv: hp.multiPv });
    const lines: PvLine[] = a.lines.filter((l) => byUci.has(l.move));
    if (!lines.length) return finish(toUci(legal[0]), 0, 'human', 1000, []);
    const best = Math.max(...lines.map((l) => l.cp));
    const persona = this.cfg.persona;
    const weights = this.cfg.weightsOverride ?? persona.weights;
    const lowness = Math.max(0, Math.min(1, (1600 - elo) / 1300));
    let T = this.level.temperature * persona.temperatureMul * (this.tilt > 0 ? 1.15 : 1);
    if (persona.openingTemperatureMul && ply < 20) T *= persona.openingTemperatureMul;
    const cands: Candidate[] = lines.map((l) => {
      const m = byUci.get(l.move)!;
      const loss = Math.min(2000, best - l.cp);
      const facts = moveFacts(chess, m, loss, persona.sacToleranceCp, lastTo);
      let prior = 0;
      if (facts.features.capture) prior += 0.8 * lowness;
      if (facts.features.check) prior += 0.5 * lowness;
      if (facts.backward) prior -= 0.4 * lowness;
      if (facts.recapture) prior += 1.0;
      let style = 0;
      for (const [k, w] of Object.entries(weights)) style += (w ?? 0) * facts.features[k as Feature];
      const score = -loss / (hp.tauCp * T) + prior + style;
      return { uci: l.move, san: m.san, cp: l.cp, loss, p: score, facts };
    });
    let ps = softmax(cands.map((c) => c.p));
    ps = applyTopP(ps, this.level.topP);
    cands.forEach((c, i) => (c.p = ps[i]));

    // Новичкам — без раннего мата (режим «Без нервов», ТЗ 4)
    const gentle = this.level.id <= 4 && this.cfg.playerElo < 600 && ply < 30;
    const pool = gentle && cands.some((c) => !c.san.includes('#')) ? cands.filter((c) => !c.san.includes('#')) : cands;

    let chosen: Candidate;
    let source: BotMove['source'] = 'human';
    const plannedRandom = this.rnd() < this.level.randomMoveRate;
    if (plannedRandom) {
      const ok = pool.filter((c) => c.loss < 900);
      chosen = ok.length ? ok[Math.floor(this.rnd() * ok.length)] : pool[0];
      source = 'random';
    } else if (this.level.sfBlend > 0 && this.rnd() < this.level.sfBlend) {
      const plausible = pool.filter((c) => c.p >= 0.03);
      chosen = (plausible.length ? plausible : pool).reduce((a, b) => (b.cp > a.cp ? b : a));
      source = 'human+sf';
    } else {
      const live = pool.filter((c) => c.p > 0);
      chosen = weightedPick(live, live.map((c) => c.p), this.rnd);
    }

    // 4. Предохранитель
    if (!plannedRandom && this.level.guardCp !== null) {
      let limit = this.level.guardCp;
      if (persona.endgameGuardMul && isEndgame(chess)) limit *= persona.endgameGuardMul;
      const allowed = (c: Candidate) => c.loss <= (c.facts?.features.sacrifice ? Math.max(limit, persona.sacToleranceCp) : limit);
      if (!allowed(chosen)) {
        const ok = pool.filter((c) => allowed(c) && c.p > 0);
        const ok2 = ok.length ? ok : pool.filter(allowed);
        chosen = ok2.length ? weightedPick(ok2, ok2.map((c) => c.p + 1e-6), this.rnd) : pool.reduce((x, y) => (y.cp > x.cp ? y : x));
      }
    }

    // 5. Время «на подумать»
    const live = cands.filter((c) => c.p > 0);
    const H = -live.reduce((s, c) => s + c.p * Math.log(c.p), 0);
    const entropy = live.length > 1 ? Math.min(1, H / Math.log(live.length)) : 0;
    const fast = !!chosen.facts?.recapture && chosen.loss < 30;
    const attack = !!(chosen.facts && (chosen.facts.features.check || chosen.facts.features.king_zone));
    return finish(chosen.uci, chosen.cp, source, this.thinkMs({ fast, entropy, attack, state }), cands, chosen.facts);
  }
}

function state_hasClock(s: GameState): boolean {
  return typeof s.botClockMs === 'number' && typeof s.botClockInitialMs === 'number' && s.botClockInitialMs > 0;
}
