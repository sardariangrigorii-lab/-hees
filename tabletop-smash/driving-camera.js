import * as T from "three";

export const views = [
  ["chase", "За машиной"],
  ["hood", "С капота"],
  ["top", "Сверху близко"],
  ["table", "Общий стол"],
];
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const clamp = T.MathUtils.clamp;
export const TABLE_FOV = 28; // [ТЗ3 TBL-02] градусы по вертикали, допустимо 25–35
export class DrivingCamera {
  constructor() {
    this.cam = new T.PerspectiveCamera(44, 1, 0.028, 150);
    this.ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 120);
    // [ТЗ3 TBL-02] Общий стол: перспективная камера строго сверху с узким объективом.
    // Ортографическая камера делала вид плоским; узкая перспектива показывает борта машин у края.
    this.overhead = new T.PerspectiveCamera(TABLE_FOV, 1, 1, 200);
    this.pos = V();
    this.aim = V();
    this.yaw = 0;
    this.half = 0;
    this.viewPoint = V();
    this.pullback = 0;
    this.key = "";
  }
  update(mode, focus, heat, owners, aspect, dt, crossing = null) {
    const key = mode + "/" + focus.s,
      cut = !this.key || mode !== this.key.split("/")[0];
    if (!cut && key !== this.key) this.transfer = 0.85;
    if (cut) this.transfer = 0;
    this.transfer = Math.max(0, (this.transfer || 0) - dt);
    this.key = key;
    const blend = (k) =>
      cut ? 1 : 1 - Math.exp(-(this.transfer > 0 ? Math.min(k, 5) : k) * dt);
    const p = focus.rig.position,
      raw = V(0, 0, 1).applyQuaternion(focus.rig.quaternion);
    const upright = V(0, 1, 0).applyQuaternion(focus.rig.quaternion).y;
    const recovery = focus.live
      ? 1 - T.MathUtils.smoothstep(upright, 0.12, 0.72)
      : 1;
    this.recovery = T.MathUtils.lerp(this.recovery ?? 0, recovery, blend(5));
    const yaw = Math.atan2(raw.x, raw.z);
    if (cut) this.yaw = yaw;
    else if (upright > 0.25 && Math.hypot(raw.x, raw.z) > 0.15)
      this.yaw +=
        Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) *
        blend(mode === "hood" ? 24 : 10);
    const f = V(Math.sin(this.yaw), 0, Math.cos(this.yaw)),
      right = V(-f.z, 0, f.x);
    if (mode === "top" || mode === "table") {
      const aim = V();
      let half;
      if (mode === "top") {
        aim.copy(p);
        const enemy = heat.bots
          .filter((b) => b.live && b.team !== focus.team)
          .reduce(
            (a, b) =>
              !a ||
              a.rig.position.distanceToSquared(p) >
                b.rig.position.distanceToSquared(p)
                ? b
                : a,
            null,
          );
        if (enemy) {
          const delta = enemy.rig.position.clone().sub(p);
          delta.clampLength(0, 1.35);
          aim.addScaledVector(delta, 0.45);
        }
        half = 2.46 / Math.min(1, aspect);
      } else {
        const humans = heat.bots.filter((b) => owners[b.s] != null && b.live);
        if (humans.length >= 2) {
          const visible = heat.bots.filter((b) => b.live);
          const bounds = new T.Box3().setFromPoints(
            visible.map((b) => b.rig.position),
          );
          bounds.getCenter(aim);
          const span = bounds.getSize(V());
          half = Math.max(
            2.9,
            (span.x * 0.5 + 1.55) / aspect,
            span.z * 0.5 + 1.65,
          );
        } else half = (heat.baseR + 1.05) / Math.min(1, aspect);
      }
      aim.y = 0.15;
      if (mode === "table") {
        // [ТЗ3 TBL-02] Центр кадра почти над центром стола, чтобы дальние игроки не теряли своих.
        aim.x = clamp(aim.x, -heat.baseR * 0.2, heat.baseR * 0.2);
        aim.z = clamp(aim.z, -heat.baseR * 0.2, heat.baseR * 0.2);
        half *= 1.08; // запас: в перспективе крыши у края кадра выглядят крупнее
      }
      this.aim.lerp(aim, blend(cut ? 20 : mode === "table" ? 4 : 13));
      // [ТЗ3 TBL-02] На столе высота камеры меняется плавно (без рывков масштаба).
      this.half = T.MathUtils.lerp(this.half, half, blend(mode === "table" ? 2.5 : 12));
      if (mode === "table") {
        const c = this.overhead;
        c.aspect = aspect;
        c.fov = TABLE_FOV;
        const h = this.half / Math.tan(T.MathUtils.degToRad(TABLE_FOV / 2));
        c.near = Math.max(0.5, h * 0.4);
        c.far = h + 40;
        c.position.set(this.aim.x, this.aim.y + h, this.aim.z);
        c.up.set(0, 0, -1);
        c.lookAt(this.aim);
        c.updateProjectionMatrix();
        return c;
      }
      const c = this.ortho;
      c.left = -aspect * this.half;
      c.right = -c.left;
      c.bottom = -this.half;
      c.top = this.half;
      c.position.copy(this.aim).add(V(0, 20, mode === "top" ? 7.2 : 3.2));
      c.up.set(0, 0, -1);
      c.lookAt(this.aim);
      c.updateProjectionMatrix();
      return c;
    }
    const hood = mode === "hood",
      c = this.cam;
    c.aspect = aspect;
    c.fov = hood ? 71 : 46;
    c.updateProjectionMatrix();
    // [ТЗ3 BUG-02] Точка «с капота» — впереди центра масс, у носа (было −0.5 м, т.е. позади центра).
    const back = hood
      ? 0.22 * (focus.m?.length || 1.6) - 2.1 * this.recovery
      : (-2.67 - 0.58 * this.recovery) / Math.min(1, aspect * 1.12);
    const target = p
      .clone()
      .addScaledVector(
        f,
        hood
          ? 3.5 * (1 - this.recovery) + 0.27 * this.recovery
          : 0.73 * (1 - this.recovery),
      );
    target.y = hood ? p.y + 0.13 : p.y + 0.22;
    const desired = p
      .clone()
      .addScaledVector(f, back)
      .addScaledVector(right, hood ? 0 : 0.45);
    desired.y =
      p.y +
      (hood
        ? (focus.roofHeight || 0.4) * 0.82 + 0.07 + this.recovery * 0.96 // [ТЗ3 BUG-02] высота капота
        : 1.33 + this.recovery * 0.24);
    if (crossing) {
      const centre = crossing.exitPoint,
        car = crossing.rig.position;
      const aim = centre.clone().lerp(car, 0.5);
      aim.y = Math.max(0.16, car.y * 0.45);
      const outward = centre.clone().normalize(),
        tangent = V(-outward.z, 0, outward.x);
      if (this.pos.clone().sub(aim).dot(tangent) < 0) tangent.negate();
      const distance =
        (3.8 + car.distanceTo(centre) * 0.68) / Math.min(1, aspect);
      const vantage = aim
        .clone()
        .addScaledVector(tangent, distance * 0.75)
        .addScaledVector(outward, -distance * 0.55);
      vantage.y = aim.y + distance * 0.74;
      this.aim.lerp(aim, blend(7));
      if (cut) this.pos.copy(vantage);
      else {
        // Start at the rendered position, including the previous frame's safety pullback.
        this.pos.copy(c.position);
        const step = vantage.sub(this.pos).multiplyScalar(blend(5));
        this.pos.add(step.clampLength(0, 15 * dt));
      }
    } else if (hood && !this.transfer) {
      // Anchor to the roof on bumps. Keep the horizon usable while the chassis rolls.
      this.pos.copy(desired);
      this.aim.copy(target);
    } else {
      this.pos.lerp(desired, blend(16));
      this.aim.lerp(target, blend(19));
    }
    c.position.copy(this.pos);
    c.position.y = Math.max(hood ? 0.38 : 0.62, c.position.y);
    c.up.set(0, 1, 0);
    c.lookAt(this.aim);
    if (!crossing && (!hood || this.recovery > 0.85)) {
      // Fit the tilted body to a safe rectangle even if it is knocked straight toward the camera.
      c.updateMatrixWorld();
      const slope = Math.tan(T.MathUtils.degToRad(c.fov * 0.5));
      let required = 0;
      for (const x of [-0.5, 0.5])
        for (const y of [-0.215, focus.roofHeight || 0.42])
          for (const z of [-0.5, 0.5]) {
            const v = this.viewPoint
              .set(focus.m.width * x, y, focus.m.length * z)
              .applyQuaternion(focus.rig.quaternion)
              .add(p)
              .applyMatrix4(c.matrixWorldInverse);
            required = Math.max(
              required,
              v.z + Math.abs(v.y) / (slope * 0.88),
              v.z + Math.abs(v.x) / (slope * aspect * 0.91),
            );
          }
      this.pullback = Math.max(
        required,
        cut ? 0 : this.pullback * Math.exp(-dt * 5),
      );
      c.translateZ(this.pullback);
    } else this.pullback = 0;
    return c;
  }
}

