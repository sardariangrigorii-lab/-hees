import * as T from "three";
export class Broadcast {
  constructor() {
    this.cam = new T.PerspectiveCamera(38, 1, 0.08, 120);
    this.target = new T.Vector3();
    this.next = 0;
    this.initial = true;
  }
  open() {
    if (this.win && !this.win.closed) {
      this.win.focus();
      return true;
    }
    const win = window.open(
      "",
      "tabletop_smash_view",
      "popup,width=1080,height=660",
    );
    if (!win) return false;
    this.win = win;
    const doc = win.document;
    doc.open();
    doc.write(
      '<!doctype html><html lang="ru"><meta charset="utf-8"><title>Tabletop Smash · Трансляция</title><style>*{box-sizing:border-box}body{margin:0;background:#101414;color:#eef2e6;font-family:system-ui,sans-serif;overflow:hidden}canvas{width:100vw;height:100dvh;object-fit:contain;display:block}header,footer{position:absolute;left:3%;right:3%;display:flex;align-items:center;justify-content:space-between;text-shadow:0 2px 6px #000}header{top:4%}footer{bottom:4%;gap:16px}b{font-style:italic;letter-spacing:-.05em}small{border:1px solid #939c87;padding:5px 8px;border-radius:4px;font:600 11px monospace;background:#141a15bb}strong{font-size:clamp(20px,4vw,60px);letter-spacing:-.05em}button{background:#242b24;color:white;border:1px solid #677261;border-radius:4px;padding:5px 9px}</style><canvas></canvas><header><b>TABLETOP SMASH</b><button>Во весь экран</button></header><footer><div><small></small><br><strong></strong></div></footer></html>',
    );
    doc.close();
    this.canvas = doc.querySelector("canvas");
    this.ctx = this.canvas.getContext("2d", { alpha: false });
    doc.querySelector("button").onclick = () =>
      doc.documentElement.requestFullscreen?.();
    this.initial = true;
    return true;
  }
  close() {
    if (this.win && !this.win.closed) this.win.close();
    this.win = null;
  }
  draw(now, renderer, scene, heat, totals, round, phase, notice) {
    if (!this.win || this.win.closed || now < this.next || !heat) return;
    this.next = now + 1000 / 20;
    const active = heat.bots.filter((b) => b.live);
    let a = heat.outs.at(-1),
      b = null;
    if (!heat.closed && (!a || heat.t - (a.exitT || 0) > 1.6)) {
      let best = Infinity;
      for (const x of active)
        for (const y of active) {
          if (x.s >= y.s || x.team === y.team) continue;
          const dist = x.rig.position.distanceToSquared(y.rig.position);
          if (dist < best) {
            best = dist;
            a = x;
            b = y;
          }
        }
    }
    a = a || active[0] || heat.bots[0];
    const mid = a.rig.position.clone();
    if (b) mid.lerp(b.rig.position, 0.5);
    this.target.lerp(mid, this.initial ? 1 : 0.13);
    const span = b
      ? Math.min(5, a.rig.position.distanceTo(b.rig.position))
      : 0.6;
    const angle = 0.29 + Math.floor(heat.t / 9) * 1.71,
      d = 3.0 + span * 0.85,
      desired = new T.Vector3(
        Math.sin(angle) * d,
        1.8 + span * 0.5,
        Math.cos(angle) * d,
      ).add(this.target);
    this.cam.position.lerp(desired, this.initial ? 1 : 0.12);
    this.initial = false;
    this.cam.lookAt(this.target);
    const c = renderer.domElement;
    this.cam.aspect = c.width / c.height;
    this.cam.updateProjectionMatrix();
    renderer.render(scene, this.cam);
    if (this.canvas.width !== c.width || this.canvas.height !== c.height) {
      this.canvas.width = c.width;
      this.canvas.height = c.height;
    }
    this.ctx.drawImage(c, 0, 0);
    const doc = this.win.document;
    doc.querySelector("small").textContent =
      "РАУНД " + round + "  /  " + totals.join(" · ");
    doc.querySelector("strong").textContent = ["settle", "result"].includes(
      phase,
    )
      ? notice.split("\n")[0] || "Раунд завершён"
      : a.stats.name + (b ? "  ×  " + b.stats.name : "");
  }
}
