// [ТЗ3 REN-01/05] «Вау-слой» постобработки: свечение только ярких источников (искры, огонь, дуга),
// тональная компрессия AgX, лёгкая виньетка и плёночное зерно — признаки настоящей съёмки.
// Включается параметром адреса ?wow=1 (по умолчанию выключено, чтобы не менять приёмку и тесты).
// Gemini: подбери силы на реальном экране и, если частота кадров держится, включи по умолчанию.
import * as T from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

export const WOW = {
  bloomStrength: 0.42, // ТЗ: 0,35–0,5
  bloomRadius: 0.35,
  bloomThreshold: 1.0, // светится только то, что ярче 1,0 (окрашенная броня — никогда)
  grain: 0.015, // 1,5 %
  vignette: 0.08, // 8 %
  exposure: 1.0,
};

const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    grain: { value: WOW.grain },
    vignette: { value: WOW.vignette },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, grain, vignette; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 0.75, dot(d, d) * 2.0);
      c.rgb += (hash(vUv * 1000.0) - 0.5) * grain;
      gl_FragColor = c;
    }`,
};

export function wanted() {
  try {
    return new URLSearchParams(location.search).get("wow") === "1";
  } catch (e) {
    return false;
  }
}

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    // AgX есть в three r160: не пережигает оранжевый Jackal и бирюзовый Viper.
    if (T.AgXToneMapping !== undefined) renderer.toneMapping = T.AgXToneMapping;
    renderer.toneMappingExposure = WOW.exposure;
    const size = renderer.getSize(new T.Vector2());
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(new T.Scene(), new T.PerspectiveCamera());
    this.bloom = new UnrealBloomPass(
      size.clone(),
      WOW.bloomStrength,
      WOW.bloomRadius,
      WOW.bloomThreshold,
    );
    this.film = new ShaderPass(FilmShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.film);
    this.w = 0;
    this.h = 0;
  }
  render(scene, camera, time = 0) {
    const s = this.renderer.getSize(new T.Vector2()),
      pr = this.renderer.getPixelRatio();
    if (s.x !== this.w || s.y !== this.h || pr !== this.pr) {
      this.w = s.x;
      this.h = s.y;
      this.pr = pr;
      this.composer.setPixelRatio(pr);
      this.composer.setSize(s.x, s.y);
      // Свечение на половинном разрешении — дешевле, визуально не хуже.
      this.bloom.resolution.set(s.x * 0.5, s.y * 0.5);
    }
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.film.uniforms.time.value = time % 100;
    this.composer.render();
  }
}
