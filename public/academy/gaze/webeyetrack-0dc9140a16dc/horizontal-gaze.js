import {ObservationClock} from './gaze-hold.js';

const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];

export function horizontalClassifier(center,left,right){
  if(![center,left,right].every(rows=>rows.length>=4))return null;
  const midpoint=rows=>[0,1].map(k=>median(rows.map(row=>row[k])));
  const a=midpoint(left),b=midpoint(right);
  const span=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if(span<.009)return null;
  const project=v=>((v[0]-a[0])*(b[0]-a[0])+(v[1]-a[1])*(b[1]-a[1]))/span**2;
  const pose=center[0].slice(2).map((_,k)=>{
    const values=[...center,...left,...right].map(v=>v[k+2]);
    return [Math.min(...values)-.08,Math.max(...values)+.08];
  });
  const direction=vector=>{
    if(!vector?.every(Number.isFinite) || vector.length!==4 ||
      !pose.every(([lo,hi],k)=>vector[k+2]>=lo && vector[k+2]<=hi))return null;
    const value=project(vector);
    return value<.28?'left':value>.72?'right':value>.34 && value<.66?'center':null;
  };
  return [center,left,right].every((rows,i)=>
    rows.filter(v=>direction(v)===['center','left','right'][i]).length>=rows.length*.85) ? direction : null;
}

export class HorizontalCalibration {
  constructor(now){
    this.step=0;
    this.samples=[[],[],[]];
    this.clock=new ObservationClock();
    this.started=now;
  }
  get target(){return ['center','left','right','left','right'][this.step];}
  update(vector,now){
    if(now-this.started>20000)return 'failed';
    if(now-this.started<2100)return null;
    const valid=vector?.length===4 && vector.every(Number.isFinite);
    const matching=valid && (this.step<3 || this.classify(vector)===this.target);
    this.clock.observe(matching,now);
    if(valid && !matching)this.clock.reset();
    if(this.step<3 && matching && this.samples[this.step].length<150)this.samples[this.step].push(vector.slice());
    if(!matching || this.clock.elapsed<950 || this.clock.samples<4)return null;
    this.step++;
    if(this.step===3){
      this.classify=horizontalClassifier(...this.samples);
      if(!this.classify)return 'failed';
    }
    if(this.step===5)return 'ready';
    this.started=now;this.clock.reset();
    return 'next';
  }
}
