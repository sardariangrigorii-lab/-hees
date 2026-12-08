const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: [
      "--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"),
      "--enable-unsafe-swiftshader",
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 840, height: 600 },
    });
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error")
        console.error(m.text(), m.location().url.slice(0, 100));
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await require("./test-page.cjs")(
      page,
      pathToFileURL(path.join(__dirname, "dist/Tabletop-Smash-Arena.html"))
        .href + "#qa",
    );
    await page.waitForFunction(
      () => window.tableTest?.phase === "garage",
      null,
      { timeout: 120000, polling: 100 },
    );
    await page.locator("#mode").selectOption("0");
    await page.locator("#start").click();
    await page.waitForFunction(() => tableTest.phase === "grid");
    const results = await page.evaluate(() => {
      tableTest.freezeFrame();
      const ref = tableTest.heat;
      function run(
        attacker,
        defender,
        speed,
        theta,
        offset = 0,
        otherSpeed = 0,
      ) {
        let impact = null,
          launch = 0,
          yaw = 0,
          headingChange = 0,
          tilt = 1,
          minSeparation = Infinity,
          hpos = 0,
          peak = 0,
          highestAbove = 0,
          passed = false;
        const h = new ref.constructor(
          ref.scene,
          0,
          [attacker, defender],
          (kind, p, pow) => {
            if (["hit", "rubber", "scrape"].includes(kind) && !impact) {
              impact = { t: h.t, z: b.body.translation().z, power: pow };
            }
          },
          () => {},
          () => {},
        );
        const [a, b] = h.bots,
          none = [{}, {}];
        const pose = (bot, x, z, ang) => {
          bot.body.setTranslation({ x, y: 0.209, z }, true);
          bot.body.setRotation(
            { x: 0, y: Math.sin(ang / 2), z: 0, w: Math.cos(ang / 2) },
            true,
          );
          bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          bot.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          h.sync(bot);
        };
        pose(a, offset, -1.34, 0);
        pose(b, 0, 0.6, theta);
        for (let i = 0; i < 16; i++) h.step(none);
        const base = b.body.translation().y;
        const start = a.body.translation().y;
        a.body.setLinvel({ x: 0, y: 0, z: speed }, true);
        b.body.setLinvel({ x: 0, y: 0, z: otherSpeed }, true);
        for (let k = 0; k < 110; k++) {
          h.step(none);
          const ap = a.body.translation(),
            bp = b.body.translation();
          if (impact) {
            launch = Math.max(launch, b.body.linvel().y);
            yaw = Math.max(yaw, Math.abs(b.body.angvel().y));
            tilt = Math.min(tilt, h.pose(b).u.y);
            peak = Math.max(peak, bp.y - base);
            highestAbove = Math.max(highestAbove, ap.y - start);
            passed ||= ap.z > bp.z + 0.25 && ap.y > bp.y + 0.18;
            minSeparation = Math.min(
              minSeparation,
              Math.hypot(ap.x - bp.x, ap.z - bp.z),
            );
            if (h.t - impact.t <= 0.36) {
              hpos = bp.z - impact.z;
              const f = h.pose(b).f;
              const angle = Math.atan2(f.x, f.z) - theta;
              headingChange = Math.max(
                headingChange,
                Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))),
              );
            }
          }
        }
        const dents = a.dents.length + b.dents.length,
          smallParts = h.pieces.filter((p) => p.anchor).length;
        h.dispose();
        return {
          dents,
          smallParts,
          distance: hpos,
          height: peak,
          attackHeight: highestAbove,
          passed,
          launch,
          yaw,
          headingChange,
          minUp: tilt,
          power: impact?.power,
        };
      }
      return {
        jackalCentre: run(0, 1, 10, Math.PI / 2, 0),
        jackalCorner: run(0, 1, 10, Math.PI / 2, 0.48),
        jackalWedge: run(0, 1, 10, Math.PI, 0.17),
        slow: run(1, 2, 4, Math.PI / 2),
        side: run(1, 2, 10, Math.PI / 2),
        corner: run(1, 2, 10, Math.PI / 2, 0.66),
        rear: run(1, 2, 10, 0),
        nose: run(1, 1, 10, Math.PI),
        ramp: run(1, 0, 13, Math.PI),
        rampRhino: run(1, 2, 13, Math.PI),
        received: run(0, 1, 12, Math.PI, 0.17),
        receivedSide: run(0, 1, 12, Math.PI / 2, 0.27),
        closing: run(1, 1, 10, Math.PI, -0.03, -4),
        following: run(1, 1, 10, 0, 0, 5),
      };
    });
    console.log(JSON.stringify(results, null, 2));
    assert.deepEqual(errors, []);
    assert(results.side.distance > results.slow.distance);
    assert(results.corner.yaw > results.side.yaw);
    assert(results.closing.power > results.following.power);
    assert(
      Math.max(results.ramp.attackHeight, results.rampRhino.attackHeight) >
        0.25,
    );
    assert(results.ramp.passed || results.rampRhino.passed);
    assert(results.received.height > 0.4);
    assert(
      results.jackalCentre.distance > results.jackalCorner.distance &&
        results.jackalCorner.headingChange >
          results.jackalCentre.headingChange * 2 &&
        results.jackalWedge.height > results.jackalCentre.height * 2,
    );
    await page.getByText("Начать раунд →").click();
    const exit = await page.evaluate(() => {
      tableTest.renderer.setPixelRatio(0.35);
      tableTest.advanceFrames(33, 100);
      const h = tableTest.heat,
        [player, opponent] = h.bots;
      const clampPose = (b, x) => {
        b.body.setTranslation({ x, y: 0.209, z: 0 }, true);
        b.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        h.sync(b);
        b.prevQ = null;
      };
      clampPose(player, h.r - 0.18);
      clampPose(opponent, -3);
      h.ai = () => ({});
      tableTest.advanceFrames(24);
      player.body.setLinvel({ x: 5.5, y: 0.17, z: 0 }, true);
      let maxStep = 0,
        stepsAfter = 0,
        last = tableTest.camera.position.clone(),
        distance = 0;
      for (let k = 0; k < 66; k++) {
        tableTest.advanceFrames(1, 1000 / 60);
        const cam = tableTest.camera;
        maxStep = Math.max(maxStep, last.distanceTo(cam.position));
        last.copy(cam.position);
        if (!player.live) {
          stepsAfter++;
          distance = Math.hypot(
            cam.position.x - player.rig.position.x,
            cam.position.z - player.rig.position.z,
          );
        }
      }
      return {
        phase: tableTest.phase,
        stepsAfter,
        maxStep,
        distance,
        finite: player.rig.quaternion.toArray().every(Number.isFinite),
      };
    });
    console.log("human knockout tracking", exit);
    assert(
      exit.stepsAfter > 20 &&
        exit.maxStep < 0.5 &&
        exit.distance < 7 &&
        exit.finite,
    );
    assert.deepEqual(errors, []);
    console.log("PASS geometry, side, corner, wedge and relative velocity");
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
