import * as T from "three";

// Arc coordinates follow the same world-space radius as the scoring rule.
export class RingLine {
  constructor(parent, radius) {
    this.radius = radius;
    const pos = [],
      uv = [],
      index = [],
      n = 48;
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        a = (u - 0.5) * 0.84;
      for (const [v, offset] of [
        [0, -0.17],
        [1, 0.31],
      ]) {
        pos.push(
          (radius + offset) * Math.cos(a),
          0.024,
          (radius + offset) * Math.sin(a),
        );
        uv.push(u, v);
      }
      if (i < n) {
        const k = i * 2;
        index.push(k, k + 1, k + 3, k, k + 3, k + 2);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setIndex(index);
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    this.arcs = Array.from({ length: 6 }, () => {
      const material = new T.ShaderMaterial({
        transparent: true,
        side: T.DoubleSide,
        depthWrite: false,
        uniforms: { level: { value: 0 }, outside: { value: 0 } },
        vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform float level,outside;varying vec2 v;void main(){
        float fade=1.-smoothstep(.20,.5,abs(v.x-.5));
        float line=1.-smoothstep(.12,.22,abs(v.y-.345));
        float hatch=step(.49,fract(v.x*20.+v.y*.97))*smoothstep(.40,.54,v.y)*(1.-smoothstep(.80,1.,v.y));
        float mark=(1.-smoothstep(.006,.018,abs(v.x-.5)))*outside;
        float a=max(max(line,.75*hatch),mark)*fade*level;
        vec3 col=mix(vec3(1.,.51,.045),vec3(1.,.12,.025),outside);
        gl_FragColor=vec4(mix(col,vec3(1.,.96,.79),mark),a);
        #include <colorspace_fragment>
      }`,
      });
      const arc = new T.Mesh(geo, material);
      arc.visible = false;
      arc.renderOrder = 2;
      parent.add(arc);
      return arc;
    });
  }
  update(heat, now, replay) {
    this.arcs.forEach((arc, i) => {
      const b = heat.bots[i];
      arc.visible = false;
      if (!b) return;
      const crossed =
        b.exitPoint && !replay && now - (b.exitVisualTime ?? -100) < 2.6;
      if (!crossed && !b.live && !replay) return;
      const p = crossed ? b.exitPoint : b.rig.position,
        d = Math.hypot(p.x, p.z);
      if (d < 0.01) return;
      const r = crossed ? b.exitRadius : replay ? heat.replayRadius : heat.r;
      const v = b.body.linvel(),
        approaching = Math.max(0, (p.x * v.x + p.z * v.z) / d);
      const warning = 0.95 + Math.min(1.75, approaching * 0.27);
      const fade = crossed
        ? 1
        : 1 - T.MathUtils.smoothstep(r - d, 0.1, warning);
      if (fade < 0.012) return;
      arc.visible = true;
      arc.rotation.y = -Math.atan2(p.z, p.x);
      arc.scale.set(r / this.radius, 1, r / this.radius);
      arc.material.uniforms.level.value = fade;
      arc.material.uniforms.outside.value = crossed ? 1 : 0;
    });
  }
}
