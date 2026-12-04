import {buildProfile,fixation} from './gaze.js?v=19';

export const BOARD=6;
const ORDER=[BOARD,0,1,2,3,4,5];
const HOLD_MS=900;
const GOLD_MS=550;
const ATTEMPT_MS=3500;
const MAX_FRAME_GAP=500;

export class Calibration {
  constructor(){
    this.rows=[];
    this.fixes=[];
    this.done=new Set();
    this.missed=new Map();
    this.queue=[...ORDER];
    this.profile=null;
    this.next();
  }
  resetWindow(){
    this.window=[];
    this.observed=0;
    this.lastFrame=null;
    this.seenAt=null;
    this.conflict=null;
  }
  next(now=null){
    this.id=this.queue.shift();
    this.finished=this.id===undefined;
    this.startedAt=now;
    this.acceptedAt=null;
    this.resetWindow();
    if(!this.finished)return 'point';
    // Never retroactively erase tiles that already received a checkmark.
    // Once all 6 move tiles are captured, build the profile and start live play.
    const moveIds=[0,1,2,3,4,5];
    if(moveIds.every(id=>this.done.has(id))){
      const six=this.rows.slice(0,6);
      this.missed.delete(BOARD);
      let useBoard=this.done.has(BOARD);
      if(useBoard){
        const model7=buildProfile(this.rows);
        if(model7.conflicts.includes(BOARD))useBoard=false;
      }
      this.profile=buildProfile(useBoard?this.rows:six);
    }
    return this.profile?'complete':'review';
  }
  finishCountdown(now=null){
    if(!this.done.has(BOARD))this.queue.push(BOARD);
    this.next(now);
  }
  retry(now){
    if(!this.finished || !this.missed.size)return false;
    this.queue=[...this.missed.keys()];
    this.next(now);
    return true;
  }
  finishWithoutBoard(){
    if(!this.finished || this.missed.size!==1 || !this.missed.has(BOARD))return false;
    const six=this.rows.slice(0,6);
    if(six.some(r=>!r||r.length<4))return false;
    this.missed.delete(BOARD);
    this.profile=buildProfile(six);
    return true;
  }
  matchingSaved(fix){
    for(const id of this.done){
      if(this.id>0 && this.id!==BOARD && id===BOARD)continue;
      const old=this.fixes[id];
      const distance=Math.hypot(...fix.center.map((v,k)=>(v-old.center[k])/
        Math.min([.012,.006][k],Math.max([.006,.003][k],1.6*old.spread[k],1.6*fix.spread[k]))));
      if(distance<1.5)return id;
    }
    return null;
  }
  closerToSaved(v,center){
    const dNew=Math.hypot((v[0]-center[0])/.006,(v[1]-center[1])/.003);
    for(const id of this.done){
      const old=this.fixes[id].center;
      if(this.id>0 && this.id!==BOARD && id===BOARD && Math.hypot((center[0]-old[0])/.006,(center[1]-old[1])/.003)<1.5)continue;
      if(Math.hypot((v[0]-old[0])/.006,(v[1]-old[1])/.003)<=dNew)return true;
    }
    return false;
  }
  sample(vector,now){
    if(!vector){this.lastFrame=null;return false;}
    if(this.seenAt!==null && now-this.seenAt>MAX_FRAME_GAP)this.resetWindow();
    this.seenAt=now;
    if(this.lastFrame!==null)this.observed+=now-this.lastFrame;
    this.lastFrame=now;
    const time=this.observed;
    this.window.push({t:time,v:vector});
    while(this.window.length>1 && time-this.window[0].t>HOLD_MS+MAX_FRAME_GAP)this.window.shift();
    if(this.window.length<4 || time-this.window[0].t<HOLD_MS)return false;
    // Evaluate the latest HOLD_MS suffix so saccade frames from the previous tile
    // don't poison fixation() or delay acceptance into ATTEMPT_MS timeout.
    let start=0;
    while(start+4<this.window.length && time-this.window[start+1].t>=HOLD_MS)start++;
    const recent=this.window.slice(start);
    const fix=fixation(recent.map(s=>s.v),null);
    this.conflict=fix?this.matchingSaved(fix):null;
    if(!fix || this.conflict!==null)return false;
    // Keep a stable majority spanning the hold. A stray frame may be close to
    // an old anchor; it supplies no evidence but doesn't erase good samples.
    const good=recent.filter(({v})=>
      Math.abs(v[0]-fix.center[0])<=Math.max(.020,3*fix.spread[0]) &&
      Math.abs(v[1]-fix.center[1])<=Math.max(.014,3*fix.spread[1]) &&
      !this.closerToSaved(v,fix.center));
    if(good.length<4 || good.length<recent.length*.65 ||
        good.at(-1).t-good[0].t<HOLD_MS || good.some((s,i)=>i && s.t-good[i-1].t>MAX_FRAME_GAP))return false;
    const rows=good.map(s=>s.v);
    const stable=fixation(rows,null);
    if(!stable || this.matchingSaved(stable)!==null)return false;
    this.rows[this.id]=rows;
    this.fixes[this.id]=stable;
    this.done.add(this.id);
    this.missed.delete(this.id);
    this.acceptedAt=now;
    return true;
  }
  tick(now){
    if(this.finished)return;
    if(this.acceptedAt!==null){
      if(now-this.acceptedAt>=GOLD_MS)return this.next(now);
      return;
    }
    this.startedAt??=now;
    if(now-this.startedAt<ATTEMPT_MS)return;
    const reason=this.seenAt===null || now-this.seenAt>MAX_FRAME_GAP?'не видно глаз':
      this.conflict!==null?'взгляд совпал с другой точкой':'неустойчивый сигнал';
    this.missed.set(this.id,reason);
    return this.next(now);
  }
  update(vector,now){
    if(this.finished)return;
    const event=this.tick(now);
    if(event || this.acceptedAt!==null)return event;
    if(this.sample(vector,now))return 'accepted';
  }
}
