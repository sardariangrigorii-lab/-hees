// Обёртка над UCI-движком (Stockfish 19 lite в Web Worker). Интерфейс Engine позволяет
// подставить другой движок (Maia-3, тестовый) без переделки остального кода.

export interface PvLine {
  move: string;
  /** Оценка с точки зрения стороны, которая ходит, в сантипешках (мат — ±(30000 − 10·n)). */
  cp: number;
  mate?: number;
  pv: string[];
}

export interface Analysis {
  lines: PvLine[];
  bestmove: string;
}

export interface AnalyseOpts {
  depth?: number;
  movetime?: number;
  multiPv?: number;
  searchMoves?: string[];
  /** Ограничение силы через UCI_Elo (1320–3190). null — полная сила. */
  limitElo?: number | null;
}

export interface Engine {
  analyse(fen: string, opts: AnalyseOpts): Promise<Analysis>;
  dispose?(): void;
}

export const MATE = 30000;

export function parseInfo(line: string): (PvLine & { multipv: number; depth: number }) | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  const tok = line.split(' ');
  const get = (k: string) => {
    const i = tok.indexOf(k);
    return i >= 0 ? tok[i + 1] : undefined;
  };
  const si = tok.indexOf('score');
  if (si < 0) return null;
  const kind = tok[si + 1];
  const val = Number(tok[si + 2]);
  if (tok[si + 3] === 'lowerbound' || tok[si + 3] === 'upperbound') return null;
  const pvIdx = tok.indexOf('pv');
  const pv = tok.slice(pvIdx + 1).filter(Boolean);
  const cp = kind === 'mate' ? (val > 0 ? MATE - 10 * val : -MATE - 10 * val) : val;
  return {
    multipv: Number(get('multipv') ?? 1),
    depth: Number(get('depth') ?? 0),
    move: pv[0],
    cp,
    mate: kind === 'mate' ? val : undefined,
    pv,
  };
}

export class UciWorkerEngine implements Engine {
  private worker: Worker;
  private queue: Promise<unknown> = Promise.resolve();
  private listener: ((line: string) => void) | null = null;
  private ready: Promise<void>;
  private failed: Error | null = null;
  private rejectPending: ((reason: Error) => void) | null = null;
  get unavailable() { return this.failed !== null; }

  private fail(reason: Error) {
    this.failed = reason;
    this.rejectPending?.(reason);
    this.worker.terminate();
  }

  constructor(url: string) {
    this.worker = new Worker(url);
    this.worker.onmessage = (e: MessageEvent) => {
      const text = String(e.data);
      for (const line of text.split('\n')) if (line) this.listener?.(line);
    };
    this.worker.onerror = () => this.fail(new Error('Stockfish не загрузился'));
    this.ready = this.cmdWait('uci', (l) => l === 'uciok').then(() => this.cmdWait('isready', (l) => l === 'readyok'));
    void this.ready.catch(() => undefined);
  }

  private cmdWait(cmd: string, done: (l: string) => boolean, onLine?: (l: string) => void): Promise<void> {
    if (this.failed) return Promise.reject(this.failed);
    return new Promise((resolve,reject) => {
      const timeout = setTimeout(() => this.fail(new Error('Stockfish не ответил вовремя')), 30000);
      const clear = () => { clearTimeout(timeout); this.listener = null; this.rejectPending = null; };
      this.rejectPending = reason => { clear(); reject(reason); };
      this.listener = (l) => {
        onLine?.(l);
        if (done(l)) {
          clear();
          resolve();
        }
      };
      this.worker.postMessage(cmd);
    });
  }

  analyse(fen: string, opts: AnalyseOpts): Promise<Analysis> {
    const job = this.queue.then(async () => {
      await this.ready;
      const send = (c: string) => this.worker.postMessage(c);
      send(`setoption name MultiPV value ${opts.multiPv ?? 1}`);
      if (opts.limitElo) {
        send('setoption name UCI_LimitStrength value true');
        send(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, Math.round(opts.limitElo)))}`);
      } else {
        send('setoption name UCI_LimitStrength value false');
      }
      send(`position fen ${fen}`);
      const lines = new Map<number, PvLine & { depth: number }>();
      let bestmove = '';
      const go = ['go'];
      if (opts.depth) go.push('depth', String(opts.depth));
      if (opts.movetime) go.push('movetime', String(opts.movetime));
      if (!opts.depth && !opts.movetime) go.push('depth', '10');
      if (opts.searchMoves?.length) go.push('searchmoves', ...opts.searchMoves);
      await this.cmdWait(go.join(' '), (l) => l.startsWith('bestmove'), (l) => {
        if (l.startsWith('bestmove')) bestmove = l.split(' ')[1];
        const info = parseInfo(l);
        if (info) {
          const prev = lines.get(info.multipv);
          if (!prev || info.depth >= prev.depth) lines.set(info.multipv, info);
        }
      });
      const sorted = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => ({ move: v.move, cp: v.cp, mate: v.mate, pv: v.pv }));
      return { lines: sorted, bestmove: bestmove === '(none)' ? '' : bestmove };
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  dispose() {
    this.worker.terminate();
  }
}
