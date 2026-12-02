// A selection needs repeated observations on the same target.
export const MAX_SAMPLE_GAP_MS = 540;
export const GUARD_MARGIN_PX = 40;
export const GUARD_RELEASE_MS = 300;

// Allow a short gap only between two usable observations. Cap its contribution
// so intermittent video takes longer to establish a fixation than continuous video.
function observedInterval(gap,interrupted){
  return interrupted ? Math.min(gap/2,80) : gap;
}

export class ObservationClock {
  constructor(){this.reset();}
  reset(){this.last=null;this.elapsed=0;this.samples=0;this.interrupted=false;}
  observe(valid,now){
    if(this.last!==null && now-this.last>MAX_SAMPLE_GAP_MS)this.reset();
    if(!valid){this.interrupted=true;return 0;}
    const credit=this.last===null?0:observedInterval(now-this.last,this.interrupted);
    this.last=now;this.elapsed+=credit;this.samples++;this.interrupted=false;
    return credit;
  }
}

export class GazeHold {
  constructor() {
    this.guard = null;
    this.reset();
  }
  reset() {
    this.id = null;
    this.entered = 0;
    this.held = 0;
    this.samples = 0;
    this.last = null;
    this.absent = null;
    this.interrupted = false;
    this.challenger = null;
    this.settled = false;
  }
  // Noise alone must not release the guard: require a clear move away from the
  // last target, by at least the gaze uncertainty, held for a moment.
  afterAction(rect, margin = GUARD_MARGIN_PX) {
    this.reset();
    this.guard = {rect, outside: 0, last: null, margin: Math.max(GUARD_MARGIN_PX, Math.min(margin || 0, 140))};
  }
  missingFrame(now) {
    if(this.guard)this.guard.interrupted=true;
    if(this.last!==null && now-this.last>=230)this.reset();
    this.interrupted=true;
  }
  pause(now) {
    if (this.guard) this.guard.last = null;
    this.last = null;
    this.absent ??= now;
    if (now - this.absent >= 230) this.reset();
  }
  update(hit, point, now) {
    if (this.guard) {
      const g = this.guard, r = g.rect;
      const m = g.margin ?? GUARD_MARGIN_PX;
      const inside = pad => point.x >= r.left - pad && point.x <= r.right + pad && point.y >= r.top - pad && point.y <= r.bottom + pad;
      // Leaving counts when the estimate is clearly away, or already on another target.
      if (inside(5) || (inside(m) && !hit)) {
        g.outside = 0;
        g.last = null;
      } else {
        const gap=g.last===null?Infinity:now-g.last;
        if(gap <= (g.interrupted?230:MAX_SAMPLE_GAP_MS))g.outside+=observedInterval(gap,g.interrupted);
        else g.outside=0;
        g.last = now;
      }
      g.interrupted=false;
      if (g.outside < GUARD_RELEASE_MS) return {progress: 0, guarded: true};
      this.guard = null;
    }
    if (!hit) {
      this.pause(now);
      return {progress: 0};
    }
    if (this.last !== null && now - this.last > (this.interrupted?230:MAX_SAMPLE_GAP_MS)) this.reset();
    if (this.absent !== null && now - this.absent >= 230) this.reset();
    if (this.settled && hit.id !== this.id) {
      if (this.challenger?.id !== hit.id) this.challenger = {id: hit.id, since: now};
      this.last = null;
      if (now - this.challenger.since < 170) return {progress: 0};
    } else this.challenger = null;
    if (hit.id !== this.id) {
      this.reset();
      this.id = hit.id;
    }
    const delta = this.last === null ? 0 : Math.min(observedInterval(now-this.last,this.interrupted),180);
    this.interrupted=false;
    this.last = now;
    this.absent = null;
    if (!this.settled) {
      this.entered += delta;
      if (this.entered < 190) return {progress: 0};
      this.settled = true;
    } else this.held += delta;
    this.samples++;
    const progress = Math.min(1, this.held / (hit.dwellMs || 650));
    return {settled: true, progress, activate: progress >= 1 && this.samples >= 4};
  }
}
