// Each screen target is learned from this player's own eye positions.
const midpoint = (a,b) => (a+b)/2;
const median = values => {
  const sorted = [...values].sort((a,b)=>a-b);
  return midpoint(sorted[Math.floor((sorted.length-1)/2)],sorted[Math.floor(sorted.length/2)]);
};
const columns = rows => rows[0].map((_,i)=>rows.map(row=>row[i]));

export function eyeSignal(points,w,h) {
  if (!points || points.length<478) return null;
  function eye(outer,inner,top,bottom,iris) {
    const a=points[outer], b=points[inner], u=points[top], d=points[bottom], c=points[iris];
    const dx=(b.x-a.x)*w, dy=(b.y-a.y)*h, span=Math.hypot(dx,dy);
    if(span < 12 || Math.hypot((u.x-d.x)*w,(u.y-d.y)*h)/span < .085) return null;
    const vx=(c.x-midpoint(a.x,b.x))*w, vy=(c.y-midpoint(a.y,b.y))*h;
    return [(vx*dx+vy*dy)/(span*span),(vy*dx-vx*dy)/(span*span)];
  }
  const right=eye(33,133,159,145,468), left=eye(362,263,386,374,473);
  if(!right && !left)return null;
  const iris=right && left ? right.map((v,i)=>midpoint(v,left[i])) : (right || left);
  const a=points[33],b=points[263],nose=points[1];
  const span=Math.hypot((b.x-a.x)*w,(b.y-a.y)*h);
  return [iris[0],iris[1],
    (nose.x-midpoint(a.x,b.x))*w/span,(nose.y-midpoint(a.y,b.y))*h/span];
}
export function fixation(rows, previous) {
  const iris = columns(rows).slice(0,2);
  const center = iris.map(median);
  // Reject jumps and saccades while collecting a single fixation.
  const spread = iris.map((values,k)=>median(values.map(v=>Math.abs(v-center[k]))));
  if(spread[0]>.022 || spread[1]>.018) return null;
  const half = Math.floor(rows.length/2);
  if(iris.some((values,k)=>Math.abs(median(values.slice(0,half))-median(values.slice(half)))>[.030,.022][k]))return null;
  if(previous){
    const distance = Math.hypot(...center.map((v,k)=>(v-previous.center[k])/Math.max([.012,.009][k],3*previous.spread[k],3*spread[k])));
    if(distance<1.5)return null;
  }
  return {center,spread};
}
export function buildProfile(groups) {
  const centers=groups.map(rows=>columns(rows).map(median));
  const floors=[.006,.003];
  const scales=floors.map((floor,k)=>Math.max(floor,1.4826*median(groups.flatMap((rows,i)=>rows.map(row=>Math.abs(row[k]-centers[i][k]))))));
  const delta=(a,b)=>[(a[0]-b[0])/scales[0],(a[1]-b[1])/scales[1]];
  const separation=centers.map((p,i)=>Math.min(...centers.map((q,j)=>i===j?Infinity:Math.hypot(...delta(p,q)))));
  const conflicts=centers.map((_,i)=>i).filter(i=>separation[i]<1.2);
  // Learn the actual width and height of each tile separately in iris coordinates.
  // A wide button can cover a larger horizontal eye movement than the gap between rows.
  const areas=centers.slice(0,6).map((p,i)=>{
    const left=i-i%2,top=i>=2?i-2:i,bottom=i<4?i+2:i;
    const across=delta(centers[left+1],centers[left]);
    const down=delta(centers[bottom],centers[top]).map(v=>v/(bottom-top)*2);
    const determinant=across[0]*down[1]-across[1]*down[0];
    const usable=Math.abs(determinant)>.18*Math.hypot(...across)*Math.hypot(...down) && Math.abs(determinant)>.01;
    return vector=>{
      const [x,y]=delta(vector,p);
      if(!usable)return Math.hypot(x,y)/Math.max(2.4,separation[i]);
      const u=(x*down[1]-y*down[0])/determinant;
      const v=(across[0]*y-across[1]*x)/determinant;
      return Math.max(Math.abs(u),Math.abs(v));
    };
  });
  function locate(vector,sticky=-1){
    const distances=centers.map((p,i)=>{
      const d=Math.hypot(...delta(vector,p));
      return i===sticky?d*.85:d;
    });
    const closest=distances.indexOf(Math.min(...distances));
    const secondDist=Math.min(...distances.filter((_,i)=>i!==closest));
    // Close to an observed center, the measurements are stronger than an extrapolated tile shape.
    if(distances[closest]<.45*separation[closest] && distances[closest]<.6*secondDist)
      return {tile:closest,confident:true};
    const nearestMove=Math.min(...distances.slice(0,6));
    const boardDist=distances[6]??Infinity;
    if(distances.length>6 && boardDist<nearestMove*.9 && boardDist<=Math.max(2.5,separation[6]*.7))return {tile:6,confident:true};
    const sorted=areas.map((score,i)=>({i,d:score(vector)*(i===sticky?.85:1)})).sort((a,b)=>a.d-b.d);
    const [first,second]=sorted;
    if(first.d>.95 || first.d>=second.d*.99)return {tile:-1,confident:false};
    const isSticky=first.i===sticky;
    return {tile:first.i,confident:first.d<=(isSticky?.88:.72) && first.d<second.d*(isSticky?.96:.92) && distances[first.i]<boardDist*.92};
  }
  return {conflicts,locate,predict(vector){
    const result=locate(vector);
    return result.confident?result.tile:-1;
  }};
}
