// [ТЗ3 TBL-03/04] Each player owns a persistent render target. Composite on the GPU.
import * as T from "three";
import { DrivingCamera } from "./driving-camera.js";
export class TableViews {
  constructor() {
    this.mode = "mixed";
    this.choices = [];
    this.slots = [];
    this.overlay = new T.Scene();
    this.lens = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    this.lens.position.z = 2;
  }
  active(s) {
    return this.mode === "sectors"
      ? this.choices[s] || 1
      : this.mode === "mixed"
        ? this.choices[s] || 0
        : 0;
  }
  cycle(s) {
    this.choices[s] =
      this.mode === "sectors"
        ? this.active(s) === 1
          ? 2
          : 1
        : ((this.choices[s] || 0) + 1) % 3;
  }
  reset() {
    for (const r of this.slots.filter(Boolean)) {
      r.target.dispose();
      r.plane.geometry.dispose();
      r.plane.material.dispose();
      this.overlay.remove(r.plane);
    }
    this.slots = [];
    this.choices = [];
  }
  draw(renderer, scene, heat, owners, seats, now) {
    if (this.mode === "arena") return;
    const size = renderer.getSize(new T.Vector2()),
      width = size.x,
      height = size.y;
    const single = this.mode === "sectors",
      cols = Math.ceil(heat.count / 2);
    let count = 0;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    for (let s = 0; s < heat.count; s++) {
      const choice = this.active(s);
      let slot = this.slots[s];
      if (!choice) {
        if (slot) slot.plane.visible = false;
        continue;
      }
      if (!slot) {
        const target = new T.WebGLRenderTarget(480, 270);
        target.texture.colorSpace = T.SRGBColorSpace;
        const plane = new T.Mesh(
          new T.PlaneGeometry(1, 1),
          new T.MeshBasicMaterial({
            map: target.texture,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
          }),
        );
        this.overlay.add(plane);
        slot = this.slots[s] = {
          target,
          plane,
          driver: new DrivingCamera(),
          next: now + (s % 2) * 16,
          last: 0,
        };
      }
      const [x, y, a] = seats[s];
      const plane = slot.plane;
      plane.visible = true;
      count++;
      let w = single
          ? (width / cols) * 0.96
          : Math.min(width * 0.235, height * 0.3, 320),
        h = single ? height * 0.47 : (w * 9) / 16;
      const theta = (-a * Math.PI) / 180;
      // Pixel-space projection preserves aspect when a side seat rotates its window by 90 degrees.
      const col = s < cols ? s : s - cols;
      const cx = single
        ? ((col + 0.5) * width) / cols
        : width * T.MathUtils.clamp(x / 100, 0.14, 0.86);
      const cy = single
        ? (s < cols ? 0.75 : 0.25) * height
        : height * T.MathUtils.clamp(y / 100, 0.19, 0.81);
      if (single && Math.abs(a) === 90) [w, h] = [h, w];
      plane.position.set(cx - width / 2, height / 2 - cy, 0);
      plane.rotation.z = theta;
      plane.scale.set(w, h, 1);
      if (now >= slot.next || !slot.last) {
        const delta = Math.min(0.09, (now - slot.last) / 1000 || 0.034),
          cam = slot.driver.update(
            choice === 1 ? "hood" : "chase",
            heat.bots[s],
            heat,
            owners,
            w / h,
            delta,
          );
        renderer.setRenderTarget(slot.target);
        renderer.render(scene, cam);
        slot.next = slot.last
          ? now + 1000 / 30 - 1
          : now + 1000 / 30 + (s % 2) * 16;
        slot.last = now;
      }
    }
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = shadows;
    if (!count) return;
    const cam = this.lens;
    cam.left = -width / 2;
    cam.right = width / 2;
    cam.top = height / 2;
    cam.bottom = -height / 2;
    cam.updateProjectionMatrix();
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.overlay, cam);
    renderer.autoClear = clear;
  }
}
