import { FilmFire } from "./filmed-fire.js";
import * as T from "three";
import atlasURL from "./pyro.webp";

const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const vary = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;
const EMPTY = vec();
const sheetVertex = `
attribute vec3 center;
attribute vec4 shape;
attribute vec3 axis;
attribute float opacity;
varying vec2 tileUV;
varying float frame;
varying float strength;
void main(){
  vec4 eye=viewMatrix*vec4(center,1.);
  vec2 dir=(viewMatrix*vec4(axis,0.)).xy;
  float projected=clamp(length(dir),0.,1.);
  dir=projected>.01?normalize(dir):vec2(0.,1.);
  vec2 right=vec2(dir.y,-dir.x);
  float c=cos(shape.z),s=sin(shape.z);
  vec2 point=vec2(c*position.x-s*position.y,s*position.x+c*position.y);
  eye.xy+=right*point.x*shape.x+dir*point.y*mix(shape.x,shape.y,projected);
  gl_Position=projectionMatrix*eye;
  tileUV=uv;frame=shape.w;strength=opacity;
}`;
const sheetFragment = `
uniform sampler2D sheet;
varying vec2 tileUV;
varying float frame;
varying float strength;
vec4 tile(float f){
  vec2 cell=vec2(mod(f,4.),3.-floor(f/4.));
  return texture2D(sheet,(cell+clamp(tileUV,.005,.995))*.25);
}
void main(){
  float i=floor(frame);
  vec4 fire=mix(tile(i),tile(min(15.,i+1.)),fract(frame));
  if(fire.a*strength<.012)discard;
  float shade=dot(fire.rgb,vec3(.21,.72,.07));gl_FragColor=vec4(vec3(.045,.044,.043)+shade*.22,fire.a*strength);
  #include <colorspace_fragment>
}`;
const floorVertex = `varying vec2 pt;void main(){pt=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const floorFragment = `
uniform float elapsed;
uniform float twist;
varying vec2 pt;
void main(){
 float r=length(pt);float a=atan(pt.y,pt.x)+twist;
 float ridges=sin(a*15.+sin(a*8.)*2.)*.018+sin(a*31.)*.009;
 float edge=r+ridges;
 float front=.08+.82*(1.-exp(-elapsed*5.2));
 float wave=exp(-pow((edge-front)/(.045+.035*elapsed),2.))*exp(-5.*elapsed);
 float lobe=clamp(.65+.2*sin(a*7.+1.)+.14*cos(a*13.),.1,1.);
 float scorch=(1.-smoothstep(.15,.55,edge/lobe))*.47*exp(-elapsed*.34);
 float glow=exp(-r*r*14.)*exp(-elapsed*9.);
 float alpha=max(scorch,max(glow*.55,wave*.78));
 if(alpha<.008)discard;
 vec3 color=mix(vec3(.026,.019,.016),vec3(.75,.56,.31),clamp(wave/max(.01,alpha),0.,1.));
 color=mix(color,vec3(1.,.55,.14),glow);
 gl_FragColor=vec4(color,alpha);
 #include <colorspace_fragment>
}`;

// Instanced camera-facing volumes. Both cameras sort the same particles in their own view.
export class Pyro {
  constructor(scene) {
    this.items = Array.from({ length: 200 }, () => ({
      p: vec(),
      v: vec(),
      axis: vec(),
      life: 0,
      max: 1,
    }));
    this.film = new FilmFire(scene);
    this.next = 0;
    this.order = [];
    this.forward = vec();
    const base = new T.PlaneGeometry(1, 1),
      geo = new T.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute("position", base.attributes.position);
    geo.setAttribute("uv", base.attributes.uv);
    const buffer = (key, n) => {
      const a = new T.InstancedBufferAttribute(
        new Float32Array(this.items.length * n),
        n,
      );
      a.setUsage(T.DynamicDrawUsage);
      geo.setAttribute(key, a);
      return a;
    };
    this.center = buffer("center", 3);
    this.shape = buffer("shape", 4);
    this.axis = buffer("axis", 3);
    this.opacity = buffer("opacity", 1);
    const sheet = new T.TextureLoader().load(atlasURL);
    sheet.colorSpace = T.SRGBColorSpace;
    sheet.generateMipmaps = false;
    sheet.minFilter = T.LinearFilter;
    const mat = new T.ShaderMaterial({
      uniforms: { sheet: { value: sheet } },
      vertexShader: sheetVertex,
      fragmentShader: sheetFragment,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.mesh = new T.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    geo.instanceCount = 0;
    scene.add(this.mesh);
    scene.onBeforeRender = (renderer, currentScene, camera) =>
      this.sort(camera);
    this.ground = [];
    this.groundNext = 0;
    const plane = new T.PlaneGeometry(1, 1);
    for (let i = 0; i < 14; i++) {
      const m = new T.ShaderMaterial({
        uniforms: { elapsed: { value: 0 }, twist: { value: 0 } },
        vertexShader: floorVertex,
        fragmentShader: floorFragment,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const o = new T.Mesh(plane, m);
      o.rotation.x = -Math.PI / 2;
      o.visible = false;
      o.renderOrder = 1;
      scene.add(o);
      this.ground.push(o);
    }
    this.lights = Array.from({ length: 3 }, () => {
      const l = new T.PointLight(0xff9a39, 0, 4);
      scene.add(l);
      return l;
    });
    this.elapsed = 0;
    this.lastBlast = new Map();
  }
  puff(
    p,
    v,
    size,
    life,
    first,
    last,
    {
      axis = EMPTY,
      stretch = 1,
      rise = 0.35,
      strength = 0.94,
      spin = vary(-0.65, 0.65),
      expand = 0.8,
    } = {},
  ) {
    const o = this.items[this.next++ % this.items.length];
    o.p.copy(p);
    o.v.copy(v);
    o.axis.copy(axis);
    Object.assign(o, {
      size,
      life,
      max: life,
      first,
      last,
      stretch,
      rise,
      strength,
      spin,
      expand,
      angle: axis.lengthSq() ? vary(-0.12, 0.12) : vary(0, TAU),
    });
  }
  sort(cam) {
    cam.getWorldDirection(this.forward);
    this.order.length = 0;
    for (const a of this.items)
      if (a.life > 0) {
        a.depth = a.p.dot(this.forward);
        this.order.push(a);
      }
    this.order.sort((a, b) => b.depth - a.depth);
    this.order.forEach((a, i) => {
      const t = 1 - a.life / a.max,
        s = a.size * (0.64 + a.expand * Math.sqrt(t));
      this.center.setXYZ(i, a.p.x, a.p.y, a.p.z);
      this.axis.setXYZ(i, a.axis.x, a.axis.y, a.axis.z);
      this.shape.setXYZW(
        i,
        s,
        s * a.stretch,
        a.angle + a.spin * t,
        T.MathUtils.lerp(a.first, a.last, t),
      );
      this.opacity.setX(
        i,
        a.strength * (1 - T.MathUtils.smoothstep(t, 0.58, 1)),
      );
    });
    this.mesh.geometry.instanceCount = this.order.length;
    for (const a of [this.center, this.axis, this.shape, this.opacity])
      a.needsUpdate = true;
  }
  light(p, power) {
    let light = this.lights.find(
      (l) => l.position.distanceToSquared(p) < 0.4 && l.intensity > 0.12,
    );
    if (!light)
      light = this.lights.reduce((a, b) => (a.intensity < b.intensity ? a : b));
    light.position.copy(p);
    light.position.y += 0.23;
    light.intensity = Math.max(light.intensity, power);
  }
  burst(p, power, bot) {
    const key = bot?.s ?? -1;
    if (this.elapsed - (this.lastBlast.get(key) ?? -1) < 0.23) return false;
    this.lastBlast.set(key, this.elapsed);
    const size = 0.8 + power * 0.65;
    this.film.explosion(p, power);
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4 + vary(-0.5, 0.5),
        d = vary(0.25, 0.5) * power;
      this.puff(
        p.clone().add(vec(Math.cos(a) * d, 0.17, Math.sin(a) * d)),
        vec(Math.cos(a) * d, vary(0.45, 0.82), Math.sin(a) * d),
        size * vary(0.62, 0.85),
        vary(1.0, 1.7),
        10,
        15,
        { rise: 0.63, strength: 0.37 },
      );
    }
    const o = this.ground[this.groundNext++ % this.ground.length];
    o.visible = true;
    o.position.set(p.x, 0.032, p.z);
    o.scale.setScalar(size * 3.1);
    o.material.uniforms.elapsed.value = 0;
    o.material.uniforms.twist.value = vary(0, TAU);
    this.light(p, 13 * power);
    return true;
  }
  event(kind, p, power, bot, dir) {
    if (kind === "land") {
      const along = dir?.lengthSq() ? dir : vec(1, 0, 0);
      for (let j = 0; j < 4; j++) {
        const a = vary(-1.9, 1.9),
          v = along
            .clone()
            .applyAxisAngle(vec(0, 1, 0), a)
            .multiplyScalar((0.6 + power) * vary(0.4, 0.8));
        this.puff(
          p.clone().addScaledVector(v, 0.025),
          v.clone().add(vec(0, 0.14, 0)),
          0.22 + 0.16 * power,
          0.21 + power * 0.11,
          9,
          15,
          {
            axis: v.clone().normalize(),
            stretch: 1.9,
            rise: 0.02,
            strength: 0.52,
            expand: 1.6,
          },
        );
      }
      return;
    }
    if (kind === "fire" || kind === "flare") {
      const axis = dir || vec(0, 1, 0);
      this.film.stream(p, axis, power, bot, kind === "flare");
      this.light(
        p.clone().addScaledVector(axis, kind === "flare" ? 1.18 : 0.74),
        kind === "flare" ? 8 : 4.2,
      );
      return;
    }
    if (kind === "ignite" || (kind === "break" && bot?.heat >= 58))
      return this.burst(p, Math.min(1.65, power), bot);
    if (kind === "cut" || (kind === "hit" && power > 0.55)) {
      this.puff(p, vec(0, 0.57, 0), 0.55 * power, 0.6, 8, 15, { expand: 1.3 });
      this.light(p, power * 4);
    }
  }
  step(dt) {
    this.film.step(dt);
    this.elapsed += dt;
    for (const o of this.items)
      if (o.life > 0) {
        o.life -= dt;
        o.p.addScaledVector(o.v, dt);
        o.v.y += o.rise * dt;
        o.v.multiplyScalar(Math.exp(-dt * 0.83));
      }
    for (const l of this.lights) l.intensity *= Math.exp(-dt * 9.5);
    for (const m of this.ground)
      if (m.visible) {
        m.material.uniforms.elapsed.value += dt;
        if (m.material.uniforms.elapsed.value > 7) m.visible = false;
      }
  }
  clear() {
    this.film.clear();
    this.lastBlast.clear();
    this.elapsed = 0;
    for (const x of this.items) x.life = 0;
    for (const x of this.lights) x.intensity = 0;
    for (const x of this.ground) x.visible = false;
    this.mesh.geometry.instanceCount = 0;
  }
}
