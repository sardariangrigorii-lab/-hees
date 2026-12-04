// Звук для игрока, который не смотрит на текст: тихий щелчок при выборе, два тона при ходе,
// мягкий сигнал, когда соперник походил или кончился перерыв. Всё через WebAudio, без файлов.

let ctx: AudioContext | null = null;
let enabled = true;

/** Включить звук (и создать звуковой движок). Звать из нажатия «Старт»: браузер разрешает звук только после действия человека. */
export function unlockSound() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null; // звук недоступен — играем без него
  }
}

export function setSound(on: boolean) {
  enabled = on;
}

function tone(freq: number, startS: number, durS: number, vol = 0.08) {
  if (!enabled || !ctx) return;
  try {
    const t = ctx.currentTime + startS;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    // мягкое начало и конец — без резкого щелчка в динамике
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durS);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + durS + 0.02);
  } catch {
    /* без звука */
  }
}

/** выбор плитки или четверти */
export const soundPick = () => tone(880, 0, 0.07, 0.06);
/** ход подтверждён */
export const soundConfirm = () => { tone(660, 0, 0.12); tone(990, 0.1, 0.16); };
/** соперник походил */
export const soundOpponent = () => { tone(520, 0, 0.14, 0.07); tone(390, 0.13, 0.2, 0.07); };
/** перерыв окончен (20 секунд) */
export const soundBreakDone = () => { tone(600, 0, 0.18); tone(800, 0.2, 0.18); tone(1000, 0.4, 0.25); };
