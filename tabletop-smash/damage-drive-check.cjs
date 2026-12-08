const fs = require("node:fs"),
  path = require("node:path"),
  esbuild = require("esbuild");
const assert = require("node:assert/strict");
const canvas = () => ({
  width: 8,
  height: 8,
  style: {},
  addEventListener() {},
  removeEventListener() {},
  getContext() {
    return new Proxy(
      {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        createRadialGradient: () => ({ addColorStop() {} }),
        createLinearGradient: () => ({ addColorStop() {} }),
      },
      { get: (a, k) => a[k] ?? (() => {}) },
    );
  },
});
global.document = { createElement: canvas, createElementNS: canvas };
const compiled = esbuild.buildSync({
  stdin: {
    contents: 'export * from "./world.js"; export * as T from "three";',
    resolveDir: __dirname,
  },
  bundle: true,
  format: "cjs",
  platform: "node",
  loader: { ".webp": "dataurl" },
  write: false,
  minify: true,
});
const mod = { exports: {} };
new Function("module", "exports", "require", compiled.outputFiles[0].text)(
  mod,
  mod.exports,
  require,
);
(async () => {
  const { Heat, init, T } = mod.exports;
  await init();
  const scene = new T.Scene(),
    none = [{}, {}],
    full = { x: 0, z: 1, driverView: true, steer: 0, gas: 1 };
  function make(ids, fx = () => {}) {
    return new Heat(
      scene,
      0,
      ids,
      fx,
      () => {},
      () => {},
    );
  }
  function place(h, b, x, y, z, roof = false) {
    b.body.setTranslation({ x, y, z }, true);
    b.body.setRotation({ x: 0, y: 0, z: roof ? 1 : 0, w: roof ? 0 : 1 }, true);
    b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    h.sync(b);
  }
  function vulnerability(warm, opposite = false) {
    const h = make([2, 0]),
      b = h.bots[0],
      panels = b.m.parts
        .filter((p) => p.userData.kind === "armor")
        .sort((p, q) => p.position.x - q.position.x);
    const a = panels[0],
      other = panels[1],
      point = a.getWorldPosition(new T.Vector3()),
      away = other.getWorldPosition(new T.Vector3());
    if (warm) h.breakPart(b, point, 12, a);
    const target = opposite ? other : a,
      where = opposite ? away : point,
      initial = target.userData.hp;
    h.breakPart(b, where, 6, target);
    const loss = initial - target.userData.hp;
    h.breakPart(b, point, 100, a);
    const mass = b.body.mass();
    h.breakPart(
      b,
      point,
      9,
      b.m.g.children.find((x) => x.userData.shellKind === "frame"),
    );
    const hp = [...b.driveHealth],
      lost = a.parent !== b.m.g;
    h.dispose();
    return { loss, hp, lost, mass };
  }
  const fresh = vulnerability(false),
    same = vulnerability(true),
    opposite = vulnerability(true, true);
  assert(same.loss > fresh.loss * 1.18);
  assert(Math.abs(opposite.loss - fresh.loss) < 1e-6);
  assert(same.lost && same.hp[0] < 1 && same.hp[1] === 1);
  function stack(powered, bots, roof = false, offset = -0.13, lowerAI = bots) {
    const events = [];
    const h = make([1, 4], (k, p, n) => events.push([k, n]));
    const [a, b] = h.bots;
    place(h, b, 0, roof ? 0.49 : 0.21, 0, roof);
    place(h, a, 0, 0.21, -2.4);
    for (let i = 0; i < 32; i++) h.step(none);
    place(h, a, 0.025, 1.08, offset);
    for (let i = 0; i < 33; i++) h.step(none);
    events.length = 0;
    let turned = 0,
      maxYaw = 0,
      loaded = 0,
      passed = false,
      reversed = false;
    for (let i = 0; i < 180 && !h.closed; i++) {
      const c = bots ? h.ai(a) : powered ? full : {};
      if (a.stackRun && c.gas < 0) reversed = true;
      h.step([c, lowerAI ? undefined : {}]);
      if (
        [...a.tireSupports.values()].some((s) => s.bot === b && s.load > 0.001)
      )
        loaded++;
      const ap = a.body.translation(),
        bp = b.body.translation();
      if (loaded && Math.hypot(ap.x - bp.x, ap.z - bp.z) > 1.23 && ap.y < 0.34)
        passed = true;
      const omega = Math.abs(a.body.angvel().y);
      turned += omega / 60;
      maxYaw = Math.max(maxYaw, omega);
    }
    const r = {
      loaded,
      passed,
      reversed,
      position: a.body.translation(),
      target: b.body.translation(),
      turns: turned / (2 * Math.PI),
      maxYaw,
      audio: events.filter((e) => e[0] === "tire-metal").length,
    };
    h.dispose();
    return r;
  }
  const idle = stack(false, false),
    gas = stack(true, false),
    autonomous = stack(false, true),
    escape = stack(false, true, false, -0.32, false);
  const starts = [-0.43, -0.32, 0.08, 0.23, 0.38];
  const exits = starts.map((z) => ({ z, ...stack(true, false, false, z) }));
  function edgeCredit(alsoDrive) {
    const h = make([0, 1]),
      [a, b] = h.bots,
      direction = new T.Vector3(0, 0, 1),
      pulses = [];
    h.onJolt = (bot, power) => pulses.push([bot.s, power]);
    place(h, a, 0, 0.209, 2.1);
    place(h, b, 0, 0.209, 4.0);
    for (let i = 0; i < 18; i++) h.step(none);
    a.body.setLinvel({ x: 0, y: 0, z: 10 }, true);
    for (let i = 0; i < 150 && !b.pushCredit; i++) h.step(none);
    const struck = Boolean(b.pushCredit);
    if (struck && alsoDrive) {
      place(h, a, -3, 0.209, -2);
      place(h, b, 0, 0.209, 1.3);
      for (let i = 0; i < 35; i++) h.step(none);
      for (let i = 0; i < 120 && !h.closed; i++) h.step([{}, full]);
    } else {
      for (let i = 0; i < 130 && !h.closed; i++) h.step(none);
    }
    const result = { struck, credit: a.bonus, why: b.exitCause, pulses };
    h.dispose();
    return result;
  }
  const pushed = edgeCredit(false),
    own = edgeCredit(true);
  console.log("edge and haptics", JSON.stringify({ pushed, own }));
  assert(pushed.struck && pushed.why === "push" && pushed.credit === 2);
  assert(own.why === "self" && own.credit === 0);
  assert(
    pushed.pulses.some(([id]) => id === 0) &&
      pushed.pulses.some(([id]) => id === 1),
  );
  console.log(
    JSON.stringify({ fresh, same, opposite, idle, gas, autonomous, escape }),
  );
  assert(idle.loaded > 0 && idle.turns < 0.5 && !idle.passed);
  assert(gas.audio > 0 && gas.turns < 1);
  assert(exits.some((c) => c.loaded > 2 && c.passed));
  assert(autonomous.passed && autonomous.audio > 0 && autonomous.turns < 1);
  assert(escape.reversed && escape.passed && escape.turns < 0.5);
  console.log(
    "PASS local armour fatigue, exposed motor, sustained tire sound and AI dismount",
  );
})().catch((err) => {
  console.error(
    err.stack
      ?.split("\n")
      .slice(0, 7)
      .map((s) => s.slice(0, 340))
      .join("\n"),
  );
  process.exitCode = 1;
});
