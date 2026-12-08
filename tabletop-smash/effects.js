import { ImpactSparks } from "./impact-sparks.js";
import { ImpactAudio } from "./impact-audio.js";
import { EngineAudio } from "./engine-audio.js";
import { Pyro } from "./pyro.js";
import * as T from "three";
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.pyro = new Pyro(scene);
    this.sparks = new ImpactSparks(scene);
    this.n = 1152;
    this.cur = 0;
    this.p = new Float32Array(this.n * 3);
    this.v = new Float32Array(this.n * 3);
    this.c = new Float32Array(this.n * 3);
    this.life = new Float32Array(this.n);
    this.size = new Float32Array(this.n);
    this.decals = [];
    const geom = new T.BufferGeometry();
    geom.setAttribute("position", new T.BufferAttribute(this.p, 3));
    geom.setAttribute("tint", new T.BufferAttribute(this.c, 3));
    geom.setAttribute("rad", new T.BufferAttribute(this.size, 1));
    this.mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { scale: { value: 600 } },
      vertexShader:
        "attribute vec3 tint;attribute float rad;varying vec3 col;uniform float scale;void main(){col=tint;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=rad>0.?projectionMatrix*p:vec4(3.,3.,3.,1.);gl_PointSize=clamp(rad*scale/max(0.1,-p.z),0.,48.);}",
      fragmentShader:
        "varying vec3 col;void main(){vec2 p=(gl_PointCoord-.5)*2.;float a=max(0.,1.-dot(p,p));if(a<.03)discard;gl_FragColor=vec4(col,a*a);}",
    });
    this.mesh = new T.Points(geom, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
    this.lines = new Float32Array(this.n * 6);
    this.streak = new Uint8Array(this.n);
    const lg = new T.BufferGeometry();
    lg.setAttribute("position", new T.BufferAttribute(this.lines, 3));
    this.streaks = new T.LineSegments(
      lg,
      new T.LineBasicMaterial({
        color: 0xffcb78,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 6;
    scene.add(this.streaks);
    this.smN = 130;
    this.smP = new Float32Array(this.smN * 3);
    this.smAge = new Float32Array(this.smN);
    this.smAge.fill(2);
    this.smRad = new Float32Array(this.smN);
    this.smV = new Float32Array(this.smN * 3);
    this.smNext = 0;
    const sg = new T.BufferGeometry();
    sg.setAttribute("position", new T.BufferAttribute(this.smP, 3));
    sg.setAttribute("rad", new T.BufferAttribute(this.smRad, 1));
    sg.setAttribute("age", new T.BufferAttribute(this.smAge, 1));
    this.smoke = new T.Points(
      sg,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: this.mat.uniforms,
        vertexShader:
          "attribute float age;attribute float rad;varying float t;uniform float scale;void main(){t=age;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(rad*(1.+age*2.7)*scale/max(.1,-p.z),1.,96.);}",
        fragmentShader:
          "varying float t;void main(){if(t>=1.)discard;vec2 p=gl_PointCoord*2.-1.;float f=max(0.,1.-dot(p,p));gl_FragColor=vec4(.11,.12,.12,.40*f*f*(1.-t));}",
      }),
    );
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
    this.skidN = 760;
    this.skids = new Float32Array(this.skidN * 18);
    this.skidNext = 0;
    const tg = new T.BufferGeometry();
    tg.setAttribute("position", new T.BufferAttribute(this.skids, 3));
    this.track = new T.Mesh(
      tg,
      new T.MeshBasicMaterial({
        color: 0x151b1c,
        transparent: true,
        opacity: 0.19,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    this.track.frustumCulled = false;
    scene.add(this.track);
    this.chipPool = Array.from({ length: 128 }, () => ({
      pose: new T.Object3D(),
      velocity: new T.Vector3(),
      spin: new T.Vector3(),
      tint: new T.Color(),
      life: 0,
    }));
    this.nextChip = 0;
    this.chips = new T.InstancedMesh(
      new T.IcosahedronGeometry(1, 0),
      new T.MeshStandardMaterial({
        metalness: 0.76,
        roughness: 0.35,
        flatShading: true,
      }),
      this.chipPool.length,
    );
    this.chips.count = 0;
    this.chips.setColorAt(0, new T.Color(0xffffff));
    this.chips.frustumCulled = false;
    this.chips.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(this.chips);
    this.flash = new T.PointLight(0xffa151, 0, 4);
    scene.add(this.flash);
  }
  traces(b) {
    const vel = b.body.linvel(),
      p = b.body.translation();
    if (
      !b.live ||
      !Array.from(b.tireSupports.values()).some(
        (s) => s.ground && s.load > 0.001,
      )
    ) {
      b.trackPrev = null;
      return;
    }
    const f = new T.Vector3(0, 0, 1).applyQuaternion(b.rig.quaternion),
      side = new T.Vector3(f.z, 0, -f.x).normalize();
    const here = [-1, 1].map(
      (s) =>
        new T.Vector3(p.x + s * 0.32 * side.x, 0.011, p.z + s * 0.32 * side.z),
    );
    const slipping =
      Math.abs(vel.x * side.x + vel.z * side.z) > 0.41 ||
      Math.abs(b.body.angvel().y) > 1.35 ||
      b.boost > 0;
    if (slipping && b.trackPrev) {
      for (let j = 0; j < 2; j++) {
        const a = b.trackPrev[j],
          z = here[j];
        if (a.distanceToSquared(z) < 0.00015) continue;
        const width = side.clone().multiplyScalar(0.045);
        const corners = [
          a.clone().sub(width),
          a.clone().add(width),
          z.clone().sub(width),
          z.clone().add(width),
        ];
        let o = (this.skidNext++ % this.skidN) * 18;
        for (const k of [0, 1, 2, 1, 3, 2]) {
          corners[k].toArray(this.skids, o);
          o += 3;
        }
        this.track.geometry.attributes.position.needsUpdate = true;
      }
    }
    b.trackPrev = here;
  }
  scatterChips(point, normal, power, paint) {
    const count = Math.floor(2 + 4.5 * power);
    const heading = Math.atan2(normal?.x || 0, normal?.z || 0);
    for (let i = 0; i < count; i++) {
      const item = this.chipPool[this.nextChip++ % this.chipPool.length];
      const angle =
        heading +
        (i % 2 ? 1 : -1) * Math.PI * 0.5 +
        (Math.random() - 0.5) * 1.14;
      const speed = (0.8 + power * 1.35) * (0.44 + 0.68 * Math.random());
      const size = (0.011 + Math.random() * 0.018) * (1 + 0.17 * power);
      item.pose.position.copy(point);
      item.pose.position.y += 0.035;
      item.pose.rotation.set(
        Math.random() * 6,
        Math.random() * 6,
        Math.random() * 6,
      );
      item.pose.scale.set(
        size * 0.93,
        size * 0.3,
        size * (1.1 + Math.random() * 1.7),
      );
      item.velocity.set(
        Math.sin(angle) * speed,
        0.45 + Math.random() * (0.65 + power * 0.65),
        Math.cos(angle) * speed,
      );
      item.spin.set(
        Math.random() * 17 - 8,
        Math.random() * 19 - 9,
        Math.random() * 17 - 8,
      );
      item.tint.set(i % 4 === 0 && paint ? paint : i % 2 ? 0xc3c6c6 : 0x777e81);
      item.life = 0.67 + Math.random() * 0.42;
    }
  }
  advanceChips(dt) {
    let count = 0;
    for (const item of this.chipPool) {
      if (item.life <= 0) continue;
      item.life -= dt;
      const pose = item.pose;
      item.velocity.y -= 9.8 * dt;
      pose.position.addScaledVector(item.velocity, dt);
      pose.rotation.x += item.spin.x * dt;
      pose.rotation.y += item.spin.y * dt;
      pose.rotation.z += item.spin.z * dt;
      if (pose.position.y < 0.018) {
        pose.position.y = 0.018;
        item.velocity.y = Math.abs(item.velocity.y) * 0.27;
        item.velocity.x *= 0.76;
        item.velocity.z *= 0.76;
        item.spin.multiplyScalar(0.74);
      }
      if (item.life < 0.18) pose.scale.multiplyScalar(Math.exp(-dt * 12));
      pose.updateMatrix();
      this.chips.setMatrixAt(count, pose.matrix);
      this.chips.setColorAt(count++, item.tint);
    }
    this.chips.count = count;
    if (count) {
      this.chips.instanceMatrix.needsUpdate = true;
      this.chips.instanceColor.needsUpdate = true;
    }
  }
  event(kind, p, power, b, dir) {
    if(kind==="oil"){
      const geo=new T.CircleGeometry(.57,36),v=geo.attributes.position;
      for(let i=1;i<v.count;i++){const scale=1+.09*Math.sin(i/36*Math.PI*10);v.setXY(i,v.getX(i)*scale,v.getY(i)*scale);}
      const oil=new T.Mesh(geo,new T.MeshPhysicalMaterial({color:0x171b1c,roughness:.27,metalness:.48,iridescence:.9,iridescenceIOR:1.33,transparent:true,opacity:.48,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3}));
      oil.rotation.x=-Math.PI/2;oil.position.copy(p);this.scene.add(oil);this.decals.push({o:oil,life:6});return;
    }
    const burst = this.pyro.event(kind, p, power, b, dir);
    if (["land", "squeal", "rubber", "tire-metal"].includes(kind)) return;
    if (kind === "scrape") {
      this.sparks.emit(p, dir, power, true);
      return;
    }
    if (kind === "roof") {
      this.pyro.puff(p, new T.Vector3(0, 0.19, 0), 0.32, 0.37, 9, 15, {
        strength: 0.53,
        rise: 0.03,
      });
      return;
    }
    const impact = kind === "hit";
    // [ТЗ3 BUG-08] Отрыв детали тоже разбрасывает болты и сколы (раньше только удар).
    if ((impact && power > 0.58) || kind === "break")
      this.scatterChips(p, dir, Math.max(power, kind === "break" ? 0.9 : 0), b?.stats.color);
    const hotMetal = impact || kind === "cut" || kind === "break";
    if (hotMetal && !impact) this.sparks.emit(p, dir, power);
    const n = hotMetal
      ? 0
      : burst
        ? 60
        : kind === "flare"
          ? 22
          : kind === "fire"
            ? 3
            : kind === "ice"
              ? 48
              : 28;
    const flame = kind === "fire" || kind === "flare",
      cool = ["arc", "ice", "boost"].includes(kind);
    if (kind === "ice") {
      const g = new T.PlaneGeometry(2, 2),
        m = new T.MeshBasicMaterial({
          color: 0x9de8ff,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        });
      const o = new T.Mesh(g, m);
      o.rotation.x = -Math.PI / 2;
      o.position.set(p.x, 0.024, p.z);
      this.scene.add(o);
      this.decals.push({ o, life: 4 });
    }
    for (let j = 0; j < n; j++) {
      let k = this.cur++ % this.n,
        i = k * 3,
        rad =
          (flame ? 0.038 : kind === "hit" ? 0.038 : 0.045) *
          (0.5 + Math.random()),
        spread = flame ? 0.74 : burst ? 7.3 : 2.9 + power * 1.45;
      this.p.set([p.x, p.y + 0.065, p.z], i);
      let push = flame ? (kind === "flare" ? 6 : 3.3) : 0.5;
      this.v.set(
        [
          (Math.random() - 0.5) * spread + (dir?.x || 0) * push,
          0.4 + Math.random() * (flame ? 1.2 : burst ? 4.5 : 2.7),
          (Math.random() - 0.5) * spread + (dir?.z || 0) * push,
        ],
        i,
      );
      this.c.set(
        cool
          ? [0.25 + 0.4 * Math.random(), 0.78, 1]
          : [1, 0.26 + Math.random() * 0.56, 0.07 + Math.random() * 0.18],
        i,
      );

      this.life[k] =
        (impact ? 0.18 + Math.min(power, 3) * 0.07 : flame ? 0.53 : 0.31) +
        Math.random() * 0.27;
      this.size[k] = rad;
      this.streak[k] = burst || ["hit", "cut", "break"].includes(kind) ? 1 : 0;
    }
    if (impact && power > 0.52) {
      const tangent = new T.Vector3(dir?.z || 0, 0, -(dir?.x || 0)).normalize();
      for (const sign of [-1, 1]) {
        for (let k = 0; k < Math.min(4, Math.ceil(power)); k++) {
          const velocity = tangent
            .clone()
            .multiplyScalar(sign * power * (0.55 + Math.random()));
          velocity.y = 0.15 + Math.random() * 0.32;
          this.pyro.puff(
            p,
            velocity,
            0.26 + power * 0.16,
            0.43 + Math.random() * 0.36,
            9,
            15,
            { expand: 2.4, rise: 0.1, strength: 0.48 },
          );
        }
      }
    }
    // [ТЗ3 BUG-08] Было мёртвое условие: "break" проверялся внутри servo||boost. Теперь дым при отрыве есть.
    if (kind === "servo" || kind === "boost" || kind === "break") {
      for (let j = 0; j < (kind === "break" ? 8 : 2); j++) {
        const k = this.smNext++ % this.smN,
          o = k * 3;
        this.smAge[k] = 0;
        this.smP.set(
          [
            p.x + (Math.random() - 0.5) * 0.16,
            p.y + 0.13,
            p.z + (Math.random() - 0.5) * 0.16,
          ],
          o,
        );
        this.smRad[k] = 0.22 + Math.random() * 0.18;
        this.smV.set(
          [
            0.11 + (dir?.x || 0) * 0.24,
            0.42 + Math.random() * 0.42,
            0.09 + (dir?.z || 0) * 0.24,
          ],
          o,
        );
      }
    }
    if (kind === "break" || kind === "hit" || kind === "flare") {
      this.flash.position.copy(p);
      this.flash.position.y += 0.36;
      this.flash.intensity = 2.6 * power;
    }
    return !!burst;
  }
  step(d) {
    this.pyro.step(d);
    this.sparks.step(d);
    this.advanceChips(d);
    for (let k = 0; k < this.n; k++) {
      if (this.life[k] <= 0) continue;
      let i = k * 3;
      this.life[k] -= d;
      this.v[i + 1] -= 5.1 * d;
      for (let j = 0; j < 3; j++) this.p[i + j] += d * this.v[i + j];
      if (this.p[i + 1] < 0.04) {
        this.p[i + 1] = 0.04;
        this.v[i + 1] = Math.abs(this.v[i + 1]) * 0.24;
      }
      if (this.life[k] <= 0) this.size[k] = 0;
    }
    for (let k = 0; k < this.n; k++) {
      if (!this.streak[k]) continue;
      const i = k * 3,
        z = k * 6;
      if (this.life[k] <= 0) {
        this.lines.fill(0, z, z + 6);
        this.streak[k] = 0;
        continue;
      }
      for (let j = 0; j < 3; j++) {
        this.lines[z + j] = this.p[i + j];
        this.lines[z + 3 + j] = this.p[i + j] - this.v[i + j] * 0.048;
      }
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;
    for (let k = 0; k < this.smN; k++) {
      if (this.smAge[k] >= 1) continue;
      this.smAge[k] += d * 0.83;
      for (let j = 0; j < 3; j++)
        this.smP[k * 3 + j] += d * this.smV[k * 3 + j];
    }
    for (const a of Object.values(this.smoke.geometry.attributes))
      a.needsUpdate = true;
    for (const a of Object.values(this.mesh.geometry.attributes))
      a.needsUpdate = true;
    this.flash.intensity *= Math.exp(-15 * d);
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const a = this.decals[i];
      a.life -= d;
      a.o.material.opacity = 0.32 * Math.min(1, Math.max(0, a.life));
      if (a.life <= 0) {
        a.o.removeFromParent();
        a.o.geometry.dispose();
        a.o.material.dispose();
        this.decals.splice(i, 1);
      }
    }
  }
  clear() {
    this.pyro.clear();
    this.sparks.clear();
    for (const chip of this.chipPool) chip.life = 0;
    this.chips.count = 0;
    this.flash.intensity = 0;
    this.smAge.fill(2);
    this.skids.fill(0);
    this.track.geometry.attributes.position.needsUpdate = true;
    this.life.fill(0);
    this.size.fill(0);
    this.decals.forEach((a) => {
      a.o.removeFromParent();
      a.o.geometry.dispose();
      a.o.material.dispose();
    });
    this.decals = [];
    this.step(0);
  }
}
export class Sound {
  constructor() {
    this.muted = false;
    // [ТЗ3 BUG-09] Общая громкость 0..1, хранится между запусками.
    this.volume = 1;
    try {
      const v = parseFloat(localStorage.getItem("tts_volume"));
      if (v >= 0 && v <= 1) this.volume = v;
      this.muted = localStorage.getItem("tts_muted") === "1";
    } catch (e) {}
  }
  level() {
    return this.muted ? 0 : 0.43 * this.volume;
  }
  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem("tts_volume", String(this.volume));
    } catch (e) {}
    if (this.ctx)
      this.bus.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.04);
  }
  // [ТЗ3 BUG-05] Панорама от камеры: проекция «камера → точка» на правый вектор камеры.
  panOf(p) {
    const c = this.camera;
    if (!c) return Math.min(0.85, Math.max(-0.85, p.x * 0.09));
    const e = c.matrixWorld.elements;
    const dx = p.x - e[12],
      dz = p.z - e[14];
    const side = dx * e[0] + dz * e[2];
    return Math.min(0.85, Math.max(-0.85, side * 0.18));
  }
  start() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const c = this.ctx;
      this.bus = c.createGain();
      this.bus.gain.value = this.level();
      const comp = c.createDynamicsCompressor();
      this.bus.connect(comp).connect(c.destination);
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.engines = new EngineAudio(c, this.bus);
      this.iron = new ImpactAudio(c, this.bus);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }
  mute(v) {
    this.muted = v;
    try {
      localStorage.setItem("tts_muted", v ? "1" : "0");
    } catch (e) {}
    if (this.ctx)
      this.bus.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.04);
  }
  tone(freq, end, duration, vol, type = "sine", pan = 0) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx,
      t = c.currentTime,
      o = c.createOscillator(),
      g = c.createGain(),
      p = c.createStereoPanner();
    p.pan.value = pan;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(end, t + duration);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(p).connect(this.bus);
    o.start();
    o.stop(t + duration + 0.01);
  }
  noiseAt(f, dur, vol, pan = 0, q = 0.65) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx,
      t = c.currentTime,
      o = c.createBufferSource(),
      g = c.createGain(),
      p = c.createStereoPanner(),
      fil = c.createBiquadFilter();
    o.buffer = this.noise;
    o.loop = true;
    fil.type = "bandpass";
    fil.frequency.value = f;
    fil.Q.value = q;
    p.pan.value = pan;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(fil).connect(g).connect(p).connect(this.bus);
    o.start();
    o.stop(t + dur + 0.02);
  }
  fx(kind, p, n, b, burst = false) {
    if(kind==="oil")return;
    const pan = this.panOf(p); // [ТЗ3 BUG-05] было p.x * 0.09 — без учёта поворота камеры
    if (burst) {
      this.tone(113, 34, 0.43, 0.65, "sine", pan);
      this.noiseAt(310, 0.46, 0.78, pan, 0.5);
      this.noiseAt(2350, 0.12, 0.48, pan);
    }
    if (["hit", "cut", "break"].includes(kind)) {
      if (!this.ctx || this.muted) return;
      const sampled = this.iron.strike(kind, n, b?.stats.mass, pan);
      if (!sampled) this.noiseAt(1250, 0.12, 0.28 * n, pan);
      if (n > 1.3)
        this.tone(88, 39, 0.14, Math.min(0.34, n * 0.1), "sine", pan);
      if (kind === "break") this.cheer(pan);
    } else if (kind === "scrape") {
      this.noiseAt(2900, 0.19, 0.12 * n, pan, 2.1);
      this.noiseAt(1100, 0.17, 0.13 * n, pan);
    } else if (kind === "tire-metal") {
      this.noiseAt(840, 0.19, 0.24 * n, pan, 1.1);
      this.tone(470 + n * 95, 390 + n * 65, 0.12, 0.06 * n, "triangle", pan);
    } else if (kind === "rubber" || kind === "squeal") {
      this.noiseAt(kind === "squeal" ? 1780 : 460, 0.095, 0.13 * n, pan, 4.0);
      if (kind === "squeal")
        this.tone(910, 635, 0.08, 0.046 * n, "triangle", pan);
    } else if (kind === "roof") {
      if (this.ctx && !this.muted)
        this.iron.strike("hit", 1.3 * n, b?.stats.mass, pan);
      this.tone(110, 46, 0.18, 0.27 * n, "triangle", pan);
    } else if (kind === "land") {
      this.tone(88, 44, 0.12, 0.19 * Math.min(1.5, n), "sine", pan);
      this.noiseAt(380, 0.08, 0.095 * n, pan);
    } else if (kind === "fire" || kind === "flare")
      this.noiseAt(780, 0.2, 0.17, pan);
    else if (kind === "ice") this.noiseAt(4500, 0.55, 0.31, pan, 2);
    else if (kind === "arc") this.tone(490, 88, 0.25, 0.25, "sawtooth", pan);
    else if (kind === "boost") this.tone(95, 480, 0.31, 0.16, "triangle", pan);
    else this.tone(265, 90, 0.16, 0.13, "square", pan);
  }
  // [ТЗ3 BUG-07] A single filtered loop for each pair of sliding panels.
  friction(key,mode,point,power){
    this.rubs??=new Map();let voice=this.rubs.get(key);
    if(mode==="end"){if(voice){voice.gain.gain.setTargetAtTime(.0001,this.ctx.currentTime,.018);voice.source.stop(this.ctx.currentTime+.09);this.rubs.delete(key);}return;}
    if(!this.ctx||this.muted)return;
    const c=this.ctx;
    if(!voice){const source=c.createBufferSource(),filter=c.createBiquadFilter(),gain=c.createGain(),pan=c.createStereoPanner();
      source.buffer=this.noise;source.loop=true;filter.type="bandpass";filter.Q.value=1.6;gain.gain.value=0;
      source.connect(filter).connect(gain).connect(pan).connect(this.bus);source.start();
      source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();pan.disconnect();};
      voice={source,filter,gain,pan};this.rubs.set(key,voice);}
    voice.pan.pan.setTargetAtTime(this.panOf(point),c.currentTime,.04);
    voice.gain.gain.setTargetAtTime(Math.min(.27,power*.15),c.currentTime,.025);
    voice.filter.frequency.setTargetAtTime(740+power*1300,c.currentTime,.035);
  }
  stopFriction(){if(this.rubs)for(const key of this.rubs.keys())this.friction(key,"end");}
  cheer(pan = 0) {
    this.noiseAt(420,.72,.24,-pan*.45,.45);
    this.noiseAt(1150, 1.16, 0.36, pan);
    this.tone(1850, 1550, 0.45, 0.04, "sine", pan);
  }
  drive(bots = [], focus, camera) {
    this.camera = camera; // [ТЗ3 BUG-05] нужна для панорамы ударов
    this.engines?.update(bots, focus, camera);
  }
}
