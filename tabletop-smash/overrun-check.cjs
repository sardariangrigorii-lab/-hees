const assert = require("node:assert/strict");
const path = require("node:path"),
  { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");
(async () => {
  const local = path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
    url = new URL(process.argv[2] || pathToFileURL(local).href);
  url.hash = "qa";
  const browser = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: ["--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"), "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
        viewport: { width: 720, height: 480 },
      }),
      errors = [];
    page.on("console", (m) => {
      if (m.type() === "error")
        console.error(m.text(), m.location().url.slice(0, 100));
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const reply = await require("./test-page.cjs")(page, url.href);
    if (url.protocol === "https:") {
      assert.equal(reply.status(), 200);
      assert.equal(new URL(reply.url()).pathname, url.pathname);
    }
    await page.waitForFunction(
      () => window.tableTest?.phase === "garage",
      null,
      { timeout: 120000, polling: 100 },
    );
    await page.locator("#mode").selectOption("0");
    await page.locator("#start").click();
    await page.waitForFunction(() => tableTest.phase === "grid");
    const data = await page.evaluate(() => {
      tableTest.freezeFrame();
      const orig = tableTest.heat,
        none = [{}, {}],
        full = { x: 0, z: 1, driverView: true, steer: 0, gas: 1 };
      function trial(
        kind,
        gas,
        enemy = 4,
        speed = 0,
        offset = 0.025,
        yaw = Math.PI,
        attacker = 1,
        tilt = Math.PI,
      ) {
        const h = new orig.constructor(
          orig.scene,
          0,
          [attacker, enemy],
          () => {},
          () => {},
          () => {},
        );
        const [a, b] = h.bots;
        function park(bot, x, y, z, roof) {
          bot.body.setTranslation({ x, y, z }, true);
          bot.body.setRotation(
            roof
              ? { x: Math.sin(yaw / 2), y: 0, z: Math.cos(yaw / 2), w: 0 }
              : { x: 0, y: 0, z: 0, w: 1 },
            true,
          );
          bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          bot.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          h.sync(bot);
        }
        park(b, 0, 0.54, 0, true);
        park(a, offset, 0.21, -2.4, false);
        for (let i = 0; i < 32; i++) h.step(none);
        if (kind === "top") {
          park(a, offset, 1.08, -0.13, false);
          for (let i = 0; i < 33; i++) h.step(none);
        }
        if (kind === "tipping") {
          park(a, offset, 0.21, -1.85, false);
          const qt = b.rig.quaternion
            .clone()
            .setFromEuler(b.rig.rotation.clone().set(tilt, yaw, 0.02, "YXZ"));
          b.body.setRotation(qt, true);
          b.body.setTranslation({ x: 0, y: 0.4, z: 0 }, true);
          b.body.setAngvel({ x: 0.9, y: 0, z: 0 }, true);
          h.sync(b);
        }
        a.body.setLinvel({ x: 0, y: 0, z: speed }, true);
        let roofTicks = 0,
          pureTicks = 0,
          loadedTicks = 0,
          peakOnTarget = 0,
          clear = false,
          top = 0,
          out = false;
        for (let i = 0; i < 165 && !h.closed; i++) {
          h.step([gas ? full : {}, {}]);
          const p = a.body.translation(),
            q = b.body.translation();
          const onOpponent = [...a.tireSupports.values()].filter(
            (s) => s.bot === b,
          ).length;
          if (onOpponent) {
            roofTicks++;
            const supportLoad = [...a.tireSupports.values()]
              .filter((s) => s.bot === b)
              .reduce((sum, s) => sum + s.load, 0);
            if (supportLoad > 0.013) {
              loadedTicks++;
              peakOnTarget = Math.max(peakOnTarget, p.y);
            }

            if (onOpponent === a.tireSupports.size) pureTicks++;
          }
          if (Math.abs(p.z - q.z) < 0.7) top = Math.max(top, p.y);
          if (roofTicks && p.z > q.z + 1.15 && p.y < 0.36) clear = true;
          if (!b.live) out = true;
        }
        const res = {
          driverZ: a.body.translation().z,
          targetZ: b.body.translation().z,
          roofTicks,
          pureTicks,
          loadedTicks,
          peakOnTarget,
          clear,
          top,
          y: a.body.translation().y,
          out,
        };
        h.dispose();
        return res;
      }
      const topGas = trial("top", true),
        topIdle = trial("top", false);
      const pairs = [];
      const tipping = (gas) => trial("tipping", gas, 2, 12, 0.32, 0, 1, 2.6);
      pairs.push({
        attacker: 1,
        id: 2,
        gas: tipping(true),
        idle: tipping(false),
      });
      // Strike first, keeping the throttle down through the entire overturn and recovery.
      const h = new orig.constructor(
        orig.scene,
        0,
        [0, 1],
        () => {},
        () => {},
        () => {},
      );
      const [ram, victim] = h.bots;
      for (const [b, z, yaw, x] of [
        [ram, -1.34, 0, 0.17],
        [victim, 0.6, Math.PI, 0],
      ]) {
        b.body.setTranslation({ x, y: 0.209, z }, true);
        b.body.setRotation(
          { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
          true,
        );
        b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        h.sync(b);
      }
      for (let i = 0; i < 16; i++) h.step(none);
      ram.body.setLinvel({ x: 0, y: 0, z: 12 }, true);
      let upside = false,
        reengaged = false,
        recoveredSpeed = 0;
      for (let i = 0; i < 150 && !h.closed; i++) {
        h.step([{}, upside ? { ...full, z: -1 } : {}]);
        if (h.pose(victim).u.y < 0) upside = true;
        if (
          upside &&
          victim.drive > 0.5 &&
          victim.tireSupports.size &&
          h.pose(victim).u.y > 0.5
        ) {
          reengaged = true;
          const v = victim.body.linvel();
          recoveredSpeed = Math.max(recoveredSpeed, Math.hypot(v.x, v.z));
        }
      }
      h.dispose();
      return { topGas, topIdle, pairs, upside, reengaged, recoveredSpeed };
    });
    console.log(JSON.stringify(data));
    assert.deepEqual(errors, []);
    assert(
      data.topGas.pureTicks > 0 &&
        data.topGas.clear &&
        data.topGas.driverZ > data.topIdle.driverZ + 1,
    );
    assert(
      data.pairs.some(
        (p) =>
          p.gas.clear && p.gas.loadedTicks >= 2 && p.gas.peakOnTarget > 0.37,
      ),
    );
    console.log(
      "PASS tire grip on overturned opponent, obstacle clearance, throttle versus coast",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
