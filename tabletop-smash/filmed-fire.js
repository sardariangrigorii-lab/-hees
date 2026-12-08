import * as T from "three";
import jetSheet from "./filmed-flame.webp";
import burstSheet from "./filmed-burst.webp";

// The UVs play frames photographed by Mostafameraji, Fire آتش 01 (CC0).
// Bursts use filmed sprites. Each nozzle jet uses overlapping eddies along a bent centreline.
const vertex = `
uniform vec3 origin, direction;
uniform float span,width,phase,lift,roll,isBurst;
varying vec2 tex;
void main(){
 tex=uv;float t=uv.y;vec3 up=vec3(0.,1.,0.);
 vec3 look=projectionMatrix[3][3]>.5?normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2])):normalize(cameraPosition-origin);
 vec3 camUp=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
 vec3 along=normalize(direction+camUp*.50*isBurst);
 vec3 side=cross(along,look);
 if(length(side)<.04)side=cross(along,camUp);
 side=normalize(side);side=normalize(side*cos(roll)+cross(along,side)*sin(roll));
 float waist=mix(.16+smoothstep(.0,.54,t)*.85,1.,isBurst);
 vec3 pos=origin+along*(span*t)+up*lift*t*t+side*((uv.x-.5)*width*waist);
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
const fragment = `
uniform sampler2D frames;
uniform float phase,alpha;
varying vec2 tex;
vec4 readFrame(float k){
 vec2 cell=vec2(mod(k,6.),5.-floor(k/6.));
 return texture2D(frames,(cell+clamp(tex,.003,.997))/6.);
}
void main(){
 float f=mod(phase,36.);
 vec4 fire=mix(readFrame(floor(f)),readFrame(mod(floor(f)+1.,36.)),fract(f));
 float a=fire.a*alpha;if(a<.012)discard;
 gl_FragColor=vec4(fire.rgb,a);
 #include <colorspace_fragment>
}`;
const jetVertex = `
attribute float station;
uniform vec3 origin, direction, drift;
uniform float span,width,phase;
varying vec2 tile;
varying float layer;
void main(){
  tile=uv;layer=station;
  float t=station/6.;
  float flutter=sin(phase*.23+station*2.7);
  vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
  vec3 up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vec3 middle=origin+direction*(t*span)+drift*t*t+vec3(0.,(.09+.055*flutter)*t*t*span,0.);
  vec3 crosswind=cross(direction,vec3(0.,1.,0.));
  middle+=crosswind*width*t*.15*flutter;
  float radius=width*(.19+.60*sqrt(t)+.15*t*flutter);
  vec3 offset=right*(uv.x-.5)+up*(uv.y-.5);
  gl_Position=projectionMatrix*viewMatrix*vec4(middle+offset*radius*2.0,1.);
}`;
const jetFragment = `
uniform sampler2D frames;
uniform float phase,alpha;
varying vec2 tile;
varying float layer;
vec4 frameAt(float n,vec2 uv){vec2 cell=vec2(mod(n,6.),5.-floor(n/6.));return texture2D(frames,(cell+clamp(uv,.004,.996))/6.);}
void main(){
  vec2 q=tile*2.-1.;float r=dot(q,q);
  float mask=1.-smoothstep(.26,1.,r);
  float t=layer/6.,f=mod(phase+layer*7.3,36.);
  vec2 uv=vec2(mix(tile.x,1.-tile.x,mod(layer,2.)),.13+tile.y*.75);
  vec4 fire=mix(frameAt(floor(f),uv),frameAt(mod(floor(f)+1.,36.),uv),fract(f));
  float core=(1.-smoothstep(.01,.75,r))*max(0.,1.-layer*.65);
  float a=clamp(mask*fire.a*(1.15-.45*t)+core*.95,0.,1.)*alpha;
  if(a<.014)discard;
  vec3 hot=mix(fire.rgb,vec3(1.,.72,.29),core*.91);
  gl_FragColor=vec4(hot,a);
  #include <colorspace_fragment>
}`;
function jetGeometry() {
  const p = [],
    uv = [],
    ix = [],
    station = [];
  for (let j = 0; j < 7; j++) {
    const base = station.length;
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      p.push(x, y, 0);
      uv.push(x, y);
      station.push(j);
    }
    ix.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new T.BufferGeometry();
  geo.setIndex(ix);
  geo.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("station", new T.Float32BufferAttribute(station, 1));
  return geo;
}
const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export class FilmFire {
  constructor(scene) {
    const load = (url) => {
      const t = new T.TextureLoader().load(url);
      t.colorSpace = T.SRGBColorSpace;
      t.generateMipmaps = false;
      t.minFilter = T.LinearFilter;
      return t;
    };
    this.jet = load(jetSheet);
    this.blast = load(burstSheet);
    this.clock = 0;
    const geo = new T.PlaneGeometry(1, 1, 4, 12);
    const eddies = jetGeometry();
    this.slots = Array.from({ length: 32 }, (_, i) => {
      const uniforms = {
        frames: { value: this.jet },
        origin: { value: vec() },
        drift: { value: vec() },
        direction: { value: vec(0, 1, 0) },
        span: { value: 1 },
        width: { value: 1 },
        phase: { value: 0 },
        lift: { value: 0 },
        roll: { value: 0 },
        alpha: { value: 1 },
        isBurst: { value: 0 },
      };
      const mat = new T.ShaderMaterial({
        uniforms,
        vertexShader: vertex,
        fragmentShader: fragment,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        forceSinglePass: true,
      });
      const mesh = new T.Mesh(geo, mat);
      const jetMat = mat.clone();
      jetMat.uniforms = uniforms;
      jetMat.vertexShader = jetVertex;
      jetMat.fragmentShader = jetFragment;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 5;
      scene.add(mesh);
      return {
        mesh,
        mat,
        jetMat,
        geo,
        eddies,
        u: uniforms,
        life: 0,
        seed: i * 5.73,
        key: null,
      };
    });
  }
  emit(key, p, dir, span, width, lifetime, burst, roll = 0) {
    let s = this.slots.find((a) => a.key === key && key !== null && a.life > 0);
    if (!s)
      s =
        this.slots.find((a) => a.life <= 0) ||
        this.slots.reduce((a, b) => (a.life < b.life ? a : b));
    const u = s.u;
    Object.assign(s, {
      life: lifetime,
      max: lifetime,
      key,
      span,
      width,
      burst,
    });
    u.origin.value.copy(p);
    u.direction.value.copy(dir).normalize();
    u.isBurst.value = Number(burst);
    u.roll.value = roll;
    u.span.value = span;
    u.width.value = width;
    u.frames.value = burst ? this.blast : this.jet;
    u.alpha.value = roll ? 0.65 : 0.98;
    u.lift.value = burst ? 0.1 : span * 0.1;
    u.phase.value = this.clock * 24 + s.seed;
    s.mesh.visible = true;
    s.mesh.material = s.mat;
    s.mesh.geometry = s.geo;
    s.source = null;
    return s;
  }
  stream(p, dir, power, bot, flare) {
    const upright = dir.y > 0.8,
      tag = bot?.s || 0;
    const f = vec(0, 0, 1).applyQuaternion(bot.rig.quaternion),
      delta = p.clone().sub(bot.rig.position);
    const side = Math.sign(delta.x * f.z - delta.z * f.x);
    const name = [tag, flare ? "pulse" : upright ? "burn" : "jet", side].join(
      "-",
    );
    const span = upright ? 0.81 : flare ? 4.7 : 2.38,
      width = upright ? 0.73 : flare ? 1.32 : 0.67,
      life = flare ? 0.46 : 0.145;
    if (upright) {
      this.emit(name, p, dir, span, width, life, false);
      return;
    }
    const s = this.emit(name, p, dir, span * 0.81, width * 0.94, life, false);
    s.mesh.geometry = s.eddies;
    s.mesh.material = s.jetMat;
    const vel = bot.body.linvel();
    s.u.drift.value
      .set(-vel.x * 0.058, 0, -vel.z * 0.058)
      .clampLength(0, span * 0.35);
    s.source = bot.rig;
    const inverse = bot.rig.quaternion.clone().invert();
    s.offset = p.clone().sub(bot.rig.position).applyQuaternion(inverse);
    s.aim = dir.clone().applyQuaternion(inverse);
  }
  explosion(p, power) {
    const scale = 0.76 + power * 0.43;
    const base = p.clone();
    base.y = Math.max(0.08, base.y - 0.1);
    this.emit(
      null,
      base,
      vec(0.16, 1, 0.04),
      scale * 1.35,
      scale * 1.62,
      0.76,
      true,
    );
    this.emit(
      null,
      base.clone().add(vec(0.08, 0.02, -0.05)),
      vec(-0.4, 1, 0.12),
      scale * 1.02,
      scale * 0.95,
      0.57,
      true,
      -0.56,
    );
  }
  step(dt) {
    this.clock += dt;
    for (const s of this.slots) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        s.key = null;
        continue;
      }
      if (s.source) {
        s.u.origin.value
          .copy(s.offset)
          .applyQuaternion(s.source.quaternion)
          .add(s.source.position);
        s.u.direction.value.copy(s.aim).applyQuaternion(s.source.quaternion);
      }
      const age = 1 - s.life / s.max;
      s.u.phase.value = this.clock * (s.burst ? 34 : 27) + s.seed;
      s.u.alpha.value =
        (s.u.roll.value ? 0.73 : 1) *
        (1 - T.MathUtils.smoothstep(age, s.burst ? 0.55 : 0.72, 1));
      if (s.burst) {
        const grow = 0.66 + 0.63 * Math.sin(Math.min(1, age * 1.8) * 1.57);
        s.u.width.value = s.width * grow;
        s.u.span.value = s.span * (grow + 0.23 * age);
      }
    }
  }
  clear() {
    this.clock = 0;
    for (const s of this.slots) {
      s.life = 0;
      s.key = null;
      s.mesh.visible = false;
    }
  }
}
