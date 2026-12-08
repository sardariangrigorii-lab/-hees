import * as T from "three";

// Each strip spans the actual flight path over a short exposure. Its hot tip cools independently.
export class ImpactSparks {
  constructor(scene) {
    this.pool = Array.from({ length: 650 }, () => ({
      p: new T.Vector3(),
      v: new T.Vector3(),
      life: 0,
    }));
    this.cursor = 0;
    const geo = new T.InstancedBufferGeometry();
    geo.setAttribute(
      "position",
      new T.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3),
    );
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const attr = (name, n) => {
      const a = new T.InstancedBufferAttribute(
        new Float32Array(this.pool.length * n),
        n,
      ).setUsage(T.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    this.head = attr("head", 3);
    this.tail = attr("tail", 3);
    this.thermal = attr("thermal", 3);
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { viewport: { value: new T.Vector2(1000, 700) } },
      vertexShader: `
        attribute vec3 head,tail,thermal;
        uniform vec2 viewport;
        varying vec2 uvSpark;
        varying vec2 heat;
        void main(){
          vec4 h=projectionMatrix*modelViewMatrix*vec4(head,1.);
          vec4 t=projectionMatrix*modelViewMatrix*vec4(tail,1.);
          vec2 dir=(h.xy/max(.001,h.w)-t.xy/max(.001,t.w))*viewport;
          vec2 along=length(dir)>.01?normalize(dir):vec2(0.,1.);
          vec2 perp=vec2(-along.y,along.x);
          float u=position.x;
          vec4 p=mix(t,h,u);
          float width=clamp(thermal.y*projectionMatrix[1][1]*viewport.y/max(.05,p.w),.85,4.0);
          p.xy+=(perp*position.y*width*mix(.28,1.,u)+along*(u-.5)*width)*2./viewport*p.w;
          gl_Position=p;
          uvSpark=vec2(u,position.y);heat=thermal.xz;
        }`,
      fragmentShader: `
        varying vec2 uvSpark,heat;
        void main(){
          float across=max(0.,1.-abs(uvSpark.y));
          float hot=clamp(heat.x,0.,1.);
          float along=smoothstep(0.,.66,uvSpark.x)*(1.-smoothstep(.88,1.,uvSpark.x));
          vec3 steel=mix(vec3(.94,.13,.012),vec3(1.,.63,.19),smoothstep(.12,.7,hot));
          steel=mix(steel,vec3(1.,.93,.74),smoothstep(.60,1.,hot)*along);
          float brightness=across*across*(.16+.84*along)*min(1.,hot*4.)*heat.y;
          gl_FragColor=vec4(steel,brightness);
        }`,
    });
    this.mesh = new T.Mesh(geo, mat);
    geo.instanceCount = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.onBeforeRender = (renderer) =>
      renderer.getDrawingBufferSize(mat.uniforms.viewport.value);
    scene.add(this.mesh);
  }
  emit(p, dir, power, directional = false) {
    const heading = Math.atan2(dir?.x || 0, dir?.z || 0),
      fav = Math.random() < 0.5 ? 1 : -1;
    const count = Math.floor(3 + 17 * power + 4.0 * power * power);
    for (let i = 0; i < count; i++) {
      const s = this.pool[this.cursor++ % this.pool.length];
      const side = Math.random() < 0.72 ? fav : -fav;
      const jet =
        heading +
        (directional ? 0 : side * 1.52) +
        (Math.random() + Math.random() - 1) * (0.65 + 0.25 * Math.random());
      const speed =
        (0.8 + 1.85 * power) * (0.22 + Math.pow(Math.random(), 1.4) * 1.1);
      const at = (Math.random() - 0.5) * 0.11;
      s.p.set(
        p.x + Math.cos(heading) * at,
        Math.max(0.04, p.y + 0.012 + Math.random() * 0.045),
        p.z - Math.sin(heading) * at,
      );
      s.v.set(
        Math.sin(jet) * speed,
        (0.09 + Math.random() ** 2 * 0.56) * speed,
        Math.cos(jet) * speed,
      );
      s.max = s.life =
        0.08 + Math.random() ** 1.5 * 0.34 + Math.min(0.2, power * 0.047);
      s.width = 0.002 + 0.004 * Math.random();
      s.exposure = 0.01 + 0.017 * Math.random();
      s.drag = 1.0 + 2.8 * Math.random();
      s.bounces = 0;
      s.bright = 0.65 + Math.random() * 0.35;
    }
  }
  step(dt) {
    let n = 0;
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) continue;
      s.v.multiplyScalar(Math.exp(-s.drag * dt));
      s.v.y -= 9.81 * dt;
      s.p.addScaledVector(s.v, dt);
      if (s.p.y < 0.021) {
        s.p.y = 0.021;
        s.v.y = Math.abs(s.v.y) * 0.31;
        s.v.x *= 0.67;
        s.v.z *= 0.67;
        s.bounces++;
        s.bright *= 0.72;
        if (s.bounces > 2) s.life = Math.min(s.life, 0.04);
      }
      const exposure = Math.min(s.max - s.life + 0.004, s.exposure);
      this.head.setXYZ(n, s.p.x, s.p.y, s.p.z);
      this.tail.setXYZ(
        n,
        s.p.x - s.v.x * exposure,
        Math.max(0.02, s.p.y - s.v.y * exposure),
        s.p.z - s.v.z * exposure,
      );
      this.thermal.setXYZ(n, s.life / s.max, s.width, s.bright);
      n++;
    }
    this.mesh.geometry.instanceCount = n;
    if (n) {
      for (const a of [this.head, this.tail, this.thermal])
        a.needsUpdate = true;
    }
  }
  clear() {
    for (const s of this.pool) s.life = 0;
    this.mesh.geometry.instanceCount = 0;
  }
}
