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
  return (vector?.length === 4 || vector?.length === 6) && vector.every(Number.isFinite);
}
function irisVector(v) {
  return v?.length===6 ? [v[4],v[5],v[2],v[3]] : null;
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
  const minArea=eyeBounds.width*eyeBounds.height*1e-5;
  const scale=s=>Math.abs(s.area/cross(s.sa,s.sb));
  const typicalScale=median(sectors.map(scale));
  const weak=sectors.filter(s=>s.area*direction<=minArea || scale(s)<typicalScale*.1);
  const diagnostics={vectors:fixes.slice(0,CHECK).map(f=>f.center),minArea,
    sectors:sectors.map(({id,next,area})=>({id,next,area}))};
  if (weak.length || !direction) {
    // When two bad neighboring triangles share an endpoint, retake that corner first.
    const counts = corners.map(id => [id, weak.filter(s => s.id === id || s.next === id).length]);
    counts.sort((a, b) => b[1] - a[1]);
    return {diagnostics,reason:'Измерения углов пока не дают однозначного направления взгляда.', repair: weak.length > 2 || !direction ? [CENTER, ...corners] :
      [CENTER,...counts.filter(([, n]) => n === counts[0][1]).map(([id]) => id)]};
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
        return {x:origin.x + sa[0] * u + sb[0] * v,
          y:origin.y + sa[1] * u + sb[1] * v,
          uncertaintyPx: Math.max(localRadius,profile.uncertaintyPx)*Math.max(1,sum)};
      }
      return null;
    }
  };
  for(const id of [CENTER,...CORNERS]){
    radii[id]=Math.min(Math.hypot(width,height),errorRadius(fixes[id],points[id],profile));
  }
  profile.uncertaintyPx=Math.max(6,quantile(radii,.75));
  return {profile,diagnostics};
}

// Estimate the ability to generalize without looking at any board check:
// predict each anchor from an affine least-squares fit to the other four.
function omittedAnchorError(points,fixes){
  const distances=fixes.map((fix,id)=>{
    const rest=fixes.map((_,i)=>i).filter(i=>i!==id);
    const mean=get=>rest.reduce((sum,i)=>sum+get(i),0)/rest.length;
    const mx=mean(i=>fixes[i].center[0]),my=mean(i=>fixes[i].center[1]);
    const dx=i=>fixes[i].center[0]-mx,dy=i=>fixes[i].center[1]-my;
    const xx=mean(i=>dx(i)**2),yy=mean(i=>dy(i)**2),xy=mean(i=>dx(i)*dy(i));
    const det=xx*yy-xy*xy;
    if(det<=xx*yy*1e-8)return Infinity;
    const error=['x','y'].map(axis=>{
      const m=mean(i=>points[i][axis]);
      const bx=mean(i=>dx(i)*(points[i][axis]-m)),by=mean(i=>dy(i)*(points[i][axis]-m));
      const estimate=m+((yy*bx-xy*by)*dx(id)+(xx*by-xy*bx)*dy(id))/det;
      return estimate-points[id][axis];
    });
    return Math.hypot(...error);
  });
  return quantile(distances,.8);
}

function fitSignals(points,fixes){
  const anchors=fixes.slice(0,CHECK);
  const channels=[['model',anchors],['iris',anchors.map(f=>f.iris)]];
  const candidates=[], failures=[];
  for(const [name,readings] of channels){
    if(!readings.every(f=>f && f.usable!==false))continue;
    const fit=makeProfile(points,readings);
    if(!fit.profile){failures.push(fit);continue;}
    const score=omittedAnchorError(points,readings)+fit.profile.uncertaintyPx;
    if(name==='iris'){
      const predict=fit.profile.predict;
      fit.profile.predict=v=>predict(irisVector(v));
    }
    candidates.push({...fit,name,score});
  }
  candidates.sort((a,b)=>a.score-b.score);
  return {candidates,failure:failures[0] || {reason:'Для всех пяти ориентиров нужен устойчивый сигнал одного типа.',repair:[CENTER,...CORNERS]}};
}

function measureFixation(rows,hold){
  if(rows.length<4 || rows.at(-1).t-rows[0].t<hold*.85)return null;
  const first=summarize(rows.map(s=>s.vector));
  if(first.scatter[0]>.014 || first.scatter[1]>.010)return null;
  const good=rows.filter(({vector:v})=>[0,1].every(k=>Math.abs(v[k]-first.center[k])<=
    Math.max(k===0?.008:.005,2.8*first.scatter[k])));
  if(good.length<Math.max(4,rows.length*.72) || good.at(-1).t-good[0].t<hold*.85)return null;
  const vectors=good.map(s=>s.vector),middle=Math.floor(vectors.length/2);
  const earlier=summarize(vectors.slice(0,middle)),later=summarize(vectors.slice(middle));
  if(Math.abs(earlier.center[0]-later.center[0])>.014 || Math.abs(earlier.center[1]-later.center[1])>.009)return null;
  const fix=summarize(vectors);
  fix.offsets=rows.map(({vector})=>vector.map((v,k)=>v-fix.center[k]));
  return fix;
}

