import { actuators, applySpring, GAME_CONFIG } from "./studio-drive.js";
import { prepareDamage, dentPanel, showDents } from "./damage.js";
import R from "@dimforge/rapier3d-compat";
import * as T from "three";
import { spinFinish } from "./running-gear.js";
import { catalog, buildModel, contactShadow } from "./models.js";
export const dt = 1 / 60;
export const modes = [
  { name: "Дуэль", count: 2, r: 6, time: 90 },
  { name: "Две команды · 2×2", count: 4, r: 7.5, time: 120 },
  { name: "Две команды · 3×3", count: 6, r: 9, time: 150 },
  { name: "Каждый за себя", count: 6, r: 9, time: 180 },
];
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
  up = V(0, 1, 0),
  zero = () => V();
const len = (p) => Math.hypot(p.x, p.z),
  clamp = T.MathUtils.clamp;
export const paceFactors = [0.64, 1, 1.28];

const nextGear = [0.34, 0.65, Infinity];
const priorGear = [0, 0.25, 0.53];
function atPoint(velocity, angular, center, point) {
  return V().copy(angular).cross(V().copy(point).sub(center)).add(velocity);
}
// n · ((I⁻¹ (r × n)) × r) = |I⁻¹ᐟ² (r × n)|².
function impactMobility(body, point, normal) {
  const arm = V().copy(point).sub(body.worldCom()).cross(normal);
  const k = body.effectiveWorldInvInertiaSqrt();
  return (
    body.invMass() +
    (k.m11 * arm.x + k.m12 * arm.y + k.m13 * arm.z) ** 2 +
    (k.m21 * arm.x + k.m22 * arm.y + k.m23 * arm.z) ** 2 +
    (k.m31 * arm.x + k.m32 * arm.y + k.m33 * arm.z) ** 2
  );
}
// A small convex support cloud per removable panel preserves the nose slope and the open space between forks.
const supportCache = new WeakMap();
function panelShape(mesh) {
  const geo = mesh.undamagedGeometry ?? mesh.geometry;
  if (!supportCache.has(geo)) {
    const vertices = geo.attributes.position,
      indices = new Set();
    for (const angle of [-90, -62, -36, -15, 0, 19, 36, 60, 90]) {
      const elev = (angle * Math.PI) / 180;
      for (let j = 0; j < (Math.abs(angle) === 90 ? 1 : 16); j++) {
        const yaw = (j * Math.PI) / 8,
          dx = Math.cos(elev) * Math.cos(yaw),
          dy = Math.sin(elev),
          dz = Math.cos(elev) * Math.sin(yaw);
        let best = -Infinity,
          at = 0;
        for (let i = 0; i < vertices.count; i++) {
          const dot =
            dx * vertices.getX(i) +
            dy * vertices.getY(i) +
            dz * vertices.getZ(i);
          if (dot > best) {
            best = dot;
            at = i;
          }
        }
        indices.add(at);
      }
    }
    const coords = [];
    for (const i of indices)
      coords.push(vertices.getX(i), vertices.getY(i), vertices.getZ(i));
    supportCache.set(geo, new Float32Array(coords));
  }
  return R.ColliderDesc.roundConvexHull(supportCache.get(geo), 0.004);
}
export const init = () => R.init();
export function fraction(a, b, r, previousRadius = r) {
  if (previousRadius !== r) {
    let lo = 0,
      hi = 1;
    if (len(a) >= previousRadius) return 0;
    for (let i = 0; i < 18; i++) {
      const t = (lo + hi) * 0.5;
      const d = Math.hypot(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (d >= T.MathUtils.lerp(previousRadius, r, t)) hi = t;
      else lo = t;
    }
    return hi;
  }
  const dx = b.x - a.x,
    dz = b.z - a.z,
    A = dx * dx + dz * dz,
    B = 2 * (a.x * dx + a.z * dz),
    C = a.x * a.x + a.z * a.z - r * r;
  if (C >= 0) return 0;
  return A
    ? clamp((-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A), 0, 1)
    : 1;
}
export class Heat {
  constructor(scene, mode, order, fx, onOut, onResult, pace = 1) {
    this.scene = scene;
    this.mode = mode;
    Object.assign(this, modes[mode]);
    this.baseR = this.r;
    this.order = order;
    this.pace = pace;
    this.fx = fx;
    this.onOut = onOut;
    this.onResult = onResult;
    this.t = 0;
    this.closed = false;
    this.pieces = [];
    this.ice = [];this.oil=[];
    this.chassis = new Map();
    this.colliderParts = new Map();
    this.touches = new Map();this.sliding=new Map();
    this.outs = [];
    this.tiltDir =
      ((order.reduce((n, id) => n * 7 + id + 1, 0) % 360) * Math.PI) / 180;
    this.w = new R.World({ x: 0, y: -11, z: 0 });
    this.w.timestep = dt;
    this.w.integrationParameters.maxCcdSubsteps = 4;
    this.viewRotation = new T.Quaternion();
    this.queue = new R.EventQueue(true);
    this.floor = this.w.createCollider(
      R.ColliderDesc.cuboid(this.r + 7, 0.2, this.r + 7)
        .setTranslation(0, -0.2, 0)
        .setCollisionGroups(0x0001ffff)
        .setFriction(0.32),
    );
    const edge = this.r + 4.5;
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24;
      this.w.createCollider(
        R.ColliderDesc.cuboid(edge * Math.tan(Math.PI / 48) + 0.02, 0.52, 0.06)
          .setTranslation(Math.sin(a) * edge, 0.4, Math.cos(a) * edge)
          .setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }),
      );
    }
    this.bots = order.map((id, s) => {
      const a =
        ((this.count === 2
          ? [0, 180]
          : this.count === 4
            ? [-38, 38, 142, -142]
            : [-30, 30, 90, 150, -150, -90])[s] *
          Math.PI) /
        180;
      const x = this.count === 2 ? 0 : Math.sin(a) * (this.r * 0.62),
        z = Math.cos(a) * (this.r * 0.62),
        yaw = Math.atan2(-x, -z),
        stats = catalog[id],
        m = buildModel(id);
      const body = this.w.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(x, 0.255, z)
          .setRotation({
            x: 0,
            y: Math.sin(yaw / 2),
            z: 0,
            w: Math.cos(yaw / 2),
          })
          .setLinearDamping(0.27)
          .setAngularDamping(1.7)
          .setCcdEnabled(true)
          .setCanSleep(false),
      );
      const b = {
        id,
        s,
        team: mode === 3 ? s : s % 2,
        body,
        m,
        stats,
        live: true,
        heat: 0,
        turbo: 3,
        boost: 0,
        skill: 0,
        weapon: 0,
        charge: 0,
        fuel: 15,
        horns: 12,
        spin: 0,
        spinPhase: 0,
        flipped: 0,
        side: 0,
        stuck: 0,
        trigger: {},
        lastHit: null,
        bonus: 0,
        control: 0,
        grip: null,
        gripTime: 0,
        escape: 0,
        fxTimer: 0,
        drive: 0,
        pedal: 0,
        freeRimSpeed: 0,
        tireSupports: new Map(),
        gear: 1,
        rpm: 0,
        shift: 0,
        skidUntil: 0,
        blockedTime: 0,
        reverseUntil: 0,
        trail: [],
        dmg: 0,
      };
      const add = (desc, mass, part) => {
        const c = this.w.createCollider(
          desc
            .setCollisionGroups(0x0002ffff)
            .setMass(mass)
            .setFriction(0.27)
            .setRestitution(
              part?.userData.kind === "wheel"
                ? 0.32
                : part?.userData.kind === "tool"
                  ? 0.21
                  : 0.16,
            )
            .setRestitutionCombineRule(R.CoefficientCombineRule.Average)
            .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
            .setContactForceEventThreshold(1),
          body,
        );
        this.chassis.set(c.handle, b);
        if (part) this.colliderParts.set(c.handle, part);
        if (part) part.userData.collider = c.handle;
      };
      add(
        R.ColliderDesc.roundCuboid(
          id === 1 ? 0.15 : 0.25,
          0.067,
          0.38,
          0.022,
        ).setTranslation(0, -0.033, -0.07),
        stats.mass * 0.2,
      );
      for (const wheel of m.wheels) {
        const pos = wheel.position,
          r = wheel.userData.radius,
          w = wheel.userData.width;
        add(
          R.ColliderDesc.roundCylinder(
            Math.max(0.035, w * 0.44 - 0.012),
            r - 0.012,
            0.012,
          )
            .setRotation({ x: 0, y: 0, z: 0.70710678, w: 0.70710678 })
            .setTranslation(pos.x, pos.y - 0.204, pos.z),
          (stats.mass * 0.36) / m.wheels.length,
          wheel,
        );
      }
      const skins = m.g.children.filter((part) => part.userData.shellKind);
      const plates = skins.filter(
        (part) => part.userData.shellKind === "armor",
      ).length;
      for (const part of skins) {
        const kind = part.userData.shellKind,
          pos = part.position;
        const share =
          kind === "frame"
            ? 0.32
            : kind === "armor"
              ? 0.04 / plates
              : 0.08 / m.tools.length;
        const shape = panelShape(part);
        add(
          shape.setTranslation(pos.x, pos.y - 0.204, pos.z),
          stats.mass * share,
          part,
        );
      }
      for (const wheel of b.m.wheels) {
        wheel.userData.exposure = spinFinish(wheel);
        const travel = new T.Group();
        travel.name = "suspension-travel";
        travel.add(...wheel.children);
        wheel.add(travel);
      }
      b.rig = new T.Group();
      b.rig.add(m.g);
      m.g.position.y = -0.204;
      this.scene.add(b.rig);
      b.shadow = contactShadow(1.48, 2.42);
      this.scene.add(b.shadow);
      for (const p of m.parts)
        p.userData.hp =
          p.userData.kind === "armor"
            ? 32
            : p.userData.kind === "wheel"
              ? 48
              : 70;
      b.openMounts = [];
      b.driveHealth = [1, 1];
      for (const part of m.parts) {
        part.userData.capacity = part.userData.hp;
        part.fatigue = [];
      }
      b.trim = [];
      m.g.traverse((o) => {
        if (o.userData.trim) b.trim.push(o);
      });
      prepareDamage(b);
      this.sync(b);
      return b;
    });
  }
  sync(b) {
    b.rig.position.copy(b.body.translation());
    b.rig.quaternion.copy(b.body.rotation());
    b.rig.updateMatrixWorld(true);
    b.shadow.position.set(b.rig.position.x, 0.019, b.rig.position.z);
    const f = V(0, 0, 1).applyQuaternion(b.rig.quaternion);
    b.shadow.rotation.z = -Math.atan2(f.x, f.z);
    b.shadow.material.opacity = clamp(
      1.04 - b.rig.position.y * 0.86,
      0.04,
      0.86,
    );
  }
  pose(b) {
    const q = new T.Quaternion().copy(b.body.rotation());
    return {
      p: V().copy(b.body.translation()),
      f: V(0, 0, 1).applyQuaternion(q),
      u: up.clone().applyQuaternion(q),
    };
  }
  recordPush(source, target, delta) {
    const p = target.body.translation(),
      radial = V(p.x, 0, p.z);
    const outward =
      radial.length() > 0.12 ? delta.dot(radial.normalize()) : delta.length();
    if (outward > 0.18 && source.team !== target.team)
      target.pushCredit = { s: source.s, t: this.t, outward, self: 0 };
  }
  mark(a, b) {
    if (a !== b) b.lastHit = { s: a.s, t: this.t };
  }
  direction(b, range = 1.65, wide = 0.46) {
    const { p, f } = this.pose(b);
    let best = range,
      found;
    for (const other of this.bots) {
      if (other === b || !other.live) continue;
      const d = V().copy(other.body.translation()).sub(p),
        l = d.length();
      if (l < best && d.normalize().dot(f) > wide) {
        best = l;
        found = other;
      }
    }
    return found;
  }
  impulse(b, v, point) {
    if (point) b.body.applyImpulseAtPoint(v, point, true);
    else b.body.applyImpulse(v, true);
  }
  loosenTrim(b, point, amount) {
    if (amount < 2.8) return;
    const nearby = b.trim
      .map((obj) => ({ obj, d: obj.getWorldPosition(V()).distanceTo(point) }))
      .filter((a) => a.d < 0.38)
      .sort((a, c) => a.d - c.d);
    for (const { obj, d } of nearby.slice(0, amount > 21 ? 2 : 1)) {
      const shell = b.m.parts.find(
        (p) => p === obj.parent || p.getObjectById(obj.id),
      );
      if (shell && shell.parent !== b.m.g) continue;
      obj.userData.loosen =
        (obj.userData.loosen ?? 0) + amount * (1 - d / 0.52);
      const tiny = obj.userData.trim === "fastener";
      if (obj.userData.loosen < (tiny ? 4.7 : 8.5)) continue;
      const anchor = obj.parent,
        home = obj.matrix.clone();
      b.trim = b.trim.filter((v) => v !== obj);
      this.scene.attach(obj);
      const p = obj.position.clone(),
        q = obj.quaternion.clone();
      const body = this.w.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setRotation(q)
          .setLinearDamping(0.46)
          .setAngularDamping(0.8)
          .setCcdEnabled(true),
      );
      this.w.createCollider(
        R.ColliderDesc.ball(tiny ? 0.012 : 0.028)
          .setMass(tiny ? 0.002 : 0.014)
          .setRestitution(0.26)
          .setFriction(0.6)
          .setCollisionGroups(0x00040001),
        body,
      );
      const outward = p.clone().sub(b.rig.position).normalize(),
        v = atPoint(b.body.linvel(), b.body.angvel(), b.body.worldCom(), p);
      v.addScaledVector(outward, Math.min(3, 0.45 + amount * 0.065));
      v.y += 0.8;
      body.setLinvel(v, true);
      body.setAngvel(V(outward.z * 12, 3, -outward.x * 12), true);
      this.pieces.push({ obj, body, anchor, home, birth: this.t });
    }
  }
  breakPart(b, point, amount, directPart = null) {
    if (!b.live) return;
    const parts = b.m.parts.filter((p) => p.parent === b.m.g);
    if (!parts.length) return;
    const wp = V();
    let best = Infinity,
      part;
    for (const p of parts) {
      const dd = p.getWorldPosition(wp).distanceToSquared(point);
      if (dd < best) {
        best = dd;
        part = p;
      }
    }
    if (directPart?.parent === b.m.g && directPart.userData.kind)
      part = directPart;
    const local = b.m.g.worldToLocal(point.clone());
    if (!directPart?.userData.kind) {
      const mount = b.openMounts.find(
        (o) => o.centre.distanceToSquared(local) < o.radius ** 2,
      );
      if (mount) {
        const index = mount.centre.x < 0 ? 0 : 1;
        b.driveHealth[index] = Math.max(
          0.45,
          b.driveHealth[index] - amount * 0.009,
        );
        amount *= 1.28;
      }
    }
    const at = part.worldToLocal(point.clone()),
      hp = part.userData,
      range = hp.kind === "wheel" ? 0.16 : 0.22;
    const raw = amount;
    let wear = 0,
      nearest;
    for (const entry of part.fatigue) {
      const d = entry.at.distanceToSquared(at);
      wear += entry.loss * Math.max(0, 1 - d / (range * range)) ** 2;
      if (d < 0.0036) nearest = entry;
    }
    amount *=
      1 +
      Math.min(0.7, (0.65 * wear) / hp.capacity) +
      0.1 * (1 - Math.max(0, hp.hp) / hp.capacity);
    if (nearest) nearest.loss += raw;
    else if (part.fatigue.length < 32) part.fatigue.push({ at, loss: raw });
    this.loosenTrim(b, point, amount);
    b.dmg += amount;
    part.userData.hp -= amount;
    if(hp.kind==="armor" && hp.hp>0 && hp.hp/hp.capacity<.4){
      if(!part.buckle){part.buckle={x:part.rotation.x,z:part.rotation.z,side:Math.sign(at.x)||1,end:Math.sign(at.z)||1};}
      const angle=Math.min(.18,(.4-hp.hp/hp.capacity)*.46);
      part.rotation.x=part.buckle.x+angle*part.buckle.end;
      part.rotation.z=part.buckle.z-angle*part.buckle.side;
      this.w.getCollider(hp.collider)?.setRotationWrtParent(part.quaternion);
    }
    if (part.userData.hp > 0) return;
    const pos = part.getWorldPosition(V()),
      q = part.getWorldQuaternion(new T.Quaternion()),
      kind = part.userData.kind;
    if (kind === "armor") {
      const sz = part.geometry.boundingBox.getSize(V());
      b.openMounts.push({
        centre: part.position.clone(),
        radius: clamp(0.17 + 0.24 * Math.max(sz.x, sz.z), 0.22, 0.39),
      });
    }
    const handle = part.userData.collider;
    let detachedMass = 0.085;
    if (handle !== undefined) {
      const c = this.w.getCollider(handle);
      if (c) {
        detachedMass = c.mass();
        this.chassis.delete(handle);
        this.colliderParts.delete(handle);
        this.w.removeCollider(c, true);
        b.body.recomputeMassPropertiesFromColliders();
      }
    }
    if(part.userData.pressure){
      b.pressureLost=true;
      if(b.id===11){const patch=pos.clone().setY(.018);this.oil.push({p:patch,t:this.t+6});this.fx("oil",patch,1,b);}
    }
    this.scene.attach(part);
    const d = this.w.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(q)
        .setLinearDamping(0.23)
        .setAngularDamping(0.48)
        .setCcdEnabled(true),
    );
    const c =
      kind === "wheel"
        ? R.ColliderDesc.cylinder(
            part.userData.width * 0.46,
            part.userData.radius * 0.97,
          ).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 })
        : panelShape(part);
    this.w.createCollider(
      c.setMass(detachedMass).setFriction(0.55).setRestitution(0.26),
      d,
    );
    const arm = pos.clone().sub(b.rig.position),
      v = V().copy(b.body.angvel()).cross(arm).add(b.body.linvel());
    v.addScaledVector(arm.clone().normalize(), 1.45);
    v.y += 1.55;
    d.setLinvel(v, true);
    const spin = V()
      .copy(b.body.angvel())
      .add(V(3 + arm.z * 3, 1, 2 - arm.x * 3));
    if (kind === "wheel")
      spin.addScaledVector(
        V(1, 0, 0).applyQuaternion(q),
        part.userData.omega || 0,
      );
    d.setAngvel(spin, true);
    this.pieces.push({ obj: part, body: d });
    this.fx("break", pos, 1, b);
  }
  stackedWith(b) {
    const p = b.body.translation();
    for (const o of this.bots) {
      if (o === b) continue;
      const q = o.body.translation();
      if (Math.abs(q.y - p.y) < 0.22 || Math.hypot(q.x - p.x, q.z - p.z) > 0.94)
        continue;
      if (
        [...b.tireSupports.values()].some((s) => s.bot === o) ||
        [...o.tireSupports.values()].some((s) => s.bot === b)
      )
        return o;
      for (let j = 0; j < b.body.numColliders(); j++) {
        let supported = false;
        const c = b.body.collider(j);
        this.w.contactPairsWith(c, (other) => {
          if (this.chassis.get(other.handle) !== o) return;
          this.w.contactPair(c, other, (m) => {
            if (m.numSolverContacts() && Math.abs(m.normal().y) > 0.38)
              supported = true;
          });
        });
        if (supported) return o;
      }
    }
    return null;
  }
  ai(b) {
    const { p, f } = this.pose(b),
      enemies = this.bots.filter((o) => o.live && o.team !== b.team);
    let nearest,
      dist = 1000;
    for (const o of enemies) {
      let d = V().copy(o.body.translation()).distanceTo(p);
      if (d < dist) {
        dist = d;
        nearest = o;
      }
    }
    if (!nearest) return {};
    const stacked = this.stackedWith(b);
    if (stacked) {
      const q = stacked.body.translation();
      const dx = p.x - q.x,
        dz = p.z - q.z;
      const outward = p.x * f.x + p.z * f.z;
      const atEdge = len(p) > this.r - 1.4 && Math.abs(outward) > 0.3;
      const retryAfter = p.y < q.y ? 0.58 : 0.92;
      if (
        !b.stackRun ||
        b.stackRun.other !== stacked.s ||
        this.t > b.stackRun.until
      ) {
        b.stackRun = {
          other: stacked.s,
          gas: 1,
          checkAt: this.t + retryAfter,
          dx,
          dz,
        };
      }
      const run = b.stackRun;
      if (this.t >= run.checkAt) {
        // Try the other direction if both bodies moved together or stayed wedged.
        if (Math.hypot(dx - run.dx, dz - run.dz) < 0.15) run.gas *= -1;
        run.checkAt = this.t + retryAfter;
        run.dx = dx;
        run.dz = dz;
      }
      if (atEdge) run.gas = outward > 0 ? -1 : 1;
      run.until = this.t + 0.32;
    }
    if (b.stackRun && this.t < b.stackRun.until) {
      const gas = b.stackRun.gas;
      return { x: f.x * gas, z: f.z * gas, driverView: true, steer: 0, gas };
    }
    const t = V().copy(nearest.body.translation()),
      heading = t.clone().sub(p);
    heading.y = 0;
    if (len(p) > this.r - 0.75 && p.dot(heading) > 0 && dist > 1.3)
      heading.copy(p).multiplyScalar(-1);
    // Back up for a second run when two bumpers stall in the middle of the ring.
    const velocity = b.body.linvel();
    const roomBehind = len(p) < this.r - 2.0 || p.dot(f) > 0;
    const stalled =
      !b.grip &&
      roomBehind &&
      dist < 1.95 &&
      len(t) < this.r - 1.0 &&
      heading.dot(f) > 0.5 * dist &&
      len(velocity) < 1.32;
    b.blockedTime = stalled ? b.blockedTime + dt : 0;
    if (b.blockedTime > 0.42 + 0.07 * b.s && this.t >= b.reverseUntil) {
      b.reverseUntil = this.t + 0.52 + 0.035 * b.s;
      b.blockedTime = 0;
    }
    if (this.t < b.reverseUntil && roomBehind) {
      return {
        x: -f.x,
        z: -f.z,
        driverView: true,
        gas: -1,
        steer: (b.s % 2 ? 1 : -1) * 0.27,
        self: true,
      };
    }
    // An oblique approach creates side hits; the offset disappears at the point of contact.
    const bias =
        Math.sin(this.t * 0.8 + b.s * 2.7) * Math.min(0.27, dist * 0.035),
      dx = heading.x;
    heading.x += heading.z * bias;
    heading.z -= dx * bias;
    heading.normalize();
    return {
      x: heading.x,
      z: heading.z,
      a: dist < 2.6 || [4,6,7,10].includes(b.id),
      b: dist < 2.5 && Math.sin(this.t * 3 + b.s) > 0.25,
      boost:
        dist > 2.3 &&
        dist < 4.2 &&
        f.dot(heading) > 0.8 &&
        len(p) < this.r - 1.6,
      self: true,
    };
  }
  weapon(b, c, edge) {
    const { p, f } = this.pose(b),
      nose = p.clone().addScaledVector(f, 0.75);
    nose.y += 0.1;
    const has = b.m.tools.some((x) => x.parent === b.m.g);
    if (!has || b.off > this.t) return;
    const target = this.direction(b),
      mass = b.stats.mass;
    const activeTools = b.m.tools.filter((p) => p.parent === b.m.g).length;
    if (edge.b && b.skill <= 0) {
      if (b.id === 0) b.brace = this.t + 3;
      if (b.id === 1) {
        const side = V(f.z, 0, -f.x);
        side.multiplyScalar(
          (c.x || 0) * side.x + (c.z || 0) * side.z < 0 ? -1 : 1,
        );
        this.impulse(b, side.multiplyScalar(mass * 3.3));
      }
      if (b.id === 2 && b.fuel >= 3) {
        b.fuel -= 3;
        const v = this.direction(b, 5, 0.8);
        if (v) {
          v.heat = Math.min(100, v.heat + 30);
          this.mark(b, v);
        }
        this.fx("flare", nose, 1, b, f);
      }
      if (b.id === 3 && b.grip) {
        b.grip.off = this.t + 2;
        this.fx("arc", nose, 1, b, f);
      }
      if (b.id === 4) {
        b.spin = 0;
        b.braked = this.t + 0.5;
      }
      if (b.id === 5) {
        b.heat = 0;
        const at = nose.clone().addScaledVector(f, 0.75);
        this.ice.push({ p: at, t: this.t + 4 });
        this.fx("ice", at, 1, b, f);
      }
      if (b.id !== 3 || b.grip) b.skill = [10, 5, 8, 8, 4, 12][b.id];
    }
    if (b.id === 2 && c.a && b.fuel > 0) {
      b.fuel = Math.max(0, b.fuel - dt);
      const v = this.direction(b, 2.5, 0.74);
      if (v) {
        v.heat = clamp(v.heat + dt * 13, 0, 100);
        this.mark(b, v);
      }
      if (b.fxTimer <= 0) {
        for (const tool of b.m.tools.filter((t) => t.parent === b.m.g))
          this.fx(
            "fire",
            V(Math.sign(tool.position.x) * 0.217, 0.485 - 0.204, 0.451)
              .applyQuaternion(b.rig.quaternion)
              .add(p),
            0.65,
            b,
            f,
          );
        b.fxTimer = 0.085;
      }
    }
    if (b.id === 4) {
      b.spin = clamp(
        b.spin + (c.a && !(b.braked > this.t) ? dt / 3 : -dt * 0.32),
        0,
        1,
      );
      b.spinPhase += dt * b.spin * 31;
    }
    if (b.id === 3) {
      if (c.a && activeTools === 2 && target && !b.grip && b.weapon <= 0) {
        b.grip = target;
        b.gripTime = 0;
        b.escape = 0;
      }
      if (b.grip) {
        const v = b.grip,
          goal = nose.clone().addScaledVector(f, 0.37),
          dif = goal.sub(v.body.translation());
        b.gripTime += dt;
        b.escape =
          v.drive > 0.85 && Math.abs(v.desired?.dot(f) || 0) < 0.42
            ? b.escape + dt
            : 0;
        if (
          !c.a ||
          activeTools < 2 ||
          !v.live ||
          dif.length() > 2.2 ||
          b.gripTime > 4 ||
          b.escape > 1.5
        ) {
          b.grip = null;
          b.weapon = 3;
        } else {
          dif.y = 0;
          dif.multiplyScalar(dt * 28 * v.stats.mass);
          this.recordPush(b, v, dif.clone().multiplyScalar(1 / v.stats.mass));
          this.impulse(v, dif);
          this.impulse(b, dif.multiplyScalar(-0.5));
          this.mark(b, v);
        }
      }
    }
    if (b.id === 5 && c.a && b.weapon <= 0 && b.horns > 0) {
      b.horns--;
      b.weapon = 2.5;
      b.lift = this.t + 0.32;
      this.fx("servo", nose, 0.6, b, f);
      if (target) {
        this.mark(b, target);
        this.recordPush(b, target, V(f.x, 0, f.z).multiplyScalar(1.3));
        this.impulse(
          target,
          V(f.x * 1.1, 5.65 * (activeTools / 2), f.z * 1.1).multiplyScalar(
            target.stats.mass,
          ),
          nose,
        );
        target.body.applyTorqueImpulse(
          V(f.z, 0, -f.x).multiplyScalar(target.stats.mass * 0.62),
          true,
        );
        this.breakPart(target, nose, 8);
      }
    }
    if ((b.id === 0 || b.id === 1) && edge.a && b.weapon <= 0) {
      this.impulse(b, V(f.x, 0, f.z).multiplyScalar(mass * 0.9));
      b.weapon = 0.9;
      this.fx("servo", nose, 0.3, b, f);
    }
  }
  wheelSupport(b, wheel, hub, u, axleY) {
    if (b.stats.invertible && u.y < -.42) u = u.clone().negate();
    if (u.y <= 0.42) return null;
    const data = wheel.userData;
    const tireDepth =
      data.radius * Math.sqrt(Math.max(0, 1 - axleY * axleY)) +
      data.width * 0.5 * Math.abs(axleY);
    const onRoad = hub.y - tireDepth <= 0.016;
    const collider = this.w.getCollider(data.collider);
    let best = null,
      road = null;
    this.w.contactPairsWith(collider, (other) => {
      const bot = this.chassis.get(other.handle);
      const ground = other.handle === this.floor.handle;
      if ((!ground && !bot) || bot === b) return;
      this.w.contactPair(collider, other, (manifold, flipped) => {
        const normal = V()
          .copy(manifold.normal())
          .multiplyScalar(flipped ? 1 : -1);
        if (normal.y <= 0.18 || normal.dot(u) < 0.18) return;
        for (let i = 0; i < manifold.numSolverContacts(); i++) {
          if (manifold.solverContactDist(i) > 0.016) continue;
          const point = V().copy(manifold.solverContactPoint(i));
          if (
            point.y >= hub.y ||
            point.distanceToSquared(hub) >
              (data.radius + data.width * 0.5 + 0.025) ** 2
          )
            continue;
          let load = 0;
          for (let c = 0; c < manifold.numContacts(); c++)
            load += Math.max(0, manifold.contactImpulse(c));
          const support = { bot, normal, point, load, ground };
          if (ground) {
            if (!road || load > road.load) road = support;
          } else if (!best || load > best.load) best = support;
          break;
        }
      });
    });
    if (best && (!road || best.load > road.load)) return best;
    return (
      road ||
      best ||
      (onRoad ? { ground: true, normal: up, load: 0, point: hub } : null)
    );
  }
  input(b, c) {
    const edge = {};
    for (const k of ["a", "b", "boost", "self"]) {
      edge[k] = !!c[k] && !b.trigger[k];
      b.trigger[k] = !!c[k];
    }
    for (const k of ["boost", "skill", "weapon", "fxTimer"])
      b[k] = Math.max(0, b[k] - dt);
    const { p, f, u } = this.pose(b),
      mass = b.stats.mass;
    b.heat = clamp(b.heat - dt * 0.95, 0, 100);
    const dx = c.x || 0,
      dz = c.z || 0;
    const m = Math.min(1, Math.hypot(dx, dz));
    const pedalCommand = c.driverView ? clamp(c.gas ?? 0, -1, 1) : m;
    const power =
      b.off > this.t ? 0.35 : b.heat >= 70 ? 0.52 : b.heat >= 40 ? 0.78 : 1;
    // Surface speed of an unloaded driven tire. This never acts on the rigid body.
    b.freeRimSpeed = 3 * b.stats.speed * power * pedalCommand;
    const rotation = new T.Quaternion().copy(b.body.rotation());
    const axleY = V(1, 0, 0).applyQuaternion(rotation).y;
    const supports = b.tireSupports;
    supports.clear();
    for (const wheel of b.m.wheels) {
      if (wheel.parent !== b.m.g) continue;
      const hub = V().copy(wheel.position);
      hub.y -= 0.204;
      hub.applyQuaternion(rotation).add(p);
      const spring = GAME_CONFIG.vehicle === "raycast" && (u.y>.5 || b.stats.invertible && u.y<-.5)
        ? applySpring(this,b,wheel,hub,u.y<0?u.clone().negate():u,dt):null;
      const road=this.wheelSupport(b,wheel,hub,u,axleY);
      const support=road||spring;
      if(road && spring && road.bot===spring.bot && road.ground===spring.ground) road.load+=spring.load;
      if (support) supports.set(wheel, support);
    }
    if (
      c.self &&
      u.y < 0.45 &&
      (b.id === 3 || b.id === 5) &&
      !(b.righted > this.t) &&
      b.m.tools.some((x) => x.parent === b.m.g)
    ) {
      b.body.applyTorqueImpulse(
        V(f.z, 0, -f.x).multiplyScalar(mass * 0.97),
        true,
      );
      this.impulse(b, V(0, mass * 1.3, 0));
      b.righted = this.t + 1.6;
    }
    if (b.id >= 6 && !(b.off > this.t)) actuators(this,b,c,edge,dt);
    b.shift = Math.max(0, b.shift - dt);
    if(edge.boost)b.pendingBoost=true;
    if(!c.boost)b.pendingBoost=false;
    if (!supports.size) {
      b.pedal = Math.abs(pedalCommand);
      const targetRpm = 0.12 + 0.88 * power * b.pedal;
      b.rpm += (targetRpm - b.rpm) * (1 - Math.exp(-dt * (b.pedal ? 9 : 3)));
      b.drive = 0;
      return;
    }
    if (b.pendingBoost && b.turbo > 0) {
      b.pendingBoost=false;
      b.turbo--;
      b.boost = 1.5;
      b.heat = Math.min(100, b.heat + 8);
      this.fx("boost", p, 0.5, b, f);
    }
    if (b.id < 6) this.weapon(b, c, edge);
    const v = V().copy(b.body.linvel()),
      wx = b.body.angvel();
    let roadWheels = 0;
    for (const support of supports.values()) {
      if (support.ground) roadWheels++;
      else {
        const body = support.bot.body;
        const surfaceVelocity = atPoint(
          body.linvel(),
          body.angvel(),
          body.worldCom(),
          support.point,
        );
        v.addScaledVector(surfaceVelocity, -1 / supports.size);
      }
    }
    b.drive = m;
    b.desired = V(dx, 0, dz).normalize();
    let yaw = 0;
    if (c.driverView) yaw = -c.steer * 1.24;
    else if (m > 0.09) {
      yaw = Math.atan2(
        Math.sin(Math.atan2(dx, dz) - Math.atan2(f.x, f.z)),
        Math.cos(Math.atan2(dx, dz) - Math.atan2(f.x, f.z)),
      );
    }
    const turns = [4,6,7,10].includes(b.id) ? 1 - Math.abs(b.spin) * 0.42 : 1;
    const weightImpulse = Math.max(0.001, b.body.mass() * 11 * dt);
    const condition = clamp(
      Array.from(supports.values()).reduce((v, s) => v + s.load, 0) /
        weightImpulse,
      0,
      1,
    );
    const steering =
      clamp(yaw * 4.8 * turns - wx.y * 0.72, -4.7, 4.7) * mass * dt * condition;
    const groundedLoad = Array.from(supports.values()).reduce(
      (v, s) => v + (s.ground ? s.load : 0),
      0,
    );
    b.body.applyTorqueImpulse(
      V(0, steering * clamp(groundedLoad / weightImpulse, 0, 1), 0),
      true,
    );
    const iced = this.ice.some(
        (k) => Math.abs(k.p.x - p.x) < 1 && Math.abs(k.p.z - p.z) < 1,
      ),
      brace = b.brace > this.t;
    const maxSpeed = b.stats.speed * this.pace;
    const flat = V(f.x, 0, f.z).normalize(),
      side = V(flat.z, 0, -flat.x);
    const forwardSpeed = v.x * flat.x + v.z * flat.z;
    const slip = v.x * side.x + v.z * side.z;
    const throttle = c.driverView
      ? pedalCommand
      : m * (0.18 + 0.82 * Math.max(0, Math.cos(yaw)));
    b.pedal = Math.abs(throttle);
    const fraction = Math.abs(forwardSpeed) / maxSpeed;
    if (b.shift <= 0) {
      const was = b.gear;
      if (fraction > nextGear[was - 1]) b.gear++;
      else if (fraction < priorGear[was - 1]) b.gear--;
      if (b.gear !== was) b.shift = 0.11;
    }
    const rpmFloor = [0, 0.17, 0.39][b.gear - 1];
    const rpmCeiling = [0.34, 0.65, 1.05][b.gear - 1];
    // [ТЗ3 BUG-06] В упоре (газ есть, скорости нет) мотор нагружен: обороты растут,
    // а не стоят на холостых. b.stall читает только звук, на физику не влияет.
    b.stall = b.pedal > 0.5 ? clamp((b.pedal - 0.5) * 2, 0, 1) * clamp(1 - Math.abs(forwardSpeed) / 0.8, 0, 1) : 0;
    const rpm =
      0.13 +
      0.67 * clamp((fraction - rpmFloor) / (rpmCeiling - rpmFloor), 0, 1) +
      0.2 * b.pedal +
      0.32 * b.stall;
    b.rpm += (rpm - b.rpm) * (1 - Math.exp(-dt * 12));
    const target =
      maxSpeed *
      (b.boost > 0 ? 1.4 : 1) *
      (brace ? 0.5 : 1) *
      throttle *
      (throttle < 0 ? 0.49 : 1) *
      power;
    const braking = forwardSpeed * throttle < -0.16;
    const grip =
      (iced ? 0.45 : this.oil.some(o=>o.p.distanceToSquared(p)<.44) ? .55 : 1) *
      (1 - 0.83 * clamp((b.skidUntil - this.t) / 0.28, 0, 1));
    // A released pedal lets the body roll. Tire forces taper during an impact slide.
    const acceleration =
      (braking ? 29 : [21, 17.5, 15][b.gear - 1]) *
      (b.boost > 0 ? 1.55 : 1) *
      (brace ? 1.3 : 1) *
      (b.shift > 0 && !braking ? 0.48 : 1);
    const longitudinal =
      b.pedal > 0.015
        ? clamp((target - forwardSpeed) * 7, -acceleration, acceleration)
        : -clamp(forwardSpeed * 0.52, -2.0, 2.0);
    const traction = flat
      .multiplyScalar(longitudinal)
      .addScaledVector(side, -clamp(slip * 8, -13, 13))
      .multiplyScalar(dt * mass * grip);
    const roadImpulse = V();
    let scrub = 0;
    for (const [wheel, support] of supports) {
      const wanted = traction
        .clone()
        .projectOnPlane(support.normal)
        .multiplyScalar(
          b.driveHealth[wheel.position.x < 0 ? 0 : 1] / b.m.wheels.length,
        );
      const limit =
        Math.min(support.load, weightImpulse * 1.5) *
        (support.ground ? 2.35 : 0.98);
      if (support.bot) {
        const arm = support.point.clone().sub(b.body.worldCom());
        const surfaceYaw = support.bot.body.angvel().y;
        const yawError = yaw * turns - (wx.y - surfaceYaw) * 0.22;
        const tangent = V(arm.z, 0, -arm.x)
          .projectOnPlane(support.normal)
          .normalize();
        wanted.addScaledVector(
          tangent,
          clamp(yawError, -1, 1) * support.load * 0.55,
        );
        const relative = atPoint(
          b.body.linvel(),
          b.body.angvel(),
          b.body.worldCom(),
          support.point,
        ).sub(
          atPoint(
            support.bot.body.linvel(),
            support.bot.body.angvel(),
            support.bot.body.worldCom(),
            support.point,
          ),
        );
        const rolling = V(f.x, 0, f.z)
          .projectOnPlane(support.normal)
          .normalize();
        const lateral = relative
          .clone()
          .projectOnPlane(support.normal)
          .addScaledVector(rolling, -relative.dot(rolling));
        wanted.addScaledVector(lateral, (-mass * 0.12) / b.m.wheels.length);
        scrub = Math.max(
          scrub,
          Math.min(1, (support.load / weightImpulse) * 4) *
            (lateral.length() + Math.abs(yawError) * 0.6),
        );
      }
      const asked = wanted.length();
      wheel.userData.slip = asked > 0.0001 ? 1 - Math.min(1, limit / asked) : 0;
      if (support.bot && b.pedal > 0.08)
        scrub = Math.max(
          scrub,
          Math.min(1, (support.load / weightImpulse) * 6) *
            (wheel.userData.slip * 2.7 + 0.3),
        );
      wanted.clampLength(0, limit);
      if (support.ground) roadImpulse.add(wanted);
      else {
        this.impulse(b, wanted, support.point);
        this.impulse(support.bot, wanted.clone().negate(), support.point);
      }
    }
    this.impulse(b, roadImpulse);
    if (scrub > 0.15 && this.t - (b.deckSound ?? -1) > 0.14) {
      b.deckSound = this.t;
      this.fx("tire-metal", p, clamp(scrub * 0.57, 0.17, 1.3), b);
    }
    // Powered outward motion after regaining grip can supersede an earlier push.
    if (b.pushCredit && this.t - b.pushCredit.t > 0.14 && b.pedal > 0.2) {
      const radial = V(p.x, 0, p.z).normalize();
      b.pushCredit.self += Math.max(0, roadImpulse.dot(radial)) / mass;
    }
    if (
      roadWheels &&
      Math.abs(slip) > 1.65 &&
      this.t - (b.squealAt ?? -1) > 0.25
    ) {
      b.squealAt = this.t;
      this.fx("squeal", p, clamp(Math.abs(slip) / 6, 0.15, 1), b);
    }
  }
  collectImpact(e, hits) {
    const ca = this.w.getCollider(e.collider1()),
      cb = this.w.getCollider(e.collider2());
    if (!ca || !cb) return;
    let a = this.chassis.get(ca.handle),
      b = this.chassis.get(cb.handle);
    if (!a || !b) {
      const bot = a || b,
        ground = a ? cb : ca;
      if (
        bot?.live &&
        ground.handle === this.floor.handle &&
        this.pose(bot).u.y < -0.3 &&
        bot.preVel.y < -0.9 &&
        this.t - (bot.roofAt ?? -1) > 0.25
      ) {
        bot.roofAt = this.t;
        const p = V().copy(bot.body.translation()).setY(0.04);
        this.fx("roof", p, clamp(-bot.preVel.y * 0.4, 0.3, 2), bot);
      }
      return;
    }
    if (a === b || !a.live || !b.live) return;
    if (a.s > b.s) [a, b] = [b, a];
    const key = a.s * 8 + b.s;
    const recent=(this.touches.get(key) ?? -2)>this.t-.15;
    const reversed = this.chassis.get(ca.handle) !== a;
    const record = (normal, p, count, separated = false) => {
      const relative = atPoint(a.preVel, a.preAng, a.preCom, p).sub(
        atPoint(b.preVel, b.preAng, b.preCom, p),
      );
      const closing = relative.dot(normal),
        tangent = relative.clone().addScaledVector(normal, -closing);
      const pa = this.colliderParts.get((reversed ? cb : ca).handle),
        pb = this.colliderParts.get((reversed ? ca : cb).handle);
      const rubber =
        pa?.userData.kind === "wheel" || pb?.userData.kind === "wheel";
      // [ТЗ3 BUG-07] Sliding survives the impact cooldown and ends after three silent ticks.
      if(!separated&&!rubber && tangent.length()>1.1 && Math.abs(closing)<tangent.length()*.7){
        const previous=this.sliding.get(key);
        if(!previous||this.t-previous.pulse>=.05){
          this.onScrape?.(key,previous?"update":"start",p,clamp(tangent.length()*.22,.2,1.5),tangent.clone().normalize(),a);
          this.sliding.set(key,{pulse:this.t,seen:this.t});
        }else previous.seen=this.t;
      }
      if(recent)return;
      const restitution = (ca.restitution() + cb.restitution()) * 0.5;
      for (const [src, dst, sign] of [
        [a, b, 1],
        [b, a, -1],
      ]) {
        const outward = V(dst.preCom.x, 0, dst.preCom.z).normalize();
        const facing = src.desired ?? V();
        const force = normal.clone().multiplyScalar(sign);
        if (
          src.drive > 0.45 &&
          facing.dot(force) > 0.5 &&
          force.dot(outward) > 0.55 &&
          e.totalForceMagnitude() > dst.body.mass() * 4 &&
          src.preVel.dot(force) > 0.15
        ) {
          this.recordPush(
            src,
            dst,
            force.multiplyScalar(
              Math.min(3, (e.totalForceMagnitude() * dt) / dst.body.mass()),
            ),
          );
        }
      }
      const hit = hits.get(key);
      if (hit && !hit.separated && separated) return;
      if (closing < 0.22) {
        if (
          !rubber &&
          tangent.length() > 1.4 &&
          e.totalForceMagnitude() > 1 &&
          !hits.has(key)
        ) {
          hits.set(key, {
            a,
            b,
            key,
            spot: p,
            normal,
            closing,
            count,
            pa,
            pb,
            rubber,
            restitution,
            tangent,
            scrape: true,
          });
        }
        return;
      }
      if (
        hit &&
        !hit.scrape &&
        hit.rubber === rubber &&
        hit.normal.dot(normal) > 0.85 &&
        Math.abs(closing - hit.closing) < 0.22 * closing
      ) {
        hit.spot.lerp(p, count / (hit.count + count));
        hit.count += count;
        hit.separated &&= separated;
        hit.closing = Math.max(closing, hit.closing);
      } else if (
        !hit ||
        hit.scrape ||
        (hit.separated && !separated) ||
        closing > hit.closing
      )
        hits.set(key, {
          a,
          b,
          key,
          spot: p,
          normal,
          closing,
          count,
          pa,
          pb,
          rubber,
          restitution,
          tangent,
          separated,
        });
    };
    let active = false;
    this.w.contactPair(ca, cb, (m, flipped) => {
      const count = m.numSolverContacts();
      if (!count) return;
      active = true;
      const normal = V().copy(m.normal());
      if (Boolean(flipped) !== reversed) normal.negate();
      const p = V();
      for (let i = 0; i < count; i++) p.add(m.solverContactPoint(i));
      record(normal, p.multiplyScalar(1 / count), count);
    });
    // CCD can resolve a real impact before the last solver substep.
    if (!active && e.totalForceMagnitude() * dt > 0.05) {
      const reach =
        0.06 +
        dt *
          (a.preVel.length() +
            b.preVel.length() +
            a.preAng.length() +
            b.preAng.length());
      const near = ca.contactCollider(cb, reach);
      if (!near) return;
      const normal = V().copy(e.maxForceDirection());
      if (normal.lengthSq() < 0.5) return;
      if (normal.dot(near.normal1) < 0) normal.negate();
      if (reversed) normal.negate();
      record(normal, V().copy(near.point1).lerp(near.point2, 0.5), 1, true);
    }
  }
  contact({
    a,
    b,
    key,
    spot,
    normal,
    pa,
    pb,
    rubber,
    restitution,
    tangent,
    scrape,
    separated,
  }) {
    if (scrape && this.onScrape && this.sliding.has(key)) return;
    if (scrape) {
      this.touches.set(key, this.t);
      this.fx(
        "scrape",
        spot,
        clamp(tangent.length() * 0.22, 0.25, 1.8),
        a,
        tangent.clone().normalize(),
      );
      return;
    }
    const vn = Math.max(
      0,
      atPoint(a.preVel, a.preAng, a.preCom, spot)
        .sub(atPoint(b.preVel, b.preAng, b.preCom, spot))
        .dot(normal),
    );
    const mobility =
      impactMobility(a.body, spot, normal) +
      impactMobility(b.body, spot, normal);
    const energy = (0.5 * vn * vn) / mobility;
    if (energy < 0.025) return;
    this.touches.set(key, this.t);
    this.mark(a, b);
    this.mark(b, a);
    if (vn > 0.8) {
      // Rapier has already removed penetration. Only add the missing rebound speed.
      const separation = atPoint(
        b.body.linvel(),
        b.body.angvel(),
        b.body.worldCom(),
        spot,
      )
        .sub(atPoint(a.body.linvel(), a.body.angvel(), a.body.worldCom(), spot))
        .dot(normal);

      const impulse = separated
        ? 0
        : Math.max(0, restitution * vn - separation) / mobility;
      const j = normal.clone().multiplyScalar(impulse);
      this.impulse(b, j, spot);
      this.impulse(a, j.negate(), spot);
      const skid = clamp((vn - 1.0) * 0.087, 0, 0.6);
      a.skidUntil = Math.max(a.skidUntil, this.t + skid);
      b.skidUntil = Math.max(b.skidUntil, this.t + skid);
    }
    const severity = clamp(Math.sqrt(energy) * 0.57, 0.2, 3.8);
    if (energy > 0.13) {
      const grazing = !rubber && tangent.length() > Math.max(1.6, vn * 1.35);
      const kind = rubber ? "rubber" : grazing ? "scrape" : "hit";
      this.fx(
        kind,
        spot,
        severity,
        a,
        grazing ? tangent.clone().normalize() : normal,
      );
      if (vn > (rubber ? 2.8 : 1.05)) {
        const punch = severity * (rubber ? 0.74 : 1);
        dentPanel(a, pa, spot, normal, tangent, punch, this.t);
        dentPanel(b, pb, spot, normal.clone().negate(), tangent, punch, this.t);
      }
      for (const [victim, source, sign] of [
        [a, b, -1],
        [b, a, 1],
      ]) {
        const dv = V().copy(victim.body.linvel()).sub(victim.preVel);
        const jerk =
          dv.length() +
          0.22 * V().copy(victim.body.angvel()).sub(victim.preAng).length();
        this.onJolt?.(victim, clamp(jerk / 9, 0.06, 1));
        const force = normal.clone().multiplyScalar(sign);
        const change = Math.max(0, dv.dot(force));
        if (
          change > 0.25 &&
          (source.preVel.dot(force) > 0.12 || source.drive > 0.35)
        )
          this.recordPush(source, victim, force.multiplyScalar(change));
      }
    }
    for (const [src, dst] of [
      [a, b],
      [b, a],
    ]) {
      let dmg = Math.min(68, energy * 1.85);
      if (
        src.id === 4 &&
        src.spin > 0.37 &&
        src.m.tools.some((x) => x.parent === src.m.g)
      ) {
        const dir = V()
          .copy(dst.body.translation())
          .sub(src.body.translation())
          .setY(0.16)
          .normalize();
        const j = dir.multiplyScalar((1.1 + src.spin * 3) * dst.stats.mass);
        this.impulse(dst, j, spot);
        this.impulse(src, j.clone().multiplyScalar(-0.45));
        dmg += 15 + 25 * src.spin;
        src.spin *= 0.18;
        this.fx("cut", spot, 1.1, src);
      }
      if (dmg > 0.4)
        this.breakPart(
          dst,
          spot,
          dmg * (src.team === dst.team ? 0.5 : 1),
          dst === a ? pa : pb,
        );
    }
  }
  eliminate(b, why, credit = true) {
    if (!b.live) return;
    b.live = false;
    b.grip = null;
    b.body.setLinearDamping(1.6);
    b.body.setAngularDamping(2.1);
    this.outs.push(b);
    const cause = b.pushCredit;
    if (why === "Выезд за линию") {
      credit =
        credit &&
        !!cause &&
        this.t - cause.t <= 2.4 &&
        cause.self < cause.outward * 0.7;
      b.exitCause = credit ? "push" : "self";
    }
    const last = why === "Выезд за линию" ? cause : b.lastHit,
      k = last && this.t - last.t <= 5 ? this.bots[last.s] : null;
    if (credit && k && k.team !== b.team) k.bonus += 2;
    this.onOut(b, why, credit ? k : null);
  }
  finish(draw = false, byControl = false) {
    if (this.closed) return;
    this.closed = true;
    const ranked = this.bots
      .filter((b) => b.live)
      .sort((a, b) => {
        const points = (o) =>
          o.control +
          o.m.parts.reduce(
            (n, p) =>
              n + (p.parent === o.m.g ? Math.max(0, p.userData.hp) * 0.01 : 0),
            0,
          );
        const x = byControl
          ? points(b) - points(a)
          : len(a.body.translation()) - len(b.body.translation());
        return Math.abs(x) > 0.0001 ? x : a.s - b.s;
      })
      .concat([...this.outs].reverse());
    for (const b of this.bots) {
      b.body.setLinearDamping(1.55);
      b.drive = 0;
    }
    this.onResult({ ranked, draw, byControl, mode: this.mode });
  }
  step(inputs, coast = false) {
    if (this.interpolated) {
      for (const b of this.bots) {
        b.m.g.position.y = -0.204;
        b.m.g.rotation.set(0, 0, 0);
        this.sync(b);
        for (const wheel of b.m.wheels)
          if (wheel.parent === b.m.g)
            wheel.rotation.x = wheel.userData.roll ?? 0;
      }
      for (const piece of this.pieces) {
        piece.obj.position.copy(piece.body.translation());
        piece.obj.quaternion.copy(piece.body.rotation());
      }
      this.interpolated = false;
    }
    for (const piece of this.pieces) {
      (piece.prev ??= V()).copy(piece.body.translation());
      (piece.prevQ ??= new T.Quaternion()).copy(piece.body.rotation());
    }
    if (!coast && !this.closed) this.t += dt;
    const playing = !this.closed && !coast;
    const previousRadius = this.r;
    if (playing) {
      this.oil=this.oil.filter(o=>o.t>this.t);
      this.ice = this.ice.filter((o) => o.t > this.t);
      this.r =
        this.mode === 3
          ? this.baseR * (1 - 0.16334 * clamp((this.t - 90) / 5, 0, 1))
          : this.baseR;
      if (this.t > this.time) {
        const ot = this.t - this.time,
          slope = (Math.min(15, ot) * Math.PI) / 180;
        this.r -= ot * 0.1;
        this.w.gravity = {
          x: 11 * Math.sin(slope) * Math.cos(this.tiltDir),
          y: -11 * Math.cos(slope),
          z: 11 * Math.sin(slope) * Math.sin(this.tiltDir),
        };
      }
    }
    for (const b of this.bots) {
      b.prev = V().copy(b.body.translation());
      b.prevQ = (b.prevQ || new T.Quaternion()).copy(b.body.rotation());
      if (playing && b.live) this.input(b, inputs[b.s] ?? this.ai(b));
      else {
        const c = inputs[b.s],
          pedal = c?.driverView
            ? clamp(c.gas ?? 0, -1, 1)
            : Math.min(1, Math.hypot(c?.x ?? 0, c?.z ?? 0));
        b.freeRimSpeed = 3 * b.stats.speed * pedal;
        b.pedal = Math.abs(pedal);
        b.rpm += (0.12 + 0.88 * b.pedal - b.rpm) * (1 - Math.exp(-dt * 9));
        b.drive = 0;
      }
      b.preCom = V().copy(b.body.worldCom());
      b.preVel = V().copy(b.body.linvel());
      b.preAng = V().copy(b.body.angvel());
    }
    this.w.step(this.queue);
    const hits = new Map();
    this.queue.drainContactForceEvents((e) => {
      if (playing) this.collectImpact(e, hits);
    });
    for (const hit of hits.values()) this.contact(hit);
    for(const [key,event] of this.sliding)if(!playing||this.t-event.seen>dt*3){this.onScrape?.(key,"end");this.sliding.delete(key);}
    const crossings = [];
    for (const b of this.bots) {
      this.sync(b);
      const { p, u, f } = this.pose(b);
      const v = b.body.linvel();
      const angular = b.body.angvel(),
        rot = b.rig.quaternion,
        com = b.body.worldCom();
      const axleY = V(1, 0, 0).applyQuaternion(rot).y;
      let landing = null;
      for (const wheel of b.m.wheels) {
        if (wheel.parent !== b.m.g) continue;
        const data = wheel.userData;
        const hub = V(
          wheel.position.x,
          wheel.position.y - 0.204,
          wheel.position.z,
        )
          .applyQuaternion(rot)
          .add(p);
        const support = this.wheelSupport(b, wheel, hub, u, axleY) || (GAME_CONFIG.vehicle==="raycast"?b.tireSupports.get(wheel):null);
        data.prevCompression = data.compression ?? 0;
        if (support && (data.airTicks ?? 0) >= 3) {
          const approach = atPoint(b.preVel, b.preAng, b.preCom, hub);
          if (support.bot) {
            const other = support.bot.body;
            approach.sub(
              atPoint(
                other.linvel(),
                other.angvel(),
                other.worldCom(),
                support.point,
              ),
            );
          }
          const descent = -approach.dot(support.normal);
          if (descent > 0.8) {
            data.springSpeed = Math.min(3.2, descent * 0.5);
            if (support.ground && (!landing || descent > landing.descent))
              landing = {
                descent,
                point: V(hub.x, 0.029, hub.z),
                direction: V(approach.x, 0, approach.z),
              };
          }
        }
        data.airTicks = support ? 0 : (data.airTicks ?? 0) + 1;
        const previous = data.prevCompression;
        const speed = data.springSpeed ?? 0;
        data.springSpeed = speed + (-330 * previous - 21 * speed) * dt;
        data.compression = clamp(previous + data.springSpeed * dt, 0, 0.079);
        if (
          data.compression === 0 ||
          (data.compression === 0.079 && data.springSpeed > 0)
        )
          data.springSpeed = 0;
        const hubVelocity = atPoint(v, angular, com, hub);
        if (support) {
          if (support.bot) {
            const body = support.bot.body;
            hubVelocity.sub(
              atPoint(
                body.linvel(),
                body.angvel(),
                body.worldCom(),
                support.point,
              ),
            );
          }
          const along = f.clone().projectOnPlane(support.normal).normalize();
          const rolling = hubVelocity.dot(along) / data.radius;
          const slip =
            playing && b.live && b.pedal > 0.05 ? (data.slip ?? 0) : 0;
          data.omega = T.MathUtils.lerp(
            rolling,
            b.freeRimSpeed / data.radius,
            slip,
          );
        } else {
          const target = b.freeRimSpeed / data.radius;
          const response = Math.abs(target) > 0.01 ? 9 : 1.8;
          data.omega = T.MathUtils.lerp(
            data.omega ?? hubVelocity.dot(f) / data.radius,
            target,
            1 - Math.exp(-dt * response),
          );
        }
        data.exposure.value = Math.min(
          0.042,
          (Math.abs(data.omega) * 0.006) / (2 * Math.PI),
        );
        data.previousRoll = data.roll ?? 0;
        data.roll = data.previousRoll + data.omega * dt;
        wheel.rotation.x = data.roll;
      }
      if (landing && playing && this.t - (b.lastLand ?? -1) > 0.16) {
        b.lastLand = this.t;
        this.fx(
          "land",
          landing.point,
          clamp(landing.descent / 4, 0.24, 1.55),
          b,
          landing.direction.normalize(),
        );
      }
      showDents(b, this.t + (coast ? dt * 4 : 0));
      for (const tool of b.m.tools) {
        if (tool.parent !== b.m.g) continue;
        if (b.id === 4) tool.rotation.y = b.spinPhase;
        if (b.id === 5) tool.rotation.x = b.lift > this.t ? -0.45 : 0;
        if (b.id === 3)
          tool.rotation.y = b.grip ? -0.22 * Math.sign(tool.position.x) : 0;
      }
      if (!playing || !b.live) continue;
      b.flipped = !b.stats.invertible && u.y < -0.5 ? b.flipped + dt : 0;
      b.side = u.y >= -0.5 && u.y < 0.5 && len(v) < 0.13 ? b.side + dt : 0;
      b.stuck = !b.m.wheels.some((w) => w.parent === b.m.g) ? b.stuck + dt : 0;
      b.control +=
        dt *
        ((len(p) < this.r * 0.36 ? 1 : 0) +
          (b.lastHit && this.t - b.lastHit.t < 0.26 && b.drive > 0.5 ? 1 : 0));
      if (len(p) > this.r)
        crossings.push({
          b,
          f: fraction(b.prev, p, this.r, previousRadius),
          why: "Выезд за линию",
        });
      else if (b.flipped >= 3 || b.side >= 8 || b.stuck >= 10)
        crossings.push({
          b,
          f: 1,
          why: b.stuck >= 10 ? "Потеря хода" : "Переворот",
        });
      if (b.heat >= 70 && !b.onFire) {
        this.fx("ignite", p.clone().add(V(0, 0.15, 0)), 1.0, b);
        b.onFire = true;
      }
      if (b.heat < 58) b.onFire = false;
      if (
        b.heat > 70 &&
        Math.floor(this.t * 12) !== Math.floor((this.t - dt) * 12)
      )
        this.fx("fire", p, 0.3, b, V(0, 1, 0));
    }
    for (const p of this.pieces) {
      p.obj.position.copy(p.body.translation());
      p.obj.quaternion.copy(p.body.rotation());
    }
    if (!playing) return;
    crossings.sort((a, b) => a.f - b.f);
    const tied = (a, b) =>
      a &&
      b &&
      a.why === "Выезд за линию" &&
      b.why === a.why &&
      Math.abs(a.f - b.f) < 0.2;
    for (let i = 0; i < crossings.length; i++) {
      const e = crossings[i];
      if (e.why === "Выезд за линию") {
        e.b.exitRadius = T.MathUtils.lerp(previousRadius, this.r, e.f);
        e.b.exitPoint = e.b.prev
          .clone()
          .lerp(e.b.body.translation(), e.f)
          .setY(0)
          .setLength(e.b.exitRadius);
      }
      this.eliminate(
        e.b,
        e.why,
        !(tied(e, crossings[i - 1]) || tied(e, crossings[i + 1])),
      );
      if (this.mode === 0 && i === 0 && !tied(e, crossings[1])) break;
    }
    const live = this.bots.filter((b) => b.live);
    if (new Set(live.map((b) => b.team)).size <= 1) this.finish(!live.length);
    else if (this.t >= this.time + 30) this.finish(false, true);
  }
  renderPose(alpha) {
    this.interpolated = true;
    for (const b of this.bots) {
      if (!b.prevQ) continue;
      b.rig.position.copy(b.prev).lerp(b.body.translation(), alpha);
      b.rig.quaternion
        .copy(b.prevQ)
        .slerp(this.viewRotation.copy(b.body.rotation()), alpha);
      b.shadow.position.set(b.rig.position.x, 0.019, b.rig.position.z);
      for (const w of b.m.wheels)
        if (w.parent === b.m.g && w.userData.roll !== undefined) {
          w.rotation.x = T.MathUtils.lerp(
            w.userData.previousRoll,
            w.userData.roll,
            alpha,
          );
        }
    }
    for (const b of this.bots)
      this.showSuspension(
        b,
        b.m.wheels.map((w) =>
          T.MathUtils.lerp(
            w.userData.prevCompression ?? 0,
            w.userData.compression ?? 0,
            alpha,
          ),
        ),
      );
    for (const p of this.pieces)
      if (p.prevQ) {
        p.obj.position.copy(p.prev).lerp(p.body.translation(), alpha);
        p.obj.quaternion
          .copy(p.prevQ)
          .slerp(this.viewRotation.copy(p.body.rotation()), alpha);
      }
  }
  showSuspension(b, travel) {
    let count = 0,
      total = 0,
      pitch = 0,
      roll = 0,
      z2 = 0,
      x2 = 0;
    b.m.wheels.forEach((w, i) => {
      if (w.parent !== b.m.g) return;
      const d = travel[i],
        { x, z } = w.position,
        art = w.getObjectByName("suspension-travel");
      art.position.set(
        0,
        d * Math.cos(w.rotation.x),
        -d * Math.sin(w.rotation.x),
      );
      total += d;
      pitch += d * z;
      roll += d * x;
      z2 += z * z;
      x2 += x * x;
      count++;
    });
    b.m.g.position.y = -0.204 - total / Math.max(1, count);
    b.m.g.rotation.set(
      (0.82 * pitch) / Math.max(0.01, z2),
      0,
      (-0.8 * roll) / Math.max(0.01, x2),
    );
  }
  dispose() {
    for (const b of this.bots) {
      this.scene.remove(b.rig, b.shadow);
      const clean = (o) => {
        if (o.undamagedGeometry) o.geometry.dispose();
      };
      b.rig.traverse(clean);
      for (const part of b.m.parts)
        if (part.parent !== b.m.g) part.traverse(clean);
      for (const wheel of b.m.wheels)
        wheel.getObjectByName("rubber-crown").material.dispose();
      b.shadow.geometry.dispose();
      b.shadow.material.dispose();
    }
    for (const d of this.pieces) this.scene.remove(d.obj);
    this.w.free();
    this.queue.free();
  }
}
