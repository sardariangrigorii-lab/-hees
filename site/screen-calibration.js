// Screen coordinates belong to the viewport used for this calibration.
const CENTER = 0;
const CORNERS = [1, 2, 3, 4];
const CHECK = 5;
const PACES = {
  steady: {orient:2000, hold:1500, feedback:1200},
  slow: {orient:3500, hold:2000, feedback:2000}
};
import {MAX_SAMPLE_GAP_MS as MAX_GAP_MS,ObservationClock} from './gaze-hold.js';
const LOST_MS = 1600;
const WALL_LIMIT_MS = 32000;
const ATTEMPT_MS = 23000;

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return (sorted[mid] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2;
}

function readVector(vector) {
  return vector?.length === 4 && vector.every(Number.isFinite);
}

function summarize(rows) {
  const center = rows[0].map((_, i) => median(rows.map(row => row[i])));
  const scatter = center.map((v, i) => 1.4826 * median(rows.map(row => Math.abs(row[i] - v))));
  return {center, scatter};
}

function screenBounds(points) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return {
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys)
  };
}

function difference(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
function cross(a, b) { return a[0] * b[1] - a[1] * b[0]; }

function quantile(values,fraction) {
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.ceil(sorted.length*fraction)-1];
}

// Replay the paired observations, including outliers. A frame outside the map
// counts as a miss, so dropping hard-to-predict frames cannot improve the score.
function errorRadius(fix,target,map) {
  const distances=fix.offsets.map(offset=>{
    const point=map.predict(fix.center.map((value,k)=>value+offset[k]));
    return point ? Math.hypot(point.x-target.x,point.y-target.y) : Infinity;
  });
  return quantile(distances,.8);
}

// Order by physical screen angle, so the presentation sequence is free to alternate sides.
function makeProfile(points, fixes) {
  const center = fixes[CENTER].center;
  const eye = id => difference(fixes[id].center, center);
  const origin = points[CENTER];
  const screen = id => [points[id].x - origin.x, points[id].y - origin.y];
  const corners = CORNERS.slice().sort((a, b) =>
    Math.atan2(screen(a)[1], screen(a)[0]) - Math.atan2(screen(b)[1], screen(b)[0]));
  const {width, height} = screenBounds(points.slice(0, CHECK));
  const eyeBounds = screenBounds(CORNERS.map(i => ({x:eye(i)[0], y:eye(i)[1]})));
  const sectors = corners.map((id, i) => {
    const next = corners[(i + 1) % corners.length];
    const a = eye(id), b = eye(next);
    return {id,next,a,b,sa:screen(id),sb:screen(next),area:cross(a,b)};
  });
  const direction = Math.sign(median(sectors.map(s => s.area)));
  // Relative triangle areas are unchanged by rotation, shear and scaling of the
  // model outputs. Reject folds and effectively one-dimensional measurements.
  const minArea=Math.max(eyeBounds.width*eyeBounds.height*1e-6,
    median(sectors.map(s=>Math.abs(s.area)))*.1);
  const weak=sectors.filter(s=>s.area*direction<=minArea);
  if (weak.length || !direction) {
    // When two bad neighboring triangles share an endpoint, retake that corner first.
    const counts = corners.map(id => [id, weak.filter(s => s.id === id || s.next === id).length]);
    counts.sort((a, b) => b[1] - a[1]);
    return {reason:'Измерения углов пока не дают однозначного направления взгляда.', repair: weak.length > 2 || !direction ? [CENTER, ...corners] :
      counts.filter(([, n]) => n === counts[0][1]).map(([id]) => id)};
  }

  const radii=Array(CHECK).fill(0);
  const poseLimits = [2,3].map(k => {
    const values = fixes.slice(0, CHECK).map(f => f.center[k]);
    const lo = Math.min(...values), hi = Math.max(...values);
    const margin = Math.max(k === 2 ? .085 : .07, (hi - lo) * .45);
    return [lo - margin, hi + margin];
  });

  // Piecewise affine interpolation preserves center and all four measured corners.
  // Leave coordinates unclamped. A look outside the targets must stay outside.
  const profile = {
    uncertaintyPx: 6,
    validationErrorPx: null,
    // Slow recentering during play: confirmed selections show where the player really looked.
    offset: {x:0, y:0},
    nudge(dx, dy, maxStep, maxTotal) {
      const step = Math.hypot(dx, dy), k = step > maxStep ? maxStep / step : 1;
      let x = profile.offset.x + dx * k, y = profile.offset.y + dy * k;
      const total = Math.hypot(x, y);
      if (total > maxTotal) {x *= maxTotal / total; y *= maxTotal / total;}
      profile.offset = {x, y};
      return total > maxTotal;
    },
    hasPose(vector) {
      return readVector(vector) && poseLimits.every(([lo,hi],i)=>vector[i+2]>=lo && vector[i+2]<=hi);
    },
    predict(vector) {
      if (!profile.hasPose(vector))return null;
      const delta = difference(vector, center);
      for (const {a,b,sa,sb,area,id,next} of sectors) {
        const u = cross(delta,b) / area, v = cross(a,delta) / area;
        if (u < -1e-8 || v < -1e-8) continue;
        if (u + v > 1.60) return null;
        const sum=u+v;
        const localRadius=Math.max(0,1-sum)*radii[CENTER]+(u*radii[id]+v*radii[next])/Math.max(1,sum);
        return {x:origin.x + sa[0] * u + sb[0] * v + profile.offset.x,
          y:origin.y + sa[1] * u + sb[1] * v + profile.offset.y,
          uncertaintyPx: Math.max(localRadius,profile.uncertaintyPx)*Math.max(1,sum)};
      }
      return null;
    }
  };
  for(const id of [CENTER,...CORNERS]){
    radii[id]=Math.min(Math.hypot(width,height),errorRadius(fixes[id],points[id],profile));
  }
  profile.uncertaintyPx=Math.max(6,quantile(radii,.75));
  return {profile};
}

