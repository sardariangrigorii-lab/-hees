const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

(async () => {
  const br = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: ["--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"), "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await br.newPage({ viewport: { width: 840, height: 600 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await require("./test-page.cjs")(
      page,
      pathToFileURL(path.join(__dirname, "dist/Tabletop-Smash-Arena.html"))
        .href + "#qa",
    );
    await page.waitForFunction(() => window.tableTest?.phase === "garage");
    await page.locator("#mode").selectOption("0");
    await page.locator("#pace").selectOption("2");
    await page.locator("#start").click();
    await page.waitForFunction(() => tableTest.phase === "grid");
    const data = await page.evaluate(() => {
      tableTest.freezeFrame();
      const original = tableTest.heat,
        neutral = [{}, {}];
      function experiment(
        attack,
        move = 0,
        offset = 0,
        targetId = 2,
        massScale = 1,
      ) {
        let start = null,
          hits = 0,
          intensity = 0,
          firstHeading = 0,
          yaw = 0;
        const h = new original.constructor(
          original.scene,
          0,
          [2, targetId],
          (kind, p, n) => {
            if (["hit", "rubber", "scrape"].includes(kind)) {
              if (start === null) {
                start = h.bots[1].body.translation().z;
                firstHeading = h.bots[1].body.linvel().z;
              }
              hits++;
              intensity = Math.max(intensity, n);
            }
          },
          () => {},
          () => {},
        );
        const [a, b] = h.bots;
        for (let i = 0; i < b.body.numColliders(); i++) {
          const collider = b.body.collider(i);
          collider.setMass(collider.mass() * massScale);
        }
        const place = (bot, x, z, face) => {
          bot.body.setTranslation({ x, y: 0.209, z }, true);
          bot.body.setRotation(
            { x: 0, y: face ? 1 : 0, z: 0, w: face ? 0 : 1 },
            true,
          );
          bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          bot.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          h.sync(bot);
        };
        place(a, offset, -(targetId === 2 ? 0.87 : 1.55), false);
        place(b, 0, 0.87, true);
        for (let i = 0; i < 8; i++) h.step(neutral);
        a.body.setLinvel({ x: 0, y: 0, z: attack }, true);
        b.body.setLinvel({ x: 0, y: 0, z: move }, true);
        let post = 0;
        for (let i = 0; i < 60; i++) {
          h.step(neutral);
          if (start !== null) {
            yaw = Math.max(yaw, Math.abs(b.body.angvel().y));
            if (++post === 22) break;
          }
        }
        const result = {
          distance: start === null ? 0 : b.body.translation().z - start,
          hitSpeed: firstHeading,
          hits,
          intensity,
          yaw,
        };
        h.dispose();
        return result;
      }
      function runup(pace) {
        const h = new original.constructor(
          original.scene,
          0,
          [1, 2],
          () => {},
          () => {},
          () => {},
          pace,
        );
        const [a, b] = h.bots;
        a.body.setTranslation({ x: 0, y: 0.209, z: -3.7 }, true);
        a.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        b.body.setTranslation({ x: 3, y: 0.209, z: 0 }, true);
        const gears = new Set(),
          measured = [];
        for (let i = 0; i < 94; i++) {
          h.step([{ x: 0, z: 1, driverView: true, steer: 0, gas: 1 }, {}]);
          if (!a.live) break;
          gears.add(a.gear);
          measured.push(a.body.linvel().z);
        }
        h.dispose();
        return { peak: Math.max(...measured), gears: Array.from(gears) };
      }
      return {
        selected: original.pace,
        slow: experiment(3),
        fast: experiment(8),
        chase: experiment(8, 5),
        glance: experiment(8, 0, 0.41),
        light: experiment(8, 0, 0, 2, 0.5),
        viper: experiment(8, 0, 0, 1),
        control: runup(0.64),
        sport: runup(1),
        max: runup(1.28),
      };
    });
    console.log(JSON.stringify(data, null, 2));
    assert.equal(data.selected, 1.28);
    assert(
      data.fast.distance > data.slow.distance * 1.6 &&
        data.fast.distance > 0.75,
    );
    assert(data.fast.intensity > data.chase.intensity);
    assert(data.glance.yaw > data.fast.yaw);
    assert(data.viper.hits > 0);
    assert(data.light.hitSpeed > data.fast.hitSpeed);
    assert(
      data.control.peak < data.sport.peak && data.sport.peak < data.max.peak,
    );
    assert.deepEqual(data.sport.gears, [1, 2, 3]);
    assert.deepEqual(errors, []);
    console.log(
      "PASS physical impact distance, mass, closing speed, yaw and automatic gearbox",
    );
  } finally {
    await br.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