export function paintRadar(canvas, heat, focus, cam) {
  const g = canvas.getContext("2d"),
    n = canvas.width,
    center = n / 2,
    ring = center * 0.83;
  const heading = cam.getWorldDirection(V());
  const yaw =
    cam.isOrthographicCamera || Math.abs(heading.y) > 0.98
      ? 0 // вид строго сверху (ортографический или TBL-02)
      : Math.atan2(-heading.x, -heading.z);
  g.clearRect(0, 0, n, n);
  g.save();
  g.translate(center, center);
  g.fillStyle = "rgba(13,20,21,.78)";
  g.beginPath();
  g.arc(0, 0, center - 2, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = "rgba(227,230,200,.65)";
  g.beginPath();
  g.arc(0, 0, ring, 0, Math.PI * 2);
  g.stroke();
  g.rotate(yaw);
  let unit = ring / heat.r;
  for (const b of heat.bots) {
    if (!b.live && b !== focus) continue;
    const p = b.rig.position;
    const dist = Math.hypot(p.x, p.z),
      s = Math.min(unit, (center - 9) / Math.max(0.01, dist));
    g.save();
    g.translate(p.x * s, p.z * s);
    g.fillStyle = b.stats.color;
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    if (b === focus) {
      const f = V(0, 0, 1).applyQuaternion(b.rig.quaternion);
      g.rotate(Math.atan2(f.x, -f.z));
      g.beginPath();
      g.moveTo(0, -8);
      g.lineTo(6, 5);
      g.lineTo(0, 3);
      g.lineTo(-6, 5);
      g.closePath();
      g.fill();
      g.stroke();
    } else {
      g.beginPath();
      g.arc(0, 0, 4.4, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  g.restore();
}
