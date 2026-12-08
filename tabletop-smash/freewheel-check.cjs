const assert = require("node:assert/strict");

const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

(async () => {
  const local = path.join(__dirname, "dist/Tabletop-Smash-Arena.html");
  const url = new URL(process.argv[2] || pathToFileURL(local).href);
  url.hash = "qa";
  const browser = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: ["--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"), "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 800, height: 560 },
    });
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error")
        console.error(m.text(), m.location().url.slice(0, 100));
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const response = await require("./test-page.cjs")(page, url.href);
    if (url.protocol === "https:") {
      assert.equal(response.status(), 200);
      assert.equal(new URL(response.url()).pathname, url.pathname);
    }
    await page.waitForFunction(
      () => window.tableTest?.phase === "garage",
      null,
      { timeout: 120000, polling: 100 },
    );
    await page.locator("#mode").selectOption("0");
    await page.locator("#start").click();
    await page.waitForFunction(() => tableTest.phase === "grid");
    await page.evaluate(() => {
      tableTest.freezeFrame();
      tableTest.renderer.setPixelRatio(0.35);
    });
    const metrics = await page.evaluate(() => {
      const match = tableTest.heat,
        idle = [{}, {}];
      const input = (gas) => [
        { driverView: true, gas, steer: 0.6, x: 0, z: gas, boost: true },
        {},
      ];
      const results = [];
      for (let id = 0; id < 6; id++) {
        const spawn = () => {
          const h = new match.constructor(
            match.scene,
            0,
            [id, (id + 1) % 6],
            () => {},
            () => {},
            () => {},
          );
          const b = h.bots[0];
          b.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
          b.body.setTranslation({ x: 0, y: 0.5, z: 0 }, true);
          h.sync(b);
          for (let k = 0; k < 32; k++) h.step(idle);
          return h;
        };
        const roll = spawn(),
          control = spawn(),
          b = roll.bots[0];
        let error = 0,
          angleError = 0;
        function advance(ticks, gas) {
          for (let k = 0; k < ticks; k++) {
            roll.step(input(gas));
            control.step(idle);
            const ref = control.bots[0];
            error = Math.max(
              error,
              b.rig.position.distanceTo(ref.rig.position),
            );
            angleError = Math.max(
              angleError,
              b.rig.quaternion.angleTo(ref.rig.quaternion),
            );
          }
        }
        advance(28, 1);
        const rpms = () =>
          b.m.wheels.map((w) => (w.userData.omega * 60) / (2 * Math.PI));
        const first = rpms(),
          spin = Math.min(...first),
          engine = b.rpm;
        const roofUp = roll.pose(b).u.y;
        advance(16, 0);
        const coast = rpms()[0] / first[0],
          released = b.pedal === 0 && b.rpm < engine;
        advance(32, -1);
        const reversed = Math.max(...rpms());
        results.push({
          id,
          spin,
          reversed,
          coast,
          released,
          engine,
          error,
          angleError,
          roofUp,
          turbo: b.turbo,
        });
        roll.dispose();
        control.dispose();
      }
      return results;
    });
    for (const r of metrics) {
      assert(
        r.roofUp < -0.5 && r.spin > 700 && r.reversed < -700 && r.engine > 0.95,
        JSON.stringify(r),
      );
      assert(
        r.coast > 0 && r.coast < 0.8 && r.released && r.turbo === 3,
        JSON.stringify(r),
      );
      assert(r.error < 0.00001 && r.angleError < 0.0015, JSON.stringify(r));
    }
    await page.getByText("Начать раунд →").click();
    await page.evaluate(() => {
      tableTest.advanceFrames(33, 100);
      const h = tableTest.heat,
        b = h.bots[0];
      h.ai = () => ({});
      b.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
      b.body.setTranslation({ x: 0, y: 0.49, z: 0 }, true);
      b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      h.sync(b);
      tableTest.advanceFrames(28);
    });
    await page.keyboard.down("ArrowUp");
    const keyboard = await page.evaluate(() => {
      tableTest.advanceFrames(28);
      const b = tableTest.heat.bots[0];
      return {
        rpm: (b.m.wheels[0].userData.omega * 60) / (Math.PI * 2),
        gas: b.pedal,
        drive: b.drive,
        uiSpeed: document.querySelector("#dashSpeed").textContent,
      };
    });
    await page.keyboard.up("ArrowUp");
    assert(
      keyboard.gas === 1 &&
        keyboard.drive === 0 &&
        keyboard.rpm > 700 &&
        keyboard.uiSpeed === "0",
      JSON.stringify(keyboard),
    );
    const afterKO = await page.evaluate(() => {
      const t = tableTest,
        b = t.heat.bots[0],
        h = t.heat;
      // The late key press arrives when the overturned chassis has already lost.
      for (let i = 0; i < 190 && b.live; i++) {
        h.step([{}, {}]);
      }
      return { out: !b.live, phase: t.phase };
    });
    assert(afterKO.out);
    await page.keyboard.down("ArrowUp");
    const picture = await page.evaluate(() => {
      const t = tableTest,
        b = t.heat.bots[0];
      const wheels = b.m.wheels,
        initial = wheels.map((w) => w.rotation.x);
      t.advanceFrames(22);
      const advanced = wheels.map((w) => w.rotation.x),
        cam = t.camera;
      t.renderer.setPixelRatio(1);
      t.advanceFrames(1, 0);
      cam.updateMatrixWorld(true);
      const cv = t.renderer.domElement,
        lookup = (v) => [
          ((v.x + 1) * cv.width) / 2,
          ((1 - v.y) * cv.height) / 2,
        ];
      const hub = wheels
        .map((w) => w.getWorldPosition(b.rig.position.clone()))
        .sort(
          (a, z) =>
            a.distanceToSquared(cam.position) -
            z.distanceToSquared(cam.position),
        )[0];
      const [x, y] = lookup(hub.clone().project(cam));
      const c = document.createElement("canvas");
      c.width = c.height = 72;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      const capture = () => {
        t.renderer.render(t.heat.scene, cam);
        ctx.drawImage(cv, x - 36, y - 36, 72, 72, 0, 0, 72, 72);
        return ctx.getImageData(0, 0, 72, 72).data;
      };
      wheels.forEach((w, i) => (w.rotation.x = initial[i]));
      const first = capture();
      wheels.forEach((w, i) => (w.rotation.x = advanced[i]));
      const second = capture();
      let changed = 0;
      for (let i = 0; i < first.length; i += 4) {
        if (
          Math.abs(first[i] - second[i]) +
            Math.abs(first[i + 1] - second[i + 1]) +
            Math.abs(first[i + 2] - second[i + 2]) >
          14
        )
          changed++;
      }
      return {
        rpm: (b.m.wheels[0].userData.omega * 60) / (2 * Math.PI),
        changed,
        drive: b.drive,
        phase: t.phase,
      };
    });
    await page.keyboard.up("ArrowUp");
    assert(
      picture.rpm > 700 && picture.changed > 15 && picture.drive === 0,
      JSON.stringify(picture),
    );
    console.log("late throttle and rendered wheel", JSON.stringify(picture));
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        minRPM: Math.min(...metrics.map((r) => r.spin)),
        maxBodyDifference: Math.max(...metrics.map((r) => r.error)),
        keyboard,
      }),
    );
    console.log(
      "PASS six inverted robots, reverse, coast and keyboard throttle at zero road speed",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