export class ScreenCalibration {
  constructor(points, now = 0, prior = null, pace = 'steady') {
    if (!(points?.length >= 6) || !points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)))
      throw new Error('Для калибровки нужны пять ориентиров и контрольные точки.');
    this.points = points.map(({x,y}) => ({x,y}));
    this.checks = points.slice(CHECK).map((_, i) => CHECK + i);
    this.prior = prior;
    this.pace = PACES[pace] || PACES.steady;
    this.queue = prior ? [CENTER, ...this.checks] : [CENTER, ...CORNERS, ...this.checks];
    this.done = new Set();
    this.missed = new Map();
    this.fixes = [];
    this.profile = null;
    this.menuProfile = null;
    this.finished = false;
    this.validationFailures = 0;
    this.geometryFailures = 0;
    this.unmappedFailures = 0;
    this.map = null;
    this.errors = new Map();
    this.checkRadii = new Map();
    this.repeatIds = [];
    this.reviewKind = null;
    this.next(now);
  }

  next(now) {
    if (!this.queue.length) {
      this.finished=true;
      const errors=[...this.errors.values()];
      this.map.validationErrorPx=errors.reduce((sum,n)=>sum+n,0)/errors.length;
      this.map.uncertaintyPx=Math.max(this.map.uncertaintyPx,...errors,...this.checkRadii.values());
      this.profile=this.map;
      return 'complete';
    }
    // Establish the map before presenting any independent validation target.
    if(this.queue[0]>=CHECK && !this.map){
      const fit=makeProfile(this.points,this.fixes);
      if(!fit.profile){
        // A second fold means the centre itself may be off: retake all five,
        // not the same corner again.
        const ids=this.geometryFailures>=1 ? [CENTER,...CORNERS] : fit.repair;
        return this.review(ids,fit.reason,'geometry');
      }
      this.map=fit.profile;
      this.menuProfile=this.map;
    }
    this.id = this.queue.shift();
    return this.restartPoint(now);
  }

  restartPoint(now, resume = false) {
    this.orientMs = resume ? 600 : this.pace.orient;
    this.startedAt = now;
    this.acceptedAt = null;
    this.activeTime = 0;
    this.lastValid = null;
    this.clock = new ObservationClock();
    this.buffer = [];
    this.progress = 0;
    this.hint = 'Переведите взгляд на круг. Есть время устроиться.';
    return 'point';
  }

  setPace(slow,now){
    this.pace=slow ? PACES.slow : PACES.steady;
    if(!this.finished && this.acceptedAt===null) this.restartPoint(now);
  }

  review(ids,reason,kind){
    this.finished=true;
    this.reviewKind=kind;
    if(this.map && this.id>=CHECK)this.validationFailures++;
    if(kind==='geometry')this.geometryFailures++;
    if(!this.map)this.unmappedFailures++;
    this.missed=new Map(ids.map(id=>[id,reason]));
    for(const id of ids)this.done.delete(id);
    return 'review';
  }

  retry(now) {
    if (!this.finished || !this.missed.size) return false;
    this.repeatIds=[...this.missed.keys()];
    this.queue=[...new Set([...this.repeatIds,...this.queue])];
    this.missed.clear();
    this.finished=false;
    this.reviewKind=null;
    this.next(now);
    return true;
  }

  validateReading(fix){
    const target=this.points[this.id], actual=this.map.predict(fix.center);
    const {width,height}=screenBounds(this.points.slice(0,CHECK));
    const dx=actual ? actual.x-target.x : Infinity, dy=actual ? actual.y-target.y : Infinity;
    const error=Math.hypot(dx,dy);
    this.checkRadii.set(this.id,Math.min(Math.hypot(width,height),errorRadius(fix,target,this.map)));
    if(Math.hypot(dx/width,dy/height)>.18 || error>.27*Math.min(width,height)){
      // When the training observations already span large screen regions, a
      // second recording of the same board square provides little information.
      // Keep both independent checks, then verify the larger menu controls.
      if(this.map.uncertaintyPx>.21*Math.min(width,height)){
        this.errors.set(this.id,error);
        return null;
      }
      const reason=actual ? 'Камера определила взгляд примерно в '+Math.round(error)+' пикселях от круга.' :
        'Камера не смогла определить положение взгляда на экране.';
      return this.review([this.id],reason,'accuracy');
    }
    this.errors.set(this.id,error);
    return null;
  }

  matchesOld(fix) {
    if (this.id >= CHECK) return false;
    return [...this.done].some(id => {
      if (id >= CHECK) return false;
      const other = this.fixes[id];
      const se = (f,k) => f.scatter[k] / Math.sqrt(Math.max(1, f.n || 1));
      const radii = [0,1].map(k =>
        Math.max(k === 0 ? .0035 : .002, 3 * Math.hypot(se(fix,k), se(other,k))));
      return Math.hypot(...radii.map((r,k) => (fix.center[k] - other.center[k]) / r)) < 2;
    });
  }

  update(vector, now) {
    if (this.finished) return null;
    if (this.acceptedAt !== null)
      return now - this.acceptedAt >= this.pace.feedback ? this.next(now) : null;

    const lost = now - (this.lastValid ?? this.startedAt) >= LOST_MS;
    if (lost) return 'waiting';
    if (now - this.startedAt >= WALL_LIMIT_MS) {
      return this.review([this.id],'Кадры приходили слишком редко для устойчивого измерения.','signal');
    }

    const valid=readVector(vector);
    const credit=this.clock.observe(valid,now);
    if (!valid) {
      if (this.lastValid === null || now - this.lastValid > MAX_GAP_MS) {
        this.progress = 0;
        this.buffer = [];
        this.hint = 'Ждём, когда камера увидит глаза';
      }
      return null;
    }

    const gap = this.lastValid === null ? 0 : now - this.lastValid;
    if (gap > MAX_GAP_MS) { this.buffer = []; this.progress = 0; }
    this.activeTime+=credit;
    this.lastValid = now;
    if (this.activeTime > ATTEMPT_MS) {
      return this.review([this.id],this.hint==='Камера пока видит прежнее направление.' ?
        'Камера пока не различает это направление и предыдущую точку.' : 'Измерение взгляда пока нестабильно.','signal');
    }
    if (now - this.startedAt < (this.orientMs ?? this.pace.orient)) return null;

    this.buffer.push({t:this.activeTime, vector:vector.slice()});
    const span = () => this.activeTime - this.buffer[0].t;
    while (this.buffer.length > 4 && this.activeTime - this.buffer[1].t >= this.pace.hold) this.buffer.shift();
    this.hint = 'Удерживайте взгляд';
    this.progress = Math.min(.95, span() / this.pace.hold);
    if (this.buffer.length < 4 || span() < this.pace.hold) return null;

    const first = summarize(this.buffer.map(s => s.vector));
    // Keep occasional outliers (saccades, partial blinks) out of the learned location.
    const good = this.buffer.filter(({vector:v}) =>
      [0,1].every(k => Math.abs(v[k] - first.center[k]) <=
        Math.max(k === 0 ? .008 : .005, 2.8 * first.scatter[k])));
    const inFixation = good.length >= Math.max(4,this.buffer.length * .72) &&
      good.at(-1).t - good[0].t >= this.pace.hold * .85;
    const n0=Math.sqrt(this.buffer.length);
    if (!inFixation || first.scatter[0]/n0 > .0035 || first.scatter[1]/n0 > .0025) {
      this.progress = 0;
      this.hint = 'Посмотрите в одну точку';
      return null;
    }
    const vectors = good.map(s => s.vector);
    const middle = Math.floor(vectors.length / 2);
    const earlier = summarize(vectors.slice(0,middle)), later = summarize(vectors.slice(middle));
    if (Math.abs(earlier.center[0] - later.center[0]) > .014 ||
        Math.abs(earlier.center[1] - later.center[1]) > .009) {
      this.progress = 0;
      return null;
    }
    const fix = summarize(vectors); fix.n = vectors.length;
    if (this.matchesOld(fix)) {
      this.progress = 0;
      this.hint = 'Камера пока видит прежнее направление.';
      return null;
    }
    // Keep x, y and head pose from the same frame throughout calibration.
    fix.offsets=this.buffer.map(({vector})=>vector.map((v,k)=>v-fix.center[k]));
    if(this.id>=CHECK){
      const result=this.validateReading(fix);
      if(result)return result;
    }
    this.fixes[this.id] = fix;
    if (this.prior && this.id === CENTER && !this.fixes[CORNERS[0]]) {
      // Recenter the previous map, then require independent board checks before play.
      const delta = fix.center.map((v,k) => v - this.prior.fixes[CENTER].center[k]);
      for (const id of CORNERS) {
        const previous = this.prior.fixes[id];
        this.fixes[id] = {center:previous.center.map((v,k)=>v+delta[k]), scatter:previous.scatter.slice(),offsets:previous.offsets};
        this.done.add(id);
      }
    }
    this.done.add(this.id);
    this.missed.delete(this.id);
    this.acceptedAt = now;
    this.progress = 1;
    this.hint = this.id<CHECK ? 'Замер записан' : 'Точность подтверждена';
    return 'accepted';
  }
}