export class ScreenCalibration {
  constructor(points, now = 0, prior = null, pace = 'steady', diagnostic = false, cellSize = 0, boardAnchors = null) {
    if (!(points?.length >= 6) || !points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)))
      throw new Error('Для калибровки нужны пять ориентиров и контрольные точки.');
    this.points = points.map(({x,y}) => ({x,y}));
    this.checks = points.slice(CHECK).map((_, i) => CHECK + i);
    this.prior = prior;
    this.diagnostic=diagnostic;
    this.cellSize=cellSize;
    this.boardAnchors=boardAnchors;
    this.checkReadings=new Map();
    this.passedChecks=new Set();
    this.pace = PACES[pace] || PACES.steady;
    this.queue = prior ? [CENTER, ...this.checks] : [CENTER, ...CORNERS, ...this.checks];
    this.done = new Set();
    this.missed = new Map();
    this.fixes = [];
    this.profile = null;
    this.menuProfile = null;
    this.finished = false;
    this.validationFailures = 0;
    this.reviews = 0;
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
      if(this.diagnostic)return 'complete';
      const errors=[...this.errors.values()];
      this.map.validationErrorPx=errors.reduce((sum,n)=>sum+n,0)/errors.length;
      this.map.uncertaintyPx=Math.max(this.map.uncertaintyPx,...errors,...this.checkRadii.values());
      this.profile=this.map;
      return 'complete';
    }
    // Establish the map before presenting any independent validation target.
    if(this.queue[0]>=CHECK && !this.map){
      const {candidates,failure}=fitSignals(this.points,this.fixes);
      if(!candidates.length){
        this.diagnostics=failure.diagnostics;
        return this.review(failure.repair,failure.reason,'geometry');
      }
      this.alternatives=candidates;
      this.selectSignal();
      this.menuProfile=this.map;
    }
    this.id = this.queue.shift();
    this.signalLosses=0;
    return this.restartPoint(now);
  }

  selectSignal(){
    const chosen=this.alternatives.shift();
    this.map=chosen.profile;
    this.menuProfile=this.map;
    this.diagnostics={...chosen.diagnostics,signal:chosen.name};
  }

  restartPoint(now) {
    this.startedAt = now;
    this.acceptedAt = null;
    this.activeTime = 0;
    this.lastValid = null;
    this.clock = new ObservationClock();
    this.buffer = [];
    this.recentChecks=[];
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
    this.reviews++;
    this.reviewKind=kind;
    if(this.map && this.id>=CHECK)this.validationFailures++;
    this.missed=new Map(ids.map(id=>[id,reason]));
    for(const id of ids)this.done.delete(id);
    return 'review';
  }

  retry(now) {
    if (!this.finished || !this.missed.size) return false;
    // A changed map must prove every square again, even if an earlier map passed it.
    if(this.cellSize && this.reviewKind==='accuracy' && !this.diagnostic){
      this.passedChecks.clear();this.checkReadings.clear();this.errors.clear();this.checkRadii.clear();
      this.checks.forEach(id=>this.done.delete(id));
      this.queue=this.checks.slice();
      if(!this.boardAnchors && this.alternatives?.length){
        this.selectSignal();
        this.missed=new Map([[this.checks[0],null]]);
      }else{
        if(this.boardAnchors){
          this.outerMap=this.map;
          this.points.splice(0,CHECK,...this.boardAnchors);
          this.boardAnchors=null;
        }
        this.map=this.menuProfile=null;this.prior=null;this.fixes=[];this.done.clear();
        this.missed=new Map([CENTER,...CORNERS].map(id=>[id,null]));
      }
    }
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
    this.checkRadii.set(this.id,errorRadius(fix,target,this.map));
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

  matchesOld(fix,iris=false) {
    if (this.id >= CHECK) return false;
    return [...this.done].some(id => {
      if (id >= CHECK) return false;
      const other = iris ? this.fixes[id]?.iris : this.fixes[id];
      if(!other || other.usable===false)return false;
      const radii = [0,1].map(k =>
        Math.max(k === 0 ? .0035 : .002, fix.scatter[k], other.scatter[k]));
      return Math.hypot(...radii.map((r,k) => (fix.center[k] - other.center[k]) / r)) < 2;
    });
  }

  checkCell(vector,now){
    const elapsed=now-this.startedAt;
    if(elapsed<this.pace.orient)return null;
    const observed=readVector(vector);
    const point=this.map.predict(vector);
    if(observed)this.buffer.push(point);
    const target=this.points[this.id];
    const half=this.cellSize/2;
    const hit=point && point.x>=target.x-half && point.x<target.x+half &&
      point.y>=target.y-half && point.y<target.y+half;
    if(observed && !hit || (this.clock.last!==null && now-this.clock.last>MAX_GAP_MS)){
      this.clock.reset();
    }
    this.clock.observe(Boolean(hit),now);
    if(observed)this.recentChecks.push({t:now,hit,
      distance:point ? Math.hypot(point.x-target.x,point.y-target.y) : Infinity});
    this.recentChecks=this.recentChecks.filter(check=>now-check.t<=1600);
    this.progress=Math.min(.99,this.clock.elapsed/1100);
    this.hint=hit?'Удерживайте взгляд на круге.':point?'Камера определяет взгляд в стороне.':'Камера пока не определяет, куда вы смотрите.';
    const passed=hit && this.clock.elapsed>=1100 && this.clock.samples>=6 &&
      this.recentChecks.filter(check=>check.hit).length>=.8*this.recentChecks.length;
    if(!passed && elapsed<10000)return null;
    this.checkReadings.set(this.id,this.buffer.slice());
    if(passed){
      this.passedChecks.add(this.id);
      this.done.add(this.id);
      const distances=this.recentChecks.map(check=>check.distance);
      this.errors.set(this.id,median(distances));
      this.checkRadii.set(this.id,quantile(distances,.8));
      this.hint='Попадание подтверждено.';
      this.progress=1;
    }else{
      this.hint='Цель не подтверждена.';
      this.progress=0;
      if(!this.diagnostic)return this.review([this.id],this.hint,'accuracy');
    }
    this.acceptedAt=now;
    return 'accepted';
  }

  update(vector, now) {
    if (this.finished) return null;
    if (this.acceptedAt !== null)
      return now - this.acceptedAt >= this.pace.feedback ? this.next(now) : null;

    if(this.cellSize && this.id>=CHECK)return this.checkCell(vector,now);
    if(this.diagnostic && this.id>=CHECK){
      const elapsed=now-this.startedAt;
      if(elapsed<this.pace.orient)return null;
      if(readVector(vector))this.buffer.push({vector:vector.slice()});
      this.hint='Продолжайте смотреть на круг. Идёт проверка попадания.';
      this.progress=Math.min(1,(elapsed-this.pace.orient)/this.pace.hold);
      if(this.progress<1)return null;
      const predictions=this.buffer.map(({vector:v})=>this.map.predict(v));
      this.checkReadings.set(this.id,predictions);
      this.acceptedAt=now;
      return 'accepted';
    }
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
    if (now - this.startedAt < this.pace.orient) return null;

    this.buffer.push({t:this.activeTime, vector:vector.slice()});
    const span = () => this.activeTime - this.buffer[0].t;
    while (this.buffer.length > 4 && this.activeTime - this.buffer[1].t >= this.pace.hold) this.buffer.shift();
    this.hint = 'Удерживайте взгляд';
    this.progress = Math.min(.95, span() / this.pace.hold);
    if(this.id<CHECK && this.done.size && this.buffer.length>=4){
      const recent=this.buffer.filter(row=>this.activeTime-row.t<=600);
      if(recent.length>=3){
        const main=summarize(recent.map(row=>row.vector.slice(0,4)));
        const eyes=recent.map(row=>irisVector(row.vector));
        if(this.matchesOld(main) && (!eyes.every(Boolean) || this.matchesOld(summarize(eyes),true))){
          this.buffer=this.buffer.slice(-1);
          this.progress=0;
          this.hint='Камера пока видит прежнее направление.';
          return null;
        }
      }
    }
    if (this.buffer.length < 4 || span() < this.pace.hold) return null;

    const rows=this.buffer.map(({t,vector})=>({t,vector:vector.slice(0,4)}));
    const irisRows=this.buffer.filter(s=>s.vector.length===6).map(({t,vector})=>({t,vector:irisVector(vector)}));
    const primary=measureFixation(rows,this.pace.hold);
    const iris=irisRows.length>=rows.length*.85 ? measureFixation(irisRows,this.pace.hold) : null;
    const goodPrimary=primary && !this.matchesOld(primary);
    const goodIris=iris && !this.matchesOld(iris,true);
    if(!goodPrimary && !goodIris){
      this.progress=0;
      this.hint=primary || iris ? 'Камера пока видит прежнее направление.' : 'Посмотрите в одну точку';
      return null;
    }
    const fix=primary || summarize(rows.map(s=>s.vector));
    fix.usable=Boolean(goodPrimary);
    fix.iris=goodIris ? iris : null;
    if(this.id>=CHECK){
      const result=this.validateReading(fix);
      if(result)return result;
    }
    this.fixes[this.id] = fix;
    if (this.prior && this.id === CENTER && !this.fixes[CORNERS[0]]) {
      // Recenter the previous map, then require independent board checks before play.
      const shifted=(old,current,reference)=>({
        ...old,center:old.center.map((value,k)=>value+current.center[k]-reference.center[k])
      });
      const reference=this.prior.fixes[CENTER];
      for (const id of CORNERS) {
        const previous=this.prior.fixes[id];
        this.fixes[id]=shifted(previous,fix,reference);
        this.fixes[id].iris=previous.iris && fix.iris && reference.iris ?
          shifted(previous.iris,fix.iris,reference.iris) : null;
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
