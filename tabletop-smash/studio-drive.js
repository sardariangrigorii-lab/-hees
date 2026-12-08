import { dentPanel } from "./damage.js";
// [ТЗ3 3.3, PHY-02] Fixed-tick actuators. Contact checks use the moving tool collider.
import * as T from "three";
import R from "@dimforge/rapier3d-compat";
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const clamp = T.MathUtils.clamp;
export const GAME_CONFIG = {
  vehicle:
    new URLSearchParams(globalThis.location?.search ?? "").get("vehicle") ===
    "raycast"
      ? "raycast"
      : "legacy",
  springs: [
    [2.2, 0.55, 0.06],
    [3.2, 0.4, 0.08],
    [2, 0.6, 0.05],
    [3, 0.42, 0.07],
    [2.6, 0.5, 0.04],
    [2.6, 0.48, 0.07],
    [2.8, 0.45, 0.05],
    [3.4, 0.38, 0.04],
    [2.8, 0.46, 0.06],
    [2.3, 0.55, 0.055],
    [2.4, 0.52, 0.035],
    [2.2, 0.56, 0.05],
  ],
  skillSeconds: [10, 5, 8, 8, 4, 12, 10, 6, 7, 5, 4, 9],
  hitStopTicks: 2,
  hitStopSeverity: 2.35,
};
export function applySpring(heat, b, wheel, hub, axis, step) {
  const [hz, zeta, travel] = GAME_CONFIG.springs[b.id],
    radius = wheel.userData.radius;
  const dir = axis.clone().negate(),
    ray = new R.Ray(hub, dir);
  const hit = heat.w.castRayAndGetNormal(
    ray,
    radius + travel,
    true,
    undefined,
    undefined,
    undefined,
    b.body,
  );
  if (!hit || hit.normal.y < 0.35) return null;
  const at = hub.clone().addScaledVector(dir, hit.timeOfImpact ?? hit.toi);
  const other = hit.collider.parent(),
    mass = b.body.mass() / b.m.wheels.length,
    om = 2 * Math.PI * hz;
  const velocity = (body) =>
    V()
      .copy(body.angvel())
      .cross(at.clone().sub(body.worldCom()))
      .add(body.linvel());
  const closing = velocity(b.body)
    .sub(other ? velocity(other) : V())
    .dot(axis);
  const compression = clamp(
    radius + travel - (hit.timeOfImpact ?? hit.toi),
    0,
    travel,
  );
  const j = clamp(
    mass * (om * om * compression - 2 * zeta * om * closing) * step,
    0,
    mass * 11 * step * 3,
  );
  const impulse = axis.clone().multiplyScalar(j);
  b.body.applyImpulseAtPoint(impulse, at, true);
  if (other?.isDynamic()) other.applyImpulseAtPoint(impulse.negate(), at, true);
  const bot = heat.chassis.get(hit.collider.handle),
    ground = hit.collider.handle === heat.floor.handle;
  return (ground || bot) && j > 0
    ? { ground, bot, normal: V().copy(hit.normal), load: j, point: at }
    : null;
}
function contact(heat, b, tools) {
  let nearest = null;
  for (const other of heat.bots) {
    if (
      other === b ||
      !other.live ||
      b.rig.position.distanceToSquared(other.rig.position) > 4
    )
      continue;
    for (const tool of tools) {
      const shape = heat.w.getCollider(tool.userData.collider);
      for (const panel of other.m.parts) {
        if (panel.parent !== other.m.g) continue;
        const hit = shape.contactCollider(
          heat.w.getCollider(panel.userData.collider),
          0.023,
        );
        if (hit && (!nearest || hit.distance < nearest.distance))
          nearest = {
            tool,
            other,
            panel,
            spot: V().copy(hit.point2),
            distance: hit.distance,
          };
      }
    }
  }
  return nearest;
}
export function actuators(heat, b, c, edge, step) {
  const tools = b.m.tools.filter((p) => p.parent === b.m.g);
  if (!tools.length || ((b.id === 8 || b.id === 11) && b.pressureLost)) return;
  const { p, f, u } = heat.pose(b),
    id = b.id,
    now = heat.t,
    ground = b.tireSupports.size > 0;
  b.arm ??= 0;
  b.rounds ??= 20;
  b.sign ??= 1;
  const spin = id === 6 || id === 7 || id === 10;
  if (spin) {
    if (id === 6 && edge.b && b.skill <= 0) {
      b.overdrive = now + 2;
      b.skill = 10;
    }
    if (b.overdrive && now >= b.overdrive) {
      b.overdrive = 0;
      b.heat = Math.min(100, b.heat + 15);
    }
    if (id === 10 && edge.b && b.skill <= 0) {
      b.sign *= -1;
      b.skill = 4;
    }
    const target = c.a ? b.sign * (b.overdrive > now ? 1.2 : 1) : 0;
    const rate = id === 7 ? 1 / 1.2 : id === 10 && b.spin * b.sign < 0 ? 2 : 1;
    b.spin += clamp(target - b.spin, -rate * step, rate * step);
    b.spinPhase += b.spin * (id === 7 && u.y < 0 ? -1 : 1) * step * 34;
    if (
      id === 7 &&
      edge.b &&
      ground &&
      b.skill <= 0 &&
      Math.abs(b.spin) > 0.25 &&
      tools.some((tool) => {
        const gap = heat.w
          .getCollider(tool.userData.collider)
          .contactCollider(heat.floor, 0.079);
        return gap && gap.distance <= 0.079;
      })
    ) {
      heat.impulse(
        b,
        V(f.x * 1.25, 2.7, f.z * 1.25).multiplyScalar(b.body.mass()),
        p.clone().addScaledVector(f, 0.43),
      );
      b.skill = 6;
    }
  } else if (id === 8) {
    if (
      edge.a &&
      b.rounds &&
      b.weapon <= 0 &&
      tools.some((t) => t.userData.tip)
    ) {
      b.swing = now;
      b.rounds--;
      b.weapon = 0.62;
      b.struck = false;
      heat.fx("servo", p, 0.55, b, f);
    }
    const elapsed = now - (b.swing ?? -1);
    b.arm =
      elapsed < 0.12
        ? -2.65 + (elapsed / 0.12) * 2.9
        : elapsed < 0.62
          ? 0.25 - ((elapsed - 0.12) / 0.5) * 2.9
          : -2.65;
    if (edge.b && ground && b.skill <= 0) {
      b.anchor = now + 0.4;
      b.skill = 7;
    }
    if (b.anchor > now)
      b.body.applyTorqueImpulse(V(0, step * 4 * b.stats.mass, 0), true);
  } else if (id === 9) {
    if (edge.a)
      b.liftSign =
        b.arm >= -0.02 ? -1 : b.arm <= -1.32 ? 1 : -(b.liftSign ?? 1);
    if (c.a)
      b.arm = clamp(
        b.arm + (b.liftSign ?? -1) * Math.PI * 0.5 * step,
        -1.34,
        0,
      );
  } else b.arm = T.MathUtils.damp(b.arm, c.a ? 0.55 : -0.32, 5, step);
  for (const tool of tools) {
    const type = tool.userData.act;
    if (type === "spinY") tool.rotation.y = b.spinPhase;
    else
      tool.rotation.x =
        type === "spinX"
          ? b.spinPhase
          : type === "jaw"
            ? b.holdUntil > now
              ? 0.45
              : -0.3
            : b.arm;
    heat.w
      .getCollider(tool.userData.collider)
      .setRotationWrtParent(tool.quaternion);
  }
  heat.w.propagateModifiedBodyPositionsToColliders();
  if (
    c.self &&
    u.y < 0.4 &&
    [6, 8, 9, 11].includes(id) &&
    !(b.righted > now) &&
    (id !== 6 || b.spin >= 0.6)
  ) {
    b.body.applyTorqueImpulse(
      V(f.z, 0, -f.x).multiplyScalar(1.45 * b.stats.mass),
      true,
    );
    if (id === 6) b.spin = 0;
    b.righted = now + 1.6;
  }
  const eligible = spin
    ? Math.abs(b.spin) > 0.25 && b.weapon <= 0
    : id === 8
      ? now - (b.swing ?? -1) < 0.16 && !b.struck
      : c.a || (id === 9 && b.held);
  if (!eligible) return;
  const active = tools.filter((t) =>
    id === 8 || id === 11
      ? t.userData.tip
      : id === 9
        ? t.userData.act === "lift"
        : true,
  );
  const hit = contact(heat, b, active);
  if (id === 9 && b.held) {
    const v = b.held;
    if (
      now >= b.holdUntil ||
      !v.live ||
      v.boost > 0 ||
      (v.drive > 0.92 && (b.escape += step) > 1.5) ||
      p.distanceTo(v.rig.position) > 1.8
    ) {
      b.held = null;
      return;
    }
    const anchor = p.clone().addScaledVector(f, 1.15);
    anchor.y += 0.26;
    const j = anchor
      .sub(v.body.translation())
      .multiplyScalar(v.stats.mass * step * 22);
    heat.impulse(v, j);
    heat.impulse(b, j.clone().negate());
    return;
  }
  if (!hit) return;
  const { other, spot, panel, tool } = hit;
  const strength = Math.abs(b.spin);
  let j = V(),
    dmg = 0;
  if (spin) {
    const axis = (id === 10 ? V(0, 1, 0) : V(-1, 0, 0)).applyQuaternion(
      b.rig.quaternion,
    );
    if (id === 7 && u.y < 0) axis.negate();
    const arm = spot.clone().sub(tool.getWorldPosition(V()));
    const rimVelocity = axis.cross(arm).multiplyScalar(b.spin * 34);
    const reduced = 1 / (b.body.invMass() + other.body.invMass());
    j.copy(rimVelocity).multiplyScalar(reduced * 0.58);
    j.clampLength(0, (id === 7 ? 1.9 : 4.2) * reduced * strength);
    dmg = (id === 10 && panel.userData.kind === "wheel" ? 28 : 15) * strength;
    b.spin *= id === 7 ? 0.78 : 0.49;
    b.weapon = id === 7 ? 0.14 : 0.24;
  } else if (id === 8) {
    j.set(0, -2.4 * b.stats.mass, 0);
    dmg = 36;
    b.struck = true;
  } else if (id === 9) {
    j.set(f.x * 0.18, 0.95, f.z * 0.18).multiplyScalar(
      other.stats.mass * step * 15,
    );
    if (
      c.b &&
      b.skill <= 0 &&
      b.arm < -0.13 &&
      tools.some((t) => t.userData.act === "jaw")
    ) {
      b.held = other;
      b.holdUntil = now + 3;
      b.escape = 0;
      b.skill = 5;
    }
  } else {
    j.y = -step * 5 * other.stats.mass;
    dmg = 12 * step;
    if (c.b && b.skill <= 0) {
      dmg += 40;
      b.skill = 9;
    }
  }
  heat.impulse(other, j, spot);
  heat.impulse(b, j.clone().negate(), spot);
  heat.recordPush(b, other, j.clone().multiplyScalar(1 / other.stats.mass));
  if (dmg > 0) {
    if (dmg > 4 || (id === 11 && now >= (b.nextCrease ?? 0))) {
      const outward = spot.clone().sub(other.body.worldCom()).normalize();
      dentPanel(
        other,
        panel,
        spot,
        outward,
        f,
        id === 11 ? Math.max(0.7, dmg * 0.07) : dmg * 0.075,
        now,
      );
      b.nextCrease = now + 0.25;
    }
    heat.breakPart(other, spot, dmg, panel);
  }
  if (dmg > 4) {
    heat.fx("hit", spot, Math.min(2, dmg / 17), other, f);
    heat.onJolt?.(other, Math.min(1, dmg / 40));
  }
}
